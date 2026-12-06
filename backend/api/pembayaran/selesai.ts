// backend/api/pembayaran/selesai.ts
// Peran: Endpoint serverless Vercel `GET /api/pembayaran/selesai` sebagai halaman redirect `callbacks.finish` Midtrans Snap.
// Alur terhubung: URL-nya disuntikkan oleh `backend/api/pembayaran/buat.ts` (via `ambilUrlFinishPembayaran`);
// saat praktikan menekan "Return to merchant's page" di Midtrans, endpoint ini merender HTML konfirmasi lewat
// `renderHalamanSelesaiPembayaran` (`backend/lib/midtrans.ts`) dengan tombol deep-link `<scheme>://praktikan/pembayaran`
// kembali ke aplikasi (tidak mengubah status Firestore; status final tetap hanya melalui `backend/api/midtrans/webhook.ts`).
import type { VercelRequest, VercelResponse } from "@vercel/node";
import { renderHalamanSelesaiPembayaran } from "../../lib/midtrans";

// Mengambil nilai pertama jika query string berupa array, atau mengembalikan string tunggal.
function ambilQueryTunggal(nilai: string | string[] | undefined): string | undefined {
  if (typeof nilai === "string") return nilai;
  if (Array.isArray(nilai) && typeof nilai[0] === "string") return nilai[0];
  return undefined;
}

// Handler utama `GET/HEAD /api/pembayaran/selesai`: merender halaman HTML konfirmasi dengan tautan balik ke HadirLab.
export default function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "GET" && req.method !== "HEAD") {
    return res.status(405).json({ error: "Method tidak diizinkan." });
  }

  const html = renderHalamanSelesaiPembayaran({
    orderId: ambilQueryTunggal(req.query?.order_id),
    transactionStatus: ambilQueryTunggal(req.query?.transaction_status),
    fraudStatus: ambilQueryTunggal(req.query?.fraud_status),
    appScheme: process.env.APP_DEEP_LINK_SCHEME,
  });

  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (req.method === "HEAD") {
    return res.status(200).end();
  }
  return res.status(200).send(html);
}
