/*
 * ============================================================================
 * src/lib/presensi.ts — Klien Pencatatan Presensi Terverifikasi Server (Geofencing, Kode Sesi, & Denda)
 * ============================================================================
 * Peran utama:
 *   Menjadi satu-satunya jalur resmi sisi klien untuk mencatat kehadiran praktikan ke server.
 *   Klien sengaja TIDAK menulis langsung ke koleksi Firestore `sessions/{sessionId}/attendance`
 *   agar perhitungan jarak geofencing (Haversine), verifikasi kode presensi, pengecekan jam server
 *   terhadap `dibukaPada` + grace period, serta pembuatan denda keterlambatan (`fines`) tidak dapat
 *   dimanipulasi dari perangkat pengguna.
 *
 * Alur terhubung:
 *   - Dipanggil oleh `catatPresensiPraktikan()` di `src/hooks/usePresensiPraktikan.ts`
 *     (yang dipicu dari modal `FormPresensi` di `src/app/praktikan/presensi/[sessionId].tsx`).
 *   - Jalur utama: mengirim `POST /api/presensi/catat` via `panggilBackend()` (`src/lib/backend.ts`)
 *     dengan header `Authorization: Bearer <Firebase ID Token>`.
 *   - Jalur fallback: bila `EXPO_PUBLIC_BACKEND_URL` kosong, memanggil Firebase Cloud Function
 *     callable `catatPresensi`.
 */
import { getFunctions, httpsCallable } from "@react-native-firebase/functions";
import type { Koordinat, StatusKetepatan } from "../types";
import { ambilUrlBackend, panggilBackend } from "./backend";

/** Payload permintaan presensi dari layar `src/app/praktikan/presensi/[sessionId].tsx` ke backend. */
interface CatatPresensiRequest {
  /** ID dokumen sesi Firestore (`sessions/{sessionId}`). */
  sessionId: string;
  /** Catatan singkat kehadiran yang diisi praktikan di `FormPresensi`. */
  catatan: string;
  /** Koordinat GPS perangkat (`latitude`, `longitude`, dan `akurasiMeter`) untuk validasi geofencing di server. */
  koordinat: Koordinat;
  /** Kode presensi 6 karakter yang dibagikan asisten saat sesi dibuka (wajib bila sesi memiliki `kodePresensi`). */
  kodePresensi?: string;
}

/** Respons hasil pencatatan presensi yang dikembalikan oleh endpoint `POST /api/presensi/catat`. */
export interface CatatPresensiResponse {
  /** Jarak akhir praktikan terhadap titik pusat laboratorium (dalam meter) hasil perhitungan server. */
  jarakMeter: number;
  /** Batas radius geofence laboratorium yang berlaku (dalam meter). */
  radiusMeter: number;
  /** Status ketepatan waktu kehadiran (`TEPAT_WAKTU` atau `TERLAMBAT`) berdasarkan `dibukaPada` & grace period. */
  statusKetepatan?: StatusKetepatan;
  /** Jumlah menit keterlambatan melewati grace period (0 jika tepat waktu). */
  terlambatMenit?: number;
  /** ID dokumen denda di koleksi `fines/{fineId}` bila praktikan tercatat terlambat, atau `null`. */
  fineId?: string | null;
  /** Nominal denda (Rupiah) yang otomatis dikenakan oleh server bila terlambat. */
  nominalDenda?: number;
}

/**
 * Satu-satunya jalur resmi (Sprint 3 & 4) untuk mencatat presensi praktikan ke backend,
 * sekaligus menghitung status ketepatan waktu dan menerbitkan denda otomatis bila terlambat.
 *
 * Alur eksekusi:
 *   1. Validasi defensif parameter di klien (`sessionId` anti-path-traversal, `catatan` tak kosong,
 *      serta angka koordinat GPS & akurasi harus finite).
 *   2. Jalur utama: bila `EXPO_PUBLIC_BACKEND_URL` terisi, kirim `POST /api/presensi/catat`
 *      melalui `panggilBackend()` (membawa Firebase Bearer Token). Server akan memverifikasi
 *      keanggotaan kelas, status sesi `DIBUKA`, kode presensi, radius GPS, menulis `attendance/{uid}`,
 *      dan menerbitkan dokumen `fines` + push notification bila terlambat.
 *   3. Jalur fallback: bila URL backend Vercel tidak disetel, panggil Firebase Cloud Function `catatPresensi`.
 */
export async function catatPresensi(
  input: CatatPresensiRequest,
): Promise<CatatPresensiResponse> {
  // Validasi 1: Pastikan `sessionId` ada dan tidak mengandung `/` (mencegah manipulasi path dokumen Firestore).
  if (!input.sessionId || input.sessionId.includes("/")) {
    throw new Error("Identitas sesi tidak valid.");
  }
  // Validasi 2: Pastikan praktikan mengisi catatan kehadiran sebelum dikirim ke server.
  if (!input.catatan.trim()) {
    throw new Error("Catatan presensi wajib diisi.");
  }
  // Validasi 3: Pastikan seluruh komponen koordinat GPS (lat, lng, akurasiMeter) berupa angka valid (finite).
  if (
    !Number.isFinite(input.koordinat.latitude) ||
    !Number.isFinite(input.koordinat.longitude) ||
    !Number.isFinite(input.koordinat.akurasiMeter ?? Number.NaN)
  ) {
    throw new Error("Lokasi perangkat belum tersedia.");
  }

  // Jalur utama: kirim ke backend HTTPS Vercel `POST /api/presensi/catat` via `src/lib/backend.ts`
  // (otomatis melampirkan Firebase ID Token di header `Authorization: Bearer ...`).
  if (ambilUrlBackend()) {
    return panggilBackend<CatatPresensiResponse>("/api/presensi/catat", {
      ...input,
    });
  }

  // Jalur fallback: bila backend Vercel belum dikonfigurasi, panggil Firebase Cloud Function callable `catatPresensi`.
  const functions = getFunctions();
  const panggil = httpsCallable<
    CatatPresensiRequest,
    CatatPresensiResponse
  >(functions, "catatPresensi");
  const hasil = await panggil(input);
  return hasil.data;
}
