/**
 * src/lib/pembayaran.ts
 *
 * Peran utama:
 * - Klien API (jembatan HTTP) dari aplikasi mobile Expo ke Vercel Serverless Backend untuk fitur
 *   pembayaran denda Midtrans Snap Sandbox (SRS-22 & SRS-23) dan pemicu push notification kegiatan.
 * - Menjaga keamanan arsitektur: Server Key Midtrans tidak pernah disimpan di aplikasi client;
 *   seluruh pembuatan transaksi dilakukan di server backend menggunakan Firebase ID Token terverifikasi.
 *
 * Alur terhubung:
 * - Dipanggil oleh `src/app/praktikan/denda/index.tsx` (`handleBayar`) dan
 *   `src/app/praktikan/denda/[fineId].tsx` (`mulaiPembayaranBaru`).
 * - Meneruskan request terautentikasi via `panggilBackend()` (`src/lib/backend.ts`) ke
 *   `POST /api/pembayaran/buat` (`backend/api/pembayaran/buat.ts`) dan
 *   `POST /api/notifikasi/kirim` (`backend/api/notifikasi/kirim.ts`).
 * - Hasil `{ orderId, snapToken, redirectUrl, status }` dikembalikan ke layar pemanggil untuk dibuka
 *   di `expo-web-browser`.
 */
import type { StatusPembayaran } from "../types";
import { panggilBackend } from "./backend";

// Kontrak data respons sukses dari endpoint `POST /api/pembayaran/buat`
export interface HasilTransaksiDenda {
  orderId: string;
  snapToken: string;
  redirectUrl: string;
  status: StatusPembayaran;
}

// Jenis event kegiatan praktikum yang dapat memicu push notification via backend
export type JenisNotifikasiKegiatan =
  | "sesi_dibuka"
  | "jadwal_berubah"
  | "izin_diputuskan";

// Kontrak payload untuk endpoint `POST /api/notifikasi/kirim`
export interface PayloadNotifikasiKegiatan {
  jenis: JenisNotifikasiKegiatan;
  sessionId?: string;
  izinId?: string;
}

/**
 * Meminta backend Vercel membuat transaksi Midtrans Snap Sandbox baru untuk `fineId`.
 *
 * Alur langkah:
 * 1. Validasi `fineId` di sisi client (tidak kosong dan tidak mengandung `/` untuk mencegah path traversal).
 * 2. Panggil `panggilBackend("/api/pembayaran/buat", { fineId })` (`src/lib/backend.ts` otomatis melampirkan
 *    header `Authorization: Bearer <Firebase ID Token>`) -> diproses `backend/api/pembayaran/buat.ts` yang
 *    memverifikasi kepemilikan tagihan di `fines/{fineId}`, membuat order di Midtrans Snap Sandbox, lalu
 *    mencatat dokumen awal ke Firestore `payments/{orderId}`.
 * 3. Validasi kelengkapan respons (`redirectUrl` & `orderId` wajib tersedia) sebelum dipakai membuka `expo-web-browser`.
 */
export async function buatTransaksiDenda(
  fineId: string,
): Promise<HasilTransaksiDenda> {
  // Langkah 1 (Guard): bersihkan spasi dan tolak ID kosong atau mengandung karakter `/`
  const id = fineId.trim();
  if (!id || id.includes("/")) {
    throw new Error("Identitas tagihan tidak valid.");
  }
  // Langkah 2: kirim `fineId` ke backend `POST /api/pembayaran/buat` untuk membuat order Midtrans & menulis transaksi awal ke Firestore `payments`
  const hasil = await panggilBackend<HasilTransaksiDenda>(
    "/api/pembayaran/buat",
    { fineId: id },
  );
  // Langkah 3 (Guard respons): pastikan server mengembalikan tautan Snap dan Order ID yang lengkap
  if (!hasil.redirectUrl || !hasil.orderId) {
    throw new Error("Respons pembayaran dari server tidak lengkap.");
  }
  return hasil;
}

/**
 * Memicu pengiriman push notification kegiatan (sesi dibuka, jadwal berubah, izin diputuskan)
 * melalui endpoint backend Vercel `POST /api/notifikasi/kirim`.
 */
export async function kirimNotifikasiKegiatan(
  payload: PayloadNotifikasiKegiatan,
): Promise<void> {
  await panggilBackend("/api/notifikasi/kirim", { ...payload });
}
