// src/lib/pembayaran.ts
// Peran: Klien endpoint backend Vercel untuk membuat transaksi Midtrans Snap Sandbox dan memicu notifikasi kegiatan (SRS-22 & SRS-23).
// Alur: Dipanggil layar denda/pembayaran praktikan (`src/app/(praktikan)/denda/*`) melalui `panggilBackend` (`src/lib/backend.ts`)
// ke endpoint `/api/pembayaran/buat` dan `/api/notifikasi/kirim`; hasilnya dipakai membuka Snap WebView/URL pembayaran.
import type { StatusPembayaran } from "../types";
import { panggilBackend } from "./backend";

export interface HasilTransaksiDenda {
  orderId: string;
  snapToken: string;
  redirectUrl: string;
  status: StatusPembayaran;
}

export type JenisNotifikasiKegiatan =
  | "sesi_dibuka"
  | "jadwal_berubah"
  | "izin_diputuskan";

export interface PayloadNotifikasiKegiatan {
  jenis: JenisNotifikasiKegiatan;
  sessionId?: string;
  izinId?: string;
}

/** Membuat transaksi Midtrans Snap Sandbox di backend (tanpa secret key di client). */
export async function buatTransaksiDenda(
  fineId: string,
): Promise<HasilTransaksiDenda> {
  const id = fineId.trim();
  if (!id || id.includes("/")) {
    throw new Error("Identitas tagihan tidak valid.");
  }
  // Kirim `fineId` ke backend POST `/api/pembayaran/buat` untuk membuat order Midtrans & menulis transaksi awal ke Firestore `payments`
  const hasil = await panggilBackend<HasilTransaksiDenda>(
    "/api/pembayaran/buat",
    { fineId: id },
  );
  if (!hasil.redirectUrl || !hasil.orderId) {
    throw new Error("Respons pembayaran dari server tidak lengkap.");
  }
  return hasil;
}

/** Opsional: memicu pengiriman push notification kegiatan via backend Vercel. */
export async function kirimNotifikasiKegiatan(
  payload: PayloadNotifikasiKegiatan,
): Promise<void> {
  await panggilBackend("/api/notifikasi/kirim", { ...payload });
}
