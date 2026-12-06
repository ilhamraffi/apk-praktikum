/**
 * Layout tumpukan (Stack) untuk tab Denda Praktikan pada segmen `/praktikan/denda/*`.
 * Menyatukan daftar tagihan denda (`index.tsx`) dan detail/checkout Midtrans (`[fineId].tsx`)
 * dalam satu tab Denda dari `src/app/praktikan/_layout.tsx`.
 */
import { Stack } from "expo-router";

// Navigator stack tanpa header bawaan untuk alur daftar & pembayaran denda
export default function DendaPraktikanLayout() {
  return <Stack screenOptions={{ headerShown: false }} />;
}
