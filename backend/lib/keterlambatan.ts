// backend/lib/keterlambatan.ts
// Peran: Utilitas murni sisi server (otoritatif) untuk perhitungan jarak Haversine GPS, evaluasi keterlambatan grace period,
// pembentukan ID tagihan denda deterministik, dan pemformatan nominal Rupiah.
// Alur terhubung:
// - Diimpor oleh: `backend/api/presensi/catat.ts` (validasi GPS, geofence, denda, dan notifikasi),
//   `backend/api/pembayaran/buat.ts` (validasi angka nominal via `isNumber`), dan `backend/api/midtrans/webhook.ts` (format Rupiah notifikasi FCM).
// - Cerminan sisi klien untuk pratinjau UI berada di `src/lib/denda.ts` (namun perhitungan resmi selalu mengacu pada modul server ini).

// Batas toleransi maksimum akurasi sinyal GPS praktikan (dalam meter) sebelum presensi ditolak.
export const BATAS_AKURASI_METER = 250;
// Radius rata-rata bumi (dalam meter) untuk rumus Haversine permukaan bola.
export const RADIUS_BUMI_METER = 6_371_000;
// Masa toleransi keterlambatan default (15 menit) bila dokumen `labs/{labId}` belum mengaturnya.
export const GRACE_PERIOD_DEFAULT_MENIT = 15;
// Batas atas aman grace period (180 menit / 3 jam) untuk mencegah salah konfigurasi nilai ekstrem.
export const GRACE_PERIOD_MAKS_MENIT = 180;
// Nominal denda default (Rp5.000) bila dokumen `labs/{labId}` tidak mencantumkan `nominalDenda`.
export const NOMINAL_DENDA_DEFAULT = 5_000;
// Batas atas nominal denda (Rp1.000.000) sebagai pagar pengaman konfigurasi laboratorium.
export const NOMINAL_DENDA_MAKS = 1_000_000;

/**
 * Type guard untuk memastikan nilai bertipe `number` dan berhingga (`Number.isFinite`).
 * Menolak `NaN`, `Infinity`, `null`, dan string angka agar kalkulasi koordinat/nominal di server aman.
 */
export function isNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/**
 * Menghitung jarak permukaan bumi (dalam meter) antara dua koordinat GPS menggunakan rumus Haversine.
 * Dipakai oleh `backend/api/presensi/catat.ts` untuk memverifikasi apakah praktikan berada di dalam `lab.radiusMeter`.
 */
export function hitungJarakMeter(
  latA: number,
  lngA: number,
  latB: number,
  lngB: number,
): number {
  // Langkah 1: Fungsi konversi sudut dari satuan derajat ke radian.
  const rad = (deg: number) => deg * (Math.PI / 180);
  // Langkah 2: Hitung selisih lintang (`dLat`) dan bujur (`dLng`) dalam radian.
  const dLat = rad(latB - latA);
  const dLng = rad(lngB - lngA);
  // Langkah 3: Hitung komponen `a` (setengah panjang tali busur kuadrat) pada rumus Haversine.
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(latA)) * Math.cos(rad(latB)) * Math.sin(dLng / 2) ** 2;
  // Langkah 4: Konversi ke sudut pusat `2 * atan2(sqrt(a), sqrt(1 - a))` lalu kalikan `RADIUS_BUMI_METER` menjadi meter.
  return RADIUS_BUMI_METER * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Membentuk ID dokumen Firestore `fines/{fineId}` secara deterministik (`${sessionId}_${uid}`).
 * Memastikan 1 praktikan pada 1 sesi praktikum maksimal hanya memiliki 1 dokumen tagihan denda (anti-duplikasi).
 */
export function buatFineId(sessionId: string, uid: string): string {
  return `${sessionId}_${uid}`;
}

/**
 * Mengevaluasi ketepatan waktu presensi berdasarkan jam server (`msPresensi`) terhadap waktu acuan mulai sesi (`msMulaiSesi`) + `gracePeriodMenit`.
 * Presensi yang masuk sebelum atau tepat pada batas grace period dinilai `TEPAT_WAKTU`; lewat 1 milidetik pun dihitung minimal 1 menit (`Math.ceil`).
 */
export function hitungKeterlambatanServer(
  msPresensi: number,
  msMulaiSesi: number | null,
  gracePeriodMenit: number,
): {
  statusKetepatan: "TEPAT_WAKTU" | "TERLAMBAT";
  terlambat: boolean;
  terlambatMenit: number;
} {
  // Langkah 1: Jika waktu mulai sesi kosong/tidak valid, berikan fallback aman `TEPAT_WAKTU` agar praktikan tidak dirugikan oleh data sesi yang rusak.
  if (msMulaiSesi == null || !Number.isFinite(msMulaiSesi)) {
    return { statusKetepatan: "TEPAT_WAKTU", terlambat: false, terlambatMenit: 0 };
  }
  // Langkah 2: Normalkan `gracePeriodMenit` dan clamp ke rentang aman `[0 .. GRACE_PERIOD_MAKS_MENIT]` (fallback 15 menit).
  const toleransi = Number.isFinite(gracePeriodMenit)
    ? Math.max(0, Math.min(GRACE_PERIOD_MAKS_MENIT, gracePeriodMenit))
    : GRACE_PERIOD_DEFAULT_MENIT;
  // Langkah 3: Hitung batas akhir tepat waktu (`msBatas`) dalam epoch milidetik (1 menit = 60.000 ms).
  const msBatas = msMulaiSesi + toleransi * 60_000;
  // Langkah 4: Jika presensi masuk sebelum atau tepat pada `msBatas`, nyatakan `TEPAT_WAKTU` (0 menit terlambat).
  if (msPresensi <= msBatas) {
    return { statusKetepatan: "TEPAT_WAKTU", terlambat: false, terlambatMenit: 0 };
  }
  // Langkah 5: Jika melewati `msBatas`, nyatakan `TERLAMBAT` dengan durasi dibulatkan ke atas per menit (`Math.ceil`, minimal 1 menit).
  return {
    statusKetepatan: "TERLAMBAT",
    terlambat: true,
    terlambatMenit: Math.max(1, Math.ceil((msPresensi - msBatas) / 60_000)),
  };
}

/**
 * Memformat angka nominal menjadi string mata uang Rupiah bertitik pemisah ribuan (contoh: `5000` -> `"Rp5.000"`).
 * Dipakai pada teks notifikasi FCM di `backend/api/presensi/catat.ts` dan `backend/api/midtrans/webhook.ts`.
 */
export function formatRupiah(nominal: number): string {
  // Pastikan tidak negatif dan dibulatkan ke integer terdekat sebelum penyisipan titik ribuan via regex.
  const bulat = Math.max(0, Math.round(nominal));
  return `Rp${bulat.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".")}`;
}
