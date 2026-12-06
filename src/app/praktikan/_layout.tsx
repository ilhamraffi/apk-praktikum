/**
 * Layout navigasi tab untuk ruang Praktikan pada segmen `/praktikan/*`.
 * Merender `BilahTab` kustom dengan 5 tab utama (Beranda, Peta, Denda, Riwayat, Profil)
 * serta memetakan rute turunan (`[sesiId]`, `presensi`, `izin`, `pembayaran`) lewat `alias`
 * agar sorotan tab tetap konsisten saat membuka layar detail atau alur presensi/pembayaran.
 */
import { Tabs } from "expo-router";
import { BilahTab, type ItemTab } from "../../components/navigasi/BilahTab";

// Daftar 5 tab utama yang ditampilkan pada bilah navigasi bawah praktikan
const ITEM: ItemTab[] = [
  { name: "index", label: "Beranda", ikon: "beranda" },
  { name: "peta", label: "Peta", ikon: "peta" },
  { name: "denda", label: "Denda", ikon: "denda" },
  { name: "riwayat", label: "Riwayat", ikon: "riwayat" },
  { name: "profil", label: "Profil", ikon: "profil" },
];

// Navigator tab utama ruang praktikan dengan pemetaan alias rute sekunder
export default function PraktikanLayout() {
  return (
    <Tabs
      backBehavior="history"
      screenOptions={{ headerShown: false }}
      tabBar={(props) => (
        <BilahTab
          {...props}
          item={ITEM}
          // Memetakan layar detail/sub-alur ke tab induk yang sesuai di BilahTab
          alias={{
            "[sesiId]": "index",
            presensi: "index",
            izin: "index",
            pembayaran: "denda",
          }}
        />
      )}
    >
      {/* Tab Beranda jadwal praktikan (/praktikan) */}
      <Tabs.Screen name="index" />
      {/* Tab Peta lokasi laboratorium (/praktikan/peta) */}
      <Tabs.Screen name="peta" />
      {/* Tab daftar & detail denda keterlambatan (/praktikan/denda) */}
      <Tabs.Screen name="denda" />
      {/* Layar checkout pembayaran denda yang dipetakan ke tab Denda (/praktikan/pembayaran) */}
      <Tabs.Screen name="pembayaran" />
      {/* Tab riwayat kehadiran praktikan (/praktikan/riwayat) */}
      <Tabs.Screen name="riwayat" />
      {/* Layar pengajuan & daftar izin praktikan yang dipetakan ke tab Beranda (/praktikan/izin) */}
      <Tabs.Screen name="izin" />
      {/* Tab profil akun praktikan (/praktikan/profil) */}
      <Tabs.Screen name="profil" />
      {/* Layar detail satu sesi praktikum (/praktikan/[sesiId]) */}
      <Tabs.Screen name="[sesiId]" />
      {/* Stack alur presensi QR + GPS (/praktikan/presensi/[sessionId]) */}
      <Tabs.Screen name="presensi" />
    </Tabs>
  );
}