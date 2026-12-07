// backend/api/midtrans/webhook.ts
// Peran: Endpoint serverless Vercel `POST /api/midtrans/webhook` sebagai penerima HTTP notification callback resmi dari Midtrans Sandbox/Production (SRS-22, SRS-23).
// Alur terhubung:
// - Dipanggil oleh: server Midtrans secara otomatis setiap kali status pembayaran berubah (`pending`, `settlement`, `capture`, `deny`, `cancel`, `expire`, `failure`).
// - Helper backend yang dipakai: `ambilDb`, `kirimNotifikasiKeUids` (dari `backend/lib/firebaseAdmin.ts`),
//   `formatRupiah` (dari `backend/lib/keterlambatan.ts`), serta `ambilDaftarKunciSignatureMidtrans`, `verifikasiSignatureMidtrans`,
//   `petakanStatusMidtrans`, `batalkanTransaksiMidtrans` (dari `backend/lib/midtrans.ts`).
// - Koleksi Firestore yang dibaca/ditulis: membaca & memperbarui `payments/{orderId}` serta `fines/{fineId}` secara atomik & anti-downgrade,
//   dan (bila lunas) menandai `payments` pending lain dengan `fineId` sama sebagai `failed` + membatalkannya di Midtrans Core API.
// - Aturan domain penting (SRS-21): webhook pembayaran TIDAK PERNAH mengubah dokumen `sessions/{sessionId}/attendance/{uid}` (status terlambat tetap tercatat).
// - Notifikasi/Redirect: saat status berubah ke lunas/gagal, mengirim push notification FCM dengan `data.route = "/praktikan/pembayaran"`
//   yang ditangani `RouteGuard` di `src/app/_layout.tsx` untuk membuka layar riwayat pembayaran (`src/app/praktikan/pembayaran.tsx`).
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

// Helper internal: menormalkan body request webhook (baik berupa raw JSON string maupun objek hasil parsing otomatis Vercel)
// menjadi `PayloadWebhookMidtrans`. Bila JSON rusak/bukan objek, kembalikan `{}` agar ditolak secara aman pada tahap verifikasi signature.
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

// Handler utama `POST /api/midtrans/webhook`:
// Langkah 0: Validasi method HTTP -> Langkah 1: Parse payload & verifikasi signature SHA-512 -> Langkah 2: Ekstrak & petakan status Midtrans ->
// Langkah 3: Transaksi Firestore atomik (cek eksistensi, cek nominal, update payments & fines anti-downgrade) ->
// Langkah 4: Validasi hasil transaksi (404/400) -> Langkah 5: Bersihkan order pending ganda -> Langkah 6: Kirim FCM -> Langkah 7: Balas 200 OK.
export default async function handler(req: VercelRequest, res: VercelResponse) {
  // Langkah 0: Tangani preflight CORS (`OPTIONS` -> 204) dan tolak semua method selain `POST` (405 Method Not Allowed).
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method tidak diizinkan." });
  }

  try {
    // Langkah 1: Parse body webhook dan muat seluruh secret key valid dari `ambilDaftarKunciSignatureMidtrans` (dari `backend/lib/midtrans.ts`).
    const payload = parseBodyWebhook(req.body);
    const daftarKunciSignature = ambilDaftarKunciSignatureMidtrans();

    // Validasi keaslian pengirim: verifikasi `SHA512(order_id + status_code + gross_amount + SecretKey)` lewat `verifikasiSignatureMidtrans` (dari `backend/lib/midtrans.ts`).
    // Mencegah pihak luar memalsukan webhook pelunasan. Jika tidak cocok: catat log peringatan dan tolak dengan HTTP 403 (`Forbidden`).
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

    // Langkah 2: Ekstrak variabel kunci dari payload Midtrans dan petakan status Midtrans ke status aplikasi (`pending` | `success` | `failed`)
    // lewat `petakanStatusMidtrans` (dari `backend/lib/midtrans.ts`), lalu siapkan referensi dokumen `payments/{orderId}`.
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

    // Langkah 3: Jalankan transaksi Firestore atomik (`db.runTransaction`) untuk menjamin idempotensi (aman terhadap retry Midtrans)
    // serta menjaga konsistensi antara dokumen `payments/{orderId}` dan dokumen tagihan `fines/{fineId}`.
    const hasil = await db.runTransaction(async (tx) => {
      // Langkah 3a: Baca dokumen `payments/{orderId}` via `tx.get`. Bila tidak ada di database, hentikan dan tandai `ditemukan: false` (akan dibalas HTTP 404).
      const paymentSnap = await tx.get(paymentRef);
      if (!paymentSnap.exists) {
        return { ditemukan: false as const };
      }

      const payment = paymentSnap.data() ?? {};
      const nominalTercatat = Math.round(Number(payment.nominal ?? 0));
      // Langkah 3b: Verifikasi kecocokan nominal (`grossAmount === nominalTercatat`) untuk mencegah manipulasi/ketidaksesuaian jumlah bayar.
      // Jika tidak cocok atau bukan angka valid: hentikan transaksi dan tandai `nominalCocok: false` (akan dibalas HTTP 400).
      if (!Number.isFinite(grossAmount) || grossAmount !== nominalTercatat) {
        return { ditemukan: true as const, nominalCocok: false as const };
      }

      // Langkah 3c: Baca dokumen tagihan terkait `fines/{fineId}` via `tx.get` dan evaluasi status lama untuk perlindungan anti-downgrade.
      const fineId = typeof payment.fineId === "string" ? payment.fineId : "";
      const fineRef = fineId ? db.doc(`fines/${fineId}`) : null;
      const fineSnap = fineRef ? await tx.get(fineRef) : null;
      const statusLamaPayment = payment.status;
      const statusLamaFine = fineSnap?.data()?.status;
      const sudahLunasPayment = statusLamaPayment === "success";
      // Jika `payments/{orderId}` sebelumnya sudah lunas (`success`), kunci `statusAkhir` tetap `"success"` meski datang retry `pending`.
      const statusAkhir = sudahLunasPayment ? "success" : statusBaru;

      // Langkah 3d (Anti-downgrade `payments`): jangan pernah menurunkan status transaksi yang sudah lunas (`success`)
      // apabila retry webhook `pending` datang terlambat setelah `settlement`, dan JANGAN mengubah dokumen `attendance` (SRS-21).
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

      // Langkah 3e (Anti-downgrade `fines`): perbarui `fines/{fineId}` via `tx.update` hanya jika tagihan ada dan belum `"success"`.
      // Catat `dibayarPada` dengan timestamp server khusus ketika `statusAkhir === "success"`.
      if (fineRef && fineSnap?.exists && statusLamaFine !== "success") {
        tx.update(fineRef, {
          status: statusAkhir,
          orderIdTerakhir: orderId,
          diperbaruiPada: FieldValue.serverTimestamp(),
          ...(statusAkhir === "success" ? { dibayarPada: FieldValue.serverTimestamp() } : {}),
        });
      }

      // Kembalikan ringkasan transaksi termasuk `statusBerubah` (agar notifikasi FCM hanya dikirim saat ada transisi status nyata).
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

    // Langkah 4: Evaluasi hasil transaksi di luar blok transaksi Firestore.
    // Jika `orderId` tidak dikenal oleh sistem kita -> catat log dan balas HTTP 404 (`Not Found`).
    if (!hasil.ditemukan) {
      console.warn("[midtrans-webhook] payment_not_found", { orderId });
      return res.status(404).json({ error: "Transaksi pembayaran tidak ditemukan." });
    }
    // Jika `gross_amount` dari Midtrans berbeda dengan nominal tercatat di Firestore -> catat log dan balas HTTP 400 (`Bad Request`).
    if (!hasil.nominalCocok) {
      console.warn("[midtrans-webhook] nominal_mismatch", { orderId, grossAmount });
      return res.status(400).json({ error: "Nominal transaksi tidak cocok." });
    }

    // Langkah 5: Pembersihan transaksi `pending` duplikat (best-effort) saat tagihan resmi lunas (`statusAkhir === "success"`).
    // Menutup semua `payments` lain pada `fineId` yang sama baik di Firestore (via `db.batch()`) maupun di Midtrans Core API
    // (`batalkanTransaksiMidtrans` dari `backend/lib/midtrans.ts`) agar tidak menggantung atau terbayar ganda.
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

    // Langkah 6 (SRS-23): Tentukan apakah perlu mengirim push notification FCM ke praktikan:
    // hanya kirim jika `uid` valid, `statusBerubah === true` (mencegah spam notifikasi saat Midtrans retry webhook),
    // dan status akhir adalah `"success"` ATAU `"failed"` ketika tagihan belum dilunasi oleh order lain (`!hasil.tagihanSudahLunas`).
    const perluKirimNotif =
      Boolean(hasil.uid) &&
      hasil.statusBerubah &&
      (hasil.statusAkhir === "success" ||
        (hasil.statusAkhir === "failed" && !hasil.tagihanSudahLunas));

    // Kirim FCM melalui `kirimNotifikasiKeUids` (dari `backend/lib/firebaseAdmin.ts`) dengan format nominal `formatRupiah` (dari `backend/lib/keterlambatan.ts`).
    // Payload `data.route = "/praktikan/pembayaran"` ditangani `RouteGuard` di `src/app/_layout.tsx` untuk membuka `src/app/praktikan/pembayaran.tsx`.
    // Error FCM ditelan (`.catch(() => {})`) agar Midtrans tetap menerima HTTP 200.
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

    // Langkah 7: Balas HTTP 200 OK agar server Midtrans mengetahui webhook telah diproses tuntas dan berhenti mengirim retry.
    return res.status(200).json({ ok: true, status: hasil.statusAkhir });
  } catch (error) {
    // Jika terjadi gangguan sementara (mis. timeout Firestore), balas HTTP 500 sehingga Midtrans menjadwalkan retry otomatis.
    return res.status(500).json({
      error: error instanceof Error ? error.message : "Gagal memproses webhook Midtrans.",
    });
  }
}
