// src/lib/presensi.ts
// Peran: Satu-satunya jalur client untuk mencatat presensi praktikan beserta validasi geofencing, kode sesi, dan keterlambatan/denda.
// Alur: Dipanggil oleh `catatPresensiPraktikan` (`src/hooks/usePresensiPraktikan.ts`); mengirim payload ke endpoint backend Vercel
// `POST /api/presensi/catat` (via `src/lib/backend.ts`), atau fallback ke Firebase Cloud Function callable `catatPresensi`.
import { getFunctions, httpsCallable } from "@react-native-firebase/functions";
import type { Koordinat, StatusKetepatan } from "../types";
import { ambilUrlBackend, panggilBackend } from "./backend";

interface CatatPresensiRequest {
  sessionId: string;
  catatan: string;
  koordinat: Koordinat;
  kodePresensi?: string;
}

export interface CatatPresensiResponse {
  jarakMeter: number;
  radiusMeter: number;
  statusKetepatan?: StatusKetepatan;
  terlambatMenit?: number;
  fineId?: string | null;
  nominalDenda?: number;
}

/** Satu-satunya jalur Sprint 3 & 4 untuk menulis attendance + hitung keterlambatan/denda. */
export async function catatPresensi(
  input: CatatPresensiRequest,
): Promise<CatatPresensiResponse> {
  if (!input.sessionId || input.sessionId.includes("/")) {
    throw new Error("Identitas sesi tidak valid.");
  }
  if (!input.catatan.trim()) {
    throw new Error("Catatan presensi wajib diisi.");
  }
  if (
    !Number.isFinite(input.koordinat.latitude) ||
    !Number.isFinite(input.koordinat.longitude) ||
    !Number.isFinite(input.koordinat.akurasiMeter ?? Number.NaN)
  ) {
    throw new Error("Lokasi perangkat belum tersedia.");
  }

  // Jalur utama: kirim ke backend HTTPS Vercel `/api/presensi/catat` bila EXPO_PUBLIC_BACKEND_URL tersedia
  if (ambilUrlBackend()) {
    return panggilBackend<CatatPresensiResponse>("/api/presensi/catat", {
      ...input,
    });
  }

  // Jalur fallback: panggil Firebase Cloud Function callable `catatPresensi`
  const functions = getFunctions();
  const panggil = httpsCallable<
    CatatPresensiRequest,
    CatatPresensiResponse
  >(functions, "catatPresensi");
  const hasil = await panggil(input);
  return hasil.data;
}
