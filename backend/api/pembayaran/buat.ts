// backend/api/pembayaran/buat.ts
// Peran: Endpoint serverless Vercel `POST /api/pembayaran/buat` untuk menginisiasi transaksi pembayaran denda via Midtrans Snap Sandbox (SRS-22).
// Alur terhubung:
// - Dipanggil dari: layar daftar/detail denda praktikan (`src/app/praktikan/denda/index.tsx` & `src/app/praktikan/denda/[fineId].tsx`)
//   melalui helper klien `src/lib/pembayaran.ts`.
// - Helper backend yang dipakai: `ambilDb`, `verifikasiBearerToken` (dari `backend/lib/firebaseAdmin.ts`),
//   `isNumber` (dari `backend/lib/keterlambatan.ts`), serta `ambilUrlFinishPembayaran`, `batalkanTransaksiMidtrans`,
//   `buatOrderIdMidtrans`, `buatTransaksiSnapMidtrans` (dari `backend/lib/midtrans.ts`).
// - API eksternal: mengirim request ke Midtrans Snap API (`POST /snap/v1/transactions`) dan (bila ada pending lama) Midtrans Core API (`/v2/{order_id}/cancel`).
// - Koleksi Firestore yang dibaca/ditulis: membaca `fines/{fineId}`, `users/{uid}`, `payments` (filter `fineId`);
//   menulis `payments/{orderId}` baru, memperbarui `fines/{fineId}`, dan membatalkan `payments` pending lama dalam 1 `WriteBatch`.
// - Arah redirect: `finishUrl` mengarahkan tombol "Return to merchant's page" Midtrans ke `GET /api/pembayaran/selesai` (`backend/api/pembayaran/selesai.ts`),
//   sedangkan pelunasan final hanya diverifikasi lewat webhook `POST /api/midtrans/webhook` (`backend/api/midtrans/webhook.ts`).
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

// Handler utama `POST /api/pembayaran/buat`:
// Langkah 0: Validasi method HTTP -> Langkah 1: Verifikasi Bearer Token & fineId -> Langkah 2: Baca & validasi tagihan di Firestore ->
// Langkah 3: Buat transaksi Midtrans Snap -> Langkah 4: Simpan batch Firestore (payments baru, update fine, batalkan pending lama) ->
// Langkah 5: Batalkan order pending lama di server Midtrans -> Langkah 6: Kembalikan `snapToken` & `redirectUrl` ke klien.
export default async function handler(req: VercelRequest, res: VercelResponse) {
  // Langkah 0: Tangani preflight CORS (`OPTIONS` -> 204) dan tolak seluruh method selain `POST` (405 Method Not Allowed).
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method tidak diizinkan." });
  }

  try {
    // Langkah 1: Verifikasi Firebase ID Token praktikan via `verifikasiBearerToken` (dari `backend/lib/firebaseAdmin.ts`)
    // untuk memperoleh `uid` asli pengguna, lalu ambil & rapikan parameter `fineId` dari body JSON.
    const decoded = await verifikasiBearerToken(req);
    const uid = decoded.uid;
    const fineId =
      typeof req.body?.fineId === "string" ? req.body.fineId.trim() : "";

    // Validasi `fineId`: tolak jika kosong atau mengandung `/` (mencegah manipulasi path dokumen Firestore).
    // Jika gagal: balas HTTP 400 (`invalid-argument`).
    if (!fineId || fineId.includes("/")) {
      return res.status(400).json({
        code: "invalid-argument",
        error: "Identitas tagihan tidak valid.",
      });
    }

    // Langkah 2: Ambil instance Firestore (`ambilDb` dari `backend/lib/firebaseAdmin.ts`) lalu baca 3 sumber secara paralel:
    // (a) dokumen tagihan `fines/{fineId}`, (b) profil `users/{uid}` untuk detail customer Midtrans, (c) riwayat `payments` pada `fineId` yang sama.
    const db = ambilDb();
    const fineRef = db.doc(`fines/${fineId}`);
    const [fineSnap, userSnap, paymentsSamaSnap] = await Promise.all([
      fineRef.get(),
      db.doc(`users/${uid}`).get(),
      db.collection("payments").where("fineId", "==", fineId).get(),
    ]);

    // Validasi eksistensi tagihan: bila dokumen `fines/{fineId}` tidak ditemukan -> balas HTTP 404 (`not-found`).
    if (!fineSnap.exists) {
      return res.status(404).json({
        code: "not-found",
        error: "Tagihan denda tidak ditemukan.",
      });
    }

    const fine = fineSnap.data() ?? {};
    // Validasi kepemilikan tagihan: hanya pemilik tagihan (`fine.uid === uid`) yang berhak membuat transaksi pembayaran -> gagal balas HTTP 403 (`permission-denied`).
    if (fine.uid !== uid) {
      return res.status(403).json({
        code: "permission-denied",
        error: "Kamu tidak berhak membayar tagihan milik praktikan lain.",
      });
    }
    // Validasi anti-bayar-ganda: bila tagihan sudah berstatus `"success"` (lunas) -> tolak dengan HTTP 409 (`already-exists`).
    if (fine.status === "success") {
      return res.status(409).json({
        code: "already-exists",
        error: "Tagihan denda ini sudah lunas.",
      });
    }
    // Validasi nominal denda memakai `isNumber` (dari `backend/lib/keterlambatan.ts`): harus angka positif > 0 -> gagal balas HTTP 400 (`failed-precondition`).
    if (!isNumber(fine.nominal) || fine.nominal <= 0) {
      return res.status(400).json({
        code: "failed-precondition",
        error: "Nominal denda tidak valid.",
      });
    }

    // Siapkan data pelanggan, buat `orderId` unik berformat `HL-<fineId>-<ms>` lewat `buatOrderIdMidtrans` (dari `backend/lib/midtrans.ts`),
    // dan rapikan nama praktikum untuk item detail di halaman checkout Midtrans.
    const user = userSnap.data() ?? {};
    const orderId = buatOrderIdMidtrans(fineId);
    const namaPraktikum =
      typeof fine.namaPraktikum === "string" && fine.namaPraktikum.trim()
        ? fine.namaPraktikum.trim()
        : "Praktikum";

    // Langkah 3: Kirim permintaan ke Midtrans Snap API (`POST /snap/v1/transactions`) lewat `buatTransaksiSnapMidtrans` (dari `backend/lib/midtrans.ts`)
    // dengan `finishUrl` hasil `ambilUrlFinishPembayaran(req.headers)` yang mengarah ke `GET /api/pembayaran/selesai` (`backend/api/pembayaran/selesai.ts`).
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

    // Langkah 4: Catat transaksi baru di Firestore secara atomik dalam satu `WriteBatch`:
    // Saring semua dokumen `payments` lama milik `fineId` yang masih berstatus `"pending"` agar digantikan oleh `orderId` terbaru.
    const docsPendingLama = paymentsSamaSnap.docs.filter(
      (docSnap) => docSnap.id !== orderId && docSnap.data()?.status === "pending",
    );

    const batch = db.batch();
    // Langkah 4a: Tandai transaksi pending lama sebagai `"failed"` (`midtransStatus: "cancel"`) via `batch.update` agar riwayat klien bersih.
    for (const docSnap of docsPendingLama) {
      batch.update(docSnap.ref, {
        status: "failed",
        midtransStatus: "cancel",
        diperbaruiPada: FieldValue.serverTimestamp(),
      });
    }
    // Langkah 4b: Buat dokumen baru `payments/{orderId}` berstatus `"pending"` via `batch.set` (menyimpan `snapToken` & `redirectUrl`).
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
    // Langkah 4c: Perbarui dokumen tagihan `fines/{fineId}` via `batch.update` agar `orderIdTerakhir` menunjuk ke order terbaru.
    batch.update(fineRef, {
      status: "pending",
      orderIdTerakhir: orderId,
      diperbaruiPada: FieldValue.serverTimestamp(),
    });
    // Eksekusi seluruh operasi tulis batch secara atomik ke Firestore.
    await batch.commit();

    // Langkah 5: Jika sebelumnya ada transaksi pending lama, batalkan juga di sisi Midtrans Core API (`/v2/{order_id}/cancel`)
    // lewat `batalkanTransaksiMidtrans` (dari `backend/lib/midtrans.ts`) secara best-effort (`Promise.allSettled`) agar tidak mengganggu order baru.
    if (docsPendingLama.length > 0) {
      await Promise.allSettled(
        docsPendingLama.map((docSnap) => batalkanTransaksiMidtrans(docSnap.id)),
      );
    }

    // Langkah 6: Kembalikan respons HTTP 200 OK berisi `orderId`, `snapToken`, dan `redirectUrl` ke `src/lib/pembayaran.ts`
    // agar aplikasi dapat membuka halaman pembayaran Midtrans Snap di Expo WebBrowser.
    return res.status(200).json({
      orderId,
      snapToken: snap.token,
      redirectUrl: snap.redirectUrl,
      status: "pending",
    });
  } catch (error) {
    // Pemetaan error 1: token autentikasi tidak valid/hilang dari `verifikasiBearerToken` -> balas HTTP 401 (`unauthenticated`).
    if (error instanceof Error && error.message.startsWith("UNAUTHENTICATED:")) {
      return res.status(401).json({
        code: "unauthenticated",
        error: error.message.replace("UNAUTHENTICATED:", "").trim(),
      });
    }
    // Pemetaan error 2: kegagalan Midtrans API atau kesalahan server lainnya -> balas HTTP 500 (`internal`).
    return res.status(500).json({
      code: "internal",
      error: error instanceof Error ? error.message : "Gagal membuat transaksi Midtrans.",
    });
  }
}
