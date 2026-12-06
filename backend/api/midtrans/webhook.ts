// backend/api/midtrans/webhook.ts
// Peran: Endpoint serverless Vercel `POST /api/midtrans/webhook` sebagai HTTP notification callback Midtrans Sandbox.
// Alur terhubung: Dipanggil oleh server Midtrans setelah status pembayaran berubah; memverifikasi signature SHA-512
// lewat `backend/lib/midtrans.ts`, memperbarui dokumen Firestore `payments/{orderId}` & `fines/{fineId}` secara atomik
// (tanpa mengubah status `attendance`), membatalkan transaksi `pending` duplikat, lalu mengirim push notification FCM
// ke praktikan dengan route tujuan `/praktikan/pembayaran` (SRS-22, SRS-23).
import type { VercelRequest, VercelResponse } from "@vercel/node";
import { FieldValue } from "firebase-admin/firestore";
import { ambilDb, kirimNotifikasiKeUids } from "../../lib/firebaseAdmin";
import { formatRupiah } from "../../lib/keterlambatan";
import {
  ambilDaftarKunciSignatureMidtrans,
  batalkanTransaksiMidtrans,
  petakanStatusMidtrans,
  verifikasiSignatureMidtrans,
  type PayloadWebhookMidtrans,
} from "../../lib/midtrans";

// Menormalkan body request webhook (baik string JSON maupun objek hasil parsing Vercel) menjadi PayloadWebhookMidtrans.
function parseBodyWebhook(body: unknown): PayloadWebhookMidtrans {
  if (typeof body === "string") {
    try {
      const parsed = JSON.parse(body);
      if (parsed && typeof parsed === "object") {
        return parsed as PayloadWebhookMidtrans;
      }
    } catch {
      return {};
    }
  }
  if (body && typeof body === "object") {
    return body as PayloadWebhookMidtrans;
  }
  return {};
}

// Handler utama `POST /api/midtrans/webhook`: validasi signature -> transaksi Firestore -> bersihkan pending lama -> kirim FCM.
export default async function handler(req: VercelRequest, res: VercelResponse) {
  // Tangani preflight CORS dan tolak selain POST.
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method tidak diizinkan." });
  }

  try {
    // 1. Parse payload dan verifikasi signature SHA-512 terhadap daftar kunci rahasia Midtrans.
    const payload = parseBodyWebhook(req.body);
    const daftarKunciSignature = ambilDaftarKunciSignatureMidtrans();

    if (!verifikasiSignatureMidtrans(payload, daftarKunciSignature)) {
      console.warn("[midtrans-webhook] signature_invalid", {
        orderId: typeof payload.order_id === "string" ? payload.order_id : null,
        statusCode: typeof payload.status_code === "string" ? payload.status_code : null,
        transactionStatus:
          typeof payload.transaction_status === "string" ? payload.transaction_status : null,
        jumlahKunciDiuji: daftarKunciSignature.length,
      });
      return res.status(403).json({ error: "Signature Midtrans tidak valid." });
    }

    const orderId = String(payload.order_id);
    const grossAmount = Math.round(Number(payload.gross_amount));
    const statusBaru = petakanStatusMidtrans(
      payload.transaction_status,
      payload.fraud_status,
    );
    const metodePembayaran =
      typeof payload.payment_type === "string" ? payload.payment_type : null;
    const midtransTransactionId =
      typeof payload.transaction_id === "string" ? payload.transaction_id : null;
    const midtransStatus =
      typeof payload.transaction_status === "string"
        ? payload.transaction_status
        : null;
    const waktuTransaksi =
      typeof payload.transaction_time === "string"
        ? payload.transaction_time
        : null;

    const db = ambilDb();
    const paymentRef = db.doc(`payments/${orderId}`);

    // 2. Jalankan transaksi Firestore atomik untuk mencocokkan nominal serta memperbarui `payments/{orderId}` dan `fines/{fineId}`.
    const hasil = await db.runTransaction(async (tx) => {
      const paymentSnap = await tx.get(paymentRef);
      if (!paymentSnap.exists) {
        return { ditemukan: false as const };
      }

      const payment = paymentSnap.data() ?? {};
      const nominalTercatat = Math.round(Number(payment.nominal ?? 0));
      if (!Number.isFinite(grossAmount) || grossAmount !== nominalTercatat) {
        return { ditemukan: true as const, nominalCocok: false as const };
      }

      const fineId = typeof payment.fineId === "string" ? payment.fineId : "";
      const fineRef = fineId ? db.doc(`fines/${fineId}`) : null;
      const fineSnap = fineRef ? await tx.get(fineRef) : null;
      const statusLamaPayment = payment.status;
      const statusLamaFine = fineSnap?.data()?.status;
      const sudahLunasPayment = statusLamaPayment === "success";
      const statusAkhir = sudahLunasPayment ? "success" : statusBaru;

      // Jangan pernah menurunkan status transaksi/tagihan yang sudah lunas (`success`)
      // apabila retry webhook `pending` datang terlambat setelah `settlement`,
      // dan JANGAN mengubah dokumen `attendance` (SRS-21).
      if (!sudahLunasPayment) {
        tx.update(paymentRef, {
          status: statusBaru,
          metodePembayaran,
          midtransTransactionId,
          midtransStatus,
          waktuTransaksi: waktuTransaksi ?? FieldValue.serverTimestamp(),
          diperbaruiPada: FieldValue.serverTimestamp(),
        });
      }

      if (fineRef && fineSnap?.exists && statusLamaFine !== "success") {
        tx.update(fineRef, {
          status: statusAkhir,
          orderIdTerakhir: orderId,
          diperbaruiPada: FieldValue.serverTimestamp(),
          ...(statusAkhir === "success" ? { dibayarPada: FieldValue.serverTimestamp() } : {}),
        });
      }

      return {
        ditemukan: true as const,
        nominalCocok: true as const,
        uid: typeof payment.uid === "string" ? payment.uid : "",
        fineId,
        namaPraktikum:
          typeof payment.namaPraktikum === "string" ? payment.namaPraktikum : "Praktikum",
        nominal: nominalTercatat,
        statusAkhir,
        tagihanSudahLunas: statusLamaFine === "success",
        statusBerubah: !sudahLunasPayment && statusLamaPayment !== statusBaru,
      };
    });

    if (!hasil.ditemukan) {
      console.warn("[midtrans-webhook] payment_not_found", { orderId });
      return res.status(404).json({ error: "Transaksi pembayaran tidak ditemukan." });
    }
    if (!hasil.nominalCocok) {
      console.warn("[midtrans-webhook] nominal_mismatch", { orderId, grossAmount });
      return res.status(400).json({ error: "Nominal transaksi tidak cocok." });
    }

    // Jika tagihan sudah lunas (`success`), tutup semua transaksi `pending` lain
    // pada `fineId` yang sama agar tidak menggantung atau terbayar ganda.
    if (hasil.statusAkhir === "success" && hasil.fineId) {
      try {
        const paymentsSamaSnap = await db
          .collection("payments")
          .where("fineId", "==", hasil.fineId)
          .get();
        const docsPendingLain = paymentsSamaSnap.docs.filter(
          (docSnap) => docSnap.id !== orderId && docSnap.data()?.status === "pending",
        );
        if (docsPendingLain.length > 0) {
          const batch = db.batch();
          for (const docSnap of docsPendingLain) {
            batch.update(docSnap.ref, {
              status: "failed",
              midtransStatus: "cancel",
              diperbaruiPada: FieldValue.serverTimestamp(),
            });
          }
          await batch.commit();
          await Promise.allSettled(
            docsPendingLain.map((docSnap) => batalkanTransaksiMidtrans(docSnap.id)),
          );
        }
      } catch {
        // Pembersihan transaksi pending lama bersifat best-effort agar tidak menggagalkan webhook lunas.
      }
    }

    // 3. Kirim push notification FCM ke praktikan (mengarah ke `/praktikan/pembayaran`) saat status berubah ke lunas/gagal.
    const perluKirimNotif =
      Boolean(hasil.uid) &&
      hasil.statusBerubah &&
      (hasil.statusAkhir === "success" ||
        (hasil.statusAkhir === "failed" && !hasil.tagihanSudahLunas));

    if (perluKirimNotif) {
      const sukses = hasil.statusAkhir === "success";
      await kirimNotifikasiKeUids([hasil.uid], {
        title: sukses ? "Pembayaran denda berhasil" : "Pembayaran denda gagal",
        body: sukses
          ? `Pembayaran denda ${hasil.namaPraktikum} sebesar ${formatRupiah(hasil.nominal)} telah terverifikasi.`
          : `Pembayaran denda ${hasil.namaPraktikum} belum berhasil. Silakan coba bayar ulang.`,
        data: {
          type: sukses ? "pembayaran_berhasil" : "pembayaran_gagal",
          fineId: hasil.fineId,
          orderId,
          route: "/praktikan/pembayaran",
        },
      }).catch(() => {});
    }

    return res.status(200).json({ ok: true, status: hasil.statusAkhir });
  } catch (error) {
    return res.status(500).json({
      error: error instanceof Error ? error.message : "Gagal memproses webhook Midtrans.",
    });
  }
}
