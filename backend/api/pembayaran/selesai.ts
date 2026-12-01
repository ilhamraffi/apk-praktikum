// backend/api/pembayaran/selesai.ts
// GET /api/pembayaran/selesai
// Halaman tujuan `callbacks.finish` Midtrans Snap agar tombol
// "Return to merchant's page" menampilkan konfirmasi HadirLab dan tombol balik ke aplikasi
// (tidak mengubah status Firestore; pembaruan status tetap hanya melalui webhook bertanda tangan).
import type { VercelRequest, VercelResponse } from "@vercel/node";
import { renderHalamanSelesaiPembayaran } from "../../lib/midtrans";

function ambilQueryTunggal(nilai: string | string[] | undefined): string | undefined {
  if (typeof nilai === "string") return nilai;
  if (Array.isArray(nilai) && typeof nilai[0] === "string") return nilai[0];
  return undefined;
}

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
