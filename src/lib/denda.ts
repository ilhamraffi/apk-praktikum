// src/lib/denda.ts
// Peran: Utilitas murni sisi klien untuk pratinjau perhitungan keterlambatan (grace period), pembentukan ID tagihan deterministik, dan format Rupiah (SRS-21).
// Alur terhubung:
// - Dipakai oleh: layar presensi praktikan (`src/app/praktikan/presensi/[sessionId].tsx`), layar daftar & detail denda
//   (`src/app/praktikan/denda/index.tsx`, `src/app/praktikan/denda/[fineId].tsx`), layar riwayat pembayaran (`src/app/praktikan/pembayaran.tsx`),
//   dan utilitas impor bulk (`src/lib/templateBulk.ts`) untuk konstanta default serta pratinjau UI.
// - Catatan otoritas server: hasil di file ini bersifat pratinjau/helper tampilan; perhitungan final keterlambatan dan penciptaan
//   dokumen Firestore `fines/{sessionId}_{uid}` selalu diverifikasi ulang memakai jam server di `backend/api/presensi/catat.ts` (`backend/lib/keterlambatan.ts`).
import type { StatusKetepatan } from "../types";

// Masa toleransi keterlambatan default (15 menit) bila lab belum mengatur `gracePeriodMenit` (selaras dengan `backend/lib/keterlambatan.ts`).
export const GRACE_PERIOD_DEFAULT_MENIT = 15;
// Batas atas toleransi keterlambatan (180 menit / 3 jam) untuk validasi form & clamping perhitungan.
export const GRACE_PERIOD_MAKS_MENIT = 180;
// Nominal denda default (Rp5.000) bila konfigurasi lab kosong.
export const NOMINAL_DENDA_DEFAULT = 5_000;
// Batas atas nominal denda (Rp1.000.000) untuk validasi pengaturan laboratorium.
export const NOMINAL_DENDA_MAKS = 1_000_000;

// Struktur hasil evaluasi keterlambatan sisi klien (menyertakan `batasTepatWaktu` bertipe `Date` untuk ditampilkan di UI presensi).
export interface HasilKeterlambatan {
  statusKetepatan: StatusKetepatan;
  terlambat: boolean;
  terlambatMenit: number;
  batasTepatWaktu: Date | null;
}

/**
 * Helper internal: mengonversi berbagai representasi waktu (`Date`, epoch milidetik `number`, atau objek Firestore `Timestamp` yang memiliki `.toDate()`)
 * menjadi angka milidetik epoch yang valid, atau `null` jika tidak dapat dikonversi.
 */
function keTimestampMs(nilai: Date | number | { toDate?: () => Date } | null | undefined): number | null {
  // Langkah 1: Nilai `null`/`undefined` langsung dikembalikan `null`.
  if (nilai == null) return null;
  // Langkah 2: Jika sudah berupa angka epoch ms, pastikan berhingga (`Number.isFinite`) agar menolak `NaN`/`Infinity`.
  if (typeof nilai === "number") return Number.isFinite(nilai) ? nilai : null;
  // Langkah 3: Jika instance `Date`, ekstrak `.getTime()` dan cek validitasnya (menolak `Invalid Date`).
  if (nilai instanceof Date) {
    const ms = nilai.getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  // Langkah 4: Jika objek duck-typed Firestore `Timestamp` dengan metode `.toDate()`, konversi secara aman dalam `try/catch`.
  if (typeof nilai === "object" && typeof nilai.toDate === "function") {
    try {
      const d = nilai.toDate();
      const ms = d instanceof Date ? d.getTime() : Number.NaN;
      return Number.isFinite(ms) ? ms : null;
    } catch {
      return null;
    }
  }
  // Langkah 5: Tipe lain yang tidak dikenali dianggap tidak valid (`null`).
  return null;
}

/**
 * Membentuk ID tagihan deterministik `${sessionId}_${uid}` per kejadian keterlambatan agar 1 sesi + 1 praktikan
 * tidak mungkin menghasilkan tagihan ganda. Formatnya identik dengan `buatFineId` di `backend/lib/keterlambatan.ts`.
 */
export function buatFineId(sessionId: string, uid: string): string {
  const s = sessionId.trim();
  const u = uid.trim();
  // Validasi input: tolak ID kosong atau mengandung `/` agar tidak membentuk path dokumen Firestore ilegal.
  if (!s || !u || s.includes("/") || u.includes("/")) {
    throw new Error("Identitas sesi atau praktikan tidak valid untuk tagihan.");
  }
  return `${s}_${u}`;
}

/**
 * Menghitung pratinjau ketepatan waktu terhadap `waktuMulaiSesi + gracePeriodMenit`.
 * Presensi sebelum atau tepat pada batas toleransi dianggap `TEPAT_WAKTU`; melewati batas dihitung minimal 1 menit (`Math.ceil`).
 */
export function hitungKeterlambatan(
  waktuPresensi: Date | number | { toDate?: () => Date },
  waktuMulaiSesi: Date | number | { toDate?: () => Date } | null | undefined,
  gracePeriodMenit = GRACE_PERIOD_DEFAULT_MENIT,
): HasilKeterlambatan {
  // Langkah 1: Konversi kedua waktu ke epoch milidetik; jika salah satunya tidak valid, fallback aman ke `TEPAT_WAKTU`.
  const msPresensi = keTimestampMs(waktuPresensi);
  const msMulai = keTimestampMs(waktuMulaiSesi);
  if (msPresensi == null || msMulai == null) {
    return {
      statusKetepatan: "TEPAT_WAKTU",
      terlambat: false,
      terlambatMenit: 0,
      batasTepatWaktu: null,
    };
  }

  // Langkah 2: Normalkan `gracePeriodMenit` di rentang `[0 .. GRACE_PERIOD_MAKS_MENIT]` (default 15 menit) dan hitung batas akhir tepat waktu (`msBatas`).
  const toleransi = Number.isFinite(gracePeriodMenit)
    ? Math.max(0, Math.min(GRACE_PERIOD_MAKS_MENIT, gracePeriodMenit))
    : GRACE_PERIOD_DEFAULT_MENIT;
  const msBatas = msMulai + toleransi * 60_000;
  const batasTepatWaktu = new Date(msBatas);

  // Langkah 3: Jika waktu presensi masih sebelum atau tepat pada batas grace period, statusnya `TEPAT_WAKTU` (0 menit terlambat).
  if (msPresensi <= msBatas) {
    return {
      statusKetepatan: "TEPAT_WAKTU",
      terlambat: false,
      terlambatMenit: 0,
      batasTepatWaktu,
    };
  }

  // Langkah 4: Jika melewati batas, hitung selisih milidetik dan bulatkan ke atas per menit (`Math.ceil`, minimal 1 menit).
  const selisihMs = msPresensi - msBatas;
  return {
    statusKetepatan: "TERLAMBAT",
    terlambat: true,
    terlambatMenit: Math.max(1, Math.ceil(selisihMs / 60_000)),
    batasTepatWaktu,
  };
}

/**
 * Memformat angka nominal menjadi string mata uang Rupiah bertitik pemisah ribuan (contoh: `5000` -> `"Rp5.000"`).
 * Aman untuk tampilan UI: nilai kosong, `NaN`, atau negatif otomatis ditampilkan sebagai `"Rp0"`.
 */
export function formatRupiah(nominal: number | null | undefined): string {
  // Validasi defensif untuk UI: kembalikan `"Rp0"` bila nominal null, bukan angka valid, atau negatif.
  if (nominal == null || !Number.isFinite(nominal) || nominal < 0) {
    return "Rp0";
  }
  // Bulatkan ke integer terdekat lalu sisipkan titik setiap 3 digit dari belakang via regex.
  const bulat = Math.round(nominal);
  return `Rp${bulat.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".")}`;
}
