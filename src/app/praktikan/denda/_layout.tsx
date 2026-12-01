// src/app/praktikan/denda/_layout.tsx
// Daftar tagihan denda dan detail pembayaran Midtrans berada dalam satu tab "Denda".
import { Stack } from "expo-router";

export default function DendaPraktikanLayout() {
  return <Stack screenOptions={{ headerShown: false }} />;
}
