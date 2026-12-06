/**
 * Layout tumpukan (Stack) untuk alur presensi berbasis lokasi praktikan pada segmen `/praktikan/presensi/*`.
 * Membungkus layar `[sessionId].tsx` (SRS-09, SRS-10) dan dipetakan ke sorotan tab Beranda
 * oleh `src/app/praktikan/_layout.tsx`.
 */
import { Stack } from "expo-router";

// Navigator stack tanpa header bawaan untuk halaman validasi lokasi & presensi
export default function PresensiPraktikanLayout() {
  return <Stack screenOptions={{ headerShown: false }} />;
}
