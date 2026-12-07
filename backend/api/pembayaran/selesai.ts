// backend/api/pembayaran/selesai.ts
// Peran: Endpoint serverless Vercel `GET/HEAD /api/pembayaran/selesai` sebagai halaman tujuan `callbacks.finish` Midtrans Snap.
// Alur terhubung:
// - URL endpoint ini disuntikkan ke Midtrans oleh `backend/api/pembayaran/buat.ts` (melalui `ambilUrlFinishPembayaran` dari `backend/lib/midtrans.ts`).
// - Saat praktikan menyelesaikan/keluar dari checkout Midtrans Snap di WebBrowser, browser diarahkan ke endpoint ini dengan query string
//   `?order_id=...&transaction_status=...&fraud_status=...`.
// - Endpoint ini merender halaman HTML konfirmasi lewat `renderHalamanSelesaiPembayaran` (dari `backend/lib/midtrans.ts`) yang menyediakan
//   tombol deep-link `<scheme>://praktikan/pembayaran` untuk kembali ke layar riwayat pembayaran (`src/app/praktikan/pembayaran.tsx`).
// - CATATAN KEAMANAN: Endpoint ini TIDAK membaca/menulis Firestore karena query string browser mudah dipalsukan;
//   pembaruan status lunas/gagal yang sah hanya dilakukan melalui webhook bertanda tangan di `backend/api/midtrans/webhook.ts`.
import type { VercelRequest, VercelResponse } from "@vercel/node";
import { renderHalamanSelesaiPembayaran } from "../../lib/midtrans";

// Helper internal: menormalkan parameter query string Vercel (`string | string[] | undefined`) menjadi string tunggal.
// Jika query yang sama muncul lebih dari sekali (array), hanya elemen pertama yang diambil.
function ambilQueryTunggal(nilai: string | string[] | undefined): string | undefined {
  if (typeof nilai === "string") return nilai;
  if (Array.isArray(nilai) && typeof nilai[0] === "string") return nilai[0];
  return undefined;
}

// Handler utama `GET/HEAD /api/pembayaran/selesai`:
// Langkah 1: Validasi method HTTP -> Langkah 2: Render HTML konfirmasi + deep-link -> Langkah 3: Pasang header keamanan -> Langkah 4: Kirim respons.
export default function handler(req: VercelRequest, res: VercelResponse) {
  // Langkah 1: Tangani preflight CORS (`OPTIONS` -> 204), dan hanya izinkan `GET` (tampil halaman) atau `HEAD` (cek ketersediaan).
  // Method lain seperti `POST`/`PUT` ditolak dengan HTTP 405 (`Method tidak diizinkan`).
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "GET" && req.method !== "HEAD") {
    return res.status(405).json({ error: "Method tidak diizinkan." });
  }

  // Langkah 2: Ekstrak query redirect bawaan Midtrans (`order_id`, `transaction_status`, `fraud_status`) dan env `APP_DEEP_LINK_SCHEME`,
  // lalu bangun HTML konfirmasi aman (sudah di-escape XSS) lewat `renderHalamanSelesaiPembayaran` (dari `backend/lib/midtrans.ts`)
  // dengan tombol deep-link mengarah ke `<scheme>://praktikan/pembayaran` (`src/app/praktikan/pembayaran.tsx`).
  const html = renderHalamanSelesaiPembayaran({
    orderId: ambilQueryTunggal(req.query?.order_id),
    transactionStatus: ambilQueryTunggal(req.query?.transaction_status),
    fraudStatus: ambilQueryTunggal(req.query?.fraud_status),
    appScheme: process.env.APP_DEEP_LINK_SCHEME,
  });

  // Langkah 3: Set header respons HTML & keamanan (`no-store` mencegah browser menyimpan status transaksi di cache, `nosniff` mencegah MIME sniffing).
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  // Langkah 4: Untuk request `HEAD`, kirim HTTP 200 tanpa body; untuk `GET`, kirim HTTP 200 berisi dokumen HTML konfirmasi.
  if (req.method === "HEAD") {
    return res.status(200).end();
  }
  return res.status(200).send(html);
}
