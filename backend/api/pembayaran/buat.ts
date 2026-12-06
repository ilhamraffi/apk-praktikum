// backend/api/pembayaran/buat.ts
// Peran: Endpoint serverless Vercel `POST /api/pembayaran/buat` untuk menginisiasi transaksi pembayaran denda via Midtrans Snap Sandbox (SRS-22).
// Alur terhubung: Dipanggil oleh service pembayaran aplikasi saat praktikan menekan tombol bayar di layar denda (`src/app/praktikan/denda/**`);
// memvalidasi kepemilikan & status tagihan `fines/{fineId}`, memanggil Midtrans Snap API lewat `backend/lib/midtrans.ts`
// (dengan `finishUrl` ke `/api/pembayaran/selesai`), menyimpan `payments/{orderId}` berstatus `pending`, dan membatalkan transaksi `pending` lama.
import type { VercelRequest, VercelResponse } from "@vercel/node";
import { FieldValue } from "firebase-admin/firestore";
import { ambilDb, verifikasiBearerToken } from "../../lib/firebaseAdmin";
import { isNumber } from "../../lib/keterlambatan";
import {
  ambilUrlFinishPembayaran,
  batalkanTransaksiMidtrans,
  buatOrderIdMidtrans,
  buatTransaksiSnapMidtrans,
} from "../../lib/midtrans";

// Handler utama `POST /api/pembayaran/buat`: verifikasi token -> validasi tagihan -> panggil Midtrans Snap -> simpan batch Firestore.
export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method tidak diizinkan." });
  }

  try {
    // 1. Verifikasi Firebase ID Token praktikan dan validasi parameter `fineId`.
    const decoded = await verifikasiBearerToken(req);
    const uid = decoded.uid;
    const fineId =
      typeof req.body?.fineId === "string" ? req.body.fineId.trim() : "";

    if (!fineId || fineId.includes("/")) {
      return res.status(400).json({
        code: "invalid-argument",
        error: "Identitas tagihan tidak valid.",
      });
    }

    // 2. Baca paralel dokumen tagihan `fines/{fineId}`, profil `users/{uid}`, dan riwayat `payments` untuk tagihan yang sama.
    const db = ambilDb();
    const fineRef = db.doc(`fines/${fineId}`);
    const [fineSnap, userSnap, paymentsSamaSnap] = await Promise.all([
      fineRef.get(),
      db.doc(`users/${uid}`).get(),
      db.collection("payments").where("fineId", "==", fineId).get(),
    ]);

    if (!fineSnap.exists) {
      return res.status(404).json({
        code: "not-found",
        error: "Tagihan denda tidak ditemukan.",
      });
    }

    const fine = fineSnap.data() ?? {};
    if (fine.uid !== uid) {
      return res.status(403).json({
        code: "permission-denied",
        error: "Kamu tidak berhak membayar tagihan milik praktikan lain.",
      });
    }
    if (fine.status === "success") {
      return res.status(409).json({
        code: "already-exists",
        error: "Tagihan denda ini sudah lunas.",
      });
    }
    if (!isNumber(fine.nominal) || fine.nominal <= 0) {
      return res.status(400).json({
        code: "failed-precondition",
        error: "Nominal denda tidak valid.",
      });
    }

    const user = userSnap.data() ?? {};
    const orderId = buatOrderIdMidtrans(fineId);
    const namaPraktikum =
      typeof fine.namaPraktikum === "string" && fine.namaPraktikum.trim()
        ? fine.namaPraktikum.trim()
        : "Praktikum";

    // 3. Buat transaksi baru di Midtrans Snap API agar memperoleh `snapToken` dan `redirectUrl` untuk dibuka di WebBrowser klien.
    const snap = await buatTransaksiSnapMidtrans({
      orderId,
      grossAmount: fine.nominal,
      namaItem: `Denda ${namaPraktikum}`,
      customer: {
        nama: typeof user.nama === "string" && user.nama ? user.nama : "Praktikan",
        email: typeof user.email === "string" ? user.email : decoded.email,
      },
      finishUrl: ambilUrlFinishPembayaran(req.headers),
    });

    // 4. Catat transaksi baru di `payments/{orderId}`, perbarui `fines/{fineId}`, dan tandai transaksi `pending` lama sebagai `failed` dalam satu batch.
    const docsPendingLama = paymentsSamaSnap.docs.filter(
      (docSnap) => docSnap.id !== orderId && docSnap.data()?.status === "pending",
    );

    const batch = db.batch();
    for (const docSnap of docsPendingLama) {
      batch.update(docSnap.ref, {
        status: "failed",
        midtransStatus: "cancel",
        diperbaruiPada: FieldValue.serverTimestamp(),
      });
    }
    batch.set(db.doc(`payments/${orderId}`), {
      orderId,
      fineId,
      uid,
      sessionId: typeof fine.sessionId === "string" ? fine.sessionId : "",
      namaPraktikum,
      modul: typeof fine.modul === "string" ? fine.modul : "",
      nominal: Math.round(fine.nominal),
      status: "pending",
      metodePembayaran: null,
      snapToken: snap.token,
      redirectUrl: snap.redirectUrl,
      midtransTransactionId: null,
      midtransStatus: "pending",
      dibuatPada: FieldValue.serverTimestamp(),
      diperbaruiPada: FieldValue.serverTimestamp(),
      waktuTransaksi: null,
    });
    batch.update(fineRef, {
      status: "pending",
      orderIdTerakhir: orderId,
      diperbaruiPada: FieldValue.serverTimestamp(),
    });
    await batch.commit();

    // 5. Batalkan order pending lama di sisi Midtrans secara best-effort lalu kembalikan token & URL redirect ke aplikasi.
    if (docsPendingLama.length > 0) {
      await Promise.allSettled(
        docsPendingLama.map((docSnap) => batalkanTransaksiMidtrans(docSnap.id)),
      );
    }

    return res.status(200).json({
      orderId,
      snapToken: snap.token,
      redirectUrl: snap.redirectUrl,
      status: "pending",
    });
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("UNAUTHENTICATED:")) {
      return res.status(401).json({
        code: "unauthenticated",
        error: error.message.replace("UNAUTHENTICATED:", "").trim(),
      });
    }
    return res.status(500).json({
      code: "internal",
      error: error instanceof Error ? error.message : "Gagal membuat transaksi Midtrans.",
    });
  }
}
