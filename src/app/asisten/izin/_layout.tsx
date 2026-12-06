/**
 * Layout tumpukan (Stack) untuk tab Izin Asisten pada segmen `/asisten/izin/*`.
 * Menyatukan daftar pengajuan izin (`index.tsx`) dan detail keputusan izin (`[izinId].tsx`)
 * dalam satu tab Izin dari `src/app/asisten/_layout.tsx`.
 */
import { Stack } from "expo-router";

// Navigator stack tanpa header bawaan untuk alur pemeriksaan izin asisten
export default function IzinAsistenLayout() {
  return <Stack screenOptions={{ headerShown: false }} />;
}