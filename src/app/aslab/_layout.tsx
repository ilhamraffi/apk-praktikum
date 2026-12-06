/*
 * Layout navigator tab bawah untuk ruang Aslab (`/aslab/*`).
 * Diakses setelah pengguna memilih peran ASLAB di `/pilih-peran` atau diarahkan oleh RouteGuard.
 * Menghubungkan 5 layar tab melalui komponen `BilahTab`: `index` (Dashboard), `lab` (Kelola Lab/Kelas/Sesi),
 * `bulk` (Bulk Insert), `perpindahan` (Pindah Kelas), dan `profil` (Profil Aslab).
 */
import { Tabs } from "expo-router";
import { BilahTab, type ItemTab } from "../../components/navigasi/BilahTab";

// Daftar item tab navigasi bawah yang memetakan rute file di folder src/app/aslab/.
const ITEM: ItemTab[] = [
  { name: "index", label: "Dashboard", ikon: "beranda" },
  { name: "lab", label: "Lab", ikon: "peta" },
  { name: "bulk", label: "Bulk", ikon: "izin" },
  { name: "perpindahan", label: "Pindah", ikon: "riwayat" },
  { name: "profil", label: "Profil", ikon: "profil" },
];

// Navigator tab utama Aslab dengan bilah tab kustom tanpa header bawaan.
export default function AslabLayout() {
  return (
    <Tabs
      backBehavior="history"
      screenOptions={{ headerShown: false }}
      tabBar={(props) => <BilahTab {...props} item={ITEM} />}
    >
      <Tabs.Screen name="index" />
      <Tabs.Screen name="lab" />
      <Tabs.Screen name="bulk" />
      <Tabs.Screen name="perpindahan" />
      <Tabs.Screen name="profil" />
    </Tabs>
  );
}
