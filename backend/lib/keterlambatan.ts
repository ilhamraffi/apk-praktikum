// backend/lib/keterlambatan.ts
// Peran: Utilitas murni sisi server untuk perhitungan jarak Haversine GPS, evaluasi keterlambatan grace period,
// pembentukan ID tagihan denda deterministik, dan pemformatan nominal Rupiah.
// Alur terhubung: Dipakai oleh `backend/api/presensi/catat.ts`, `backend/api/pembayaran/buat.ts`,
// dan `backend/api/midtrans/webhook.ts`.

export const BATAS_AKURASI_METER = 250;
export const RADIUS_BUMI_METER = 6_371_000;
export const GRACE_PERIOD_DEFAULT_MENIT = 15;
export const GRACE_PERIOD_MAKS_MENIT = 180;
export const NOMINAL_DENDA_DEFAULT = 5_000;
export const NOMINAL_DENDA_MAKS = 1_000_000;

/** Type guard untuk memastikan nilai berupa angka bertipe `number` dan berhingga (`Number.isFinite`). */
export function isNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/** Menghitung jarak permukaan bumi (meter) antara dua koordinat GPS menggunakan rumus Haversine. */
export function hitungJarakMeter(
  latA: number,
  lngA: number,
  latB: number,
  lngB: number,
): number {
  const rad = (deg: number) => deg * (Math.PI / 180);
  const dLat = rad(latB - latA);
  const dLng = rad(lngB - lngA);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(latA)) * Math.cos(rad(latB)) * Math.sin(dLng / 2) ** 2;
  return RADIUS_BUMI_METER * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/** Membentuk ID dokumen `fines/{fineId}` deterministik (`${sessionId}_${uid}`) agar 1 praktikan maksimal punya 1 denda per sesi. */
export function buatFineId(sessionId: string, uid: string): string {
  return `${sessionId}_${uid}`;
}

/** Mengevaluasi ketepatan waktu presensi server terhadap waktu mulai/dibuka + `gracePeriodMenit` (dibulatkan ke atas per menit). */
export function hitungKeterlambatanServer(
  msPresensi: number,
  msMulaiSesi: number | null,
  gracePeriodMenit: number,
): {
  statusKetepatan: "TEPAT_WAKTU" | "TERLAMBAT";
  terlambat: boolean;
  terlambatMenit: number;
} {
  if (msMulaiSesi == null || !Number.isFinite(msMulaiSesi)) {
    return { statusKetepatan: "TEPAT_WAKTU", terlambat: false, terlambatMenit: 0 };
  }
  const toleransi = Number.isFinite(gracePeriodMenit)
    ? Math.max(0, Math.min(GRACE_PERIOD_MAKS_MENIT, gracePeriodMenit))
    : GRACE_PERIOD_DEFAULT_MENIT;
  const msBatas = msMulaiSesi + toleransi * 60_000;
  if (msPresensi <= msBatas) {
    return { statusKetepatan: "TEPAT_WAKTU", terlambat: false, terlambatMenit: 0 };
  }
  return {
    statusKetepatan: "TERLAMBAT",
    terlambat: true,
    terlambatMenit: Math.max(1, Math.ceil((msPresensi - msBatas) / 60_000)),
  };
}

/** Memformat angka nominal menjadi teks Rupiah bertitik pemisah ribuan (contoh: `Rp5.000`). */
export function formatRupiah(nominal: number): string {
  const bulat = Math.max(0, Math.round(nominal));
  return `Rp${bulat.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".")}`;
}
