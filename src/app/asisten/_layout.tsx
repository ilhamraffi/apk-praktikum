/**
 * Layout navigasi tab untuk ruang Asisten Praktikum (Asprak) pada segmen `/asisten/*`.
 * Merender BilahTab kustom berisi 4 tab utama (Beranda, Sesi, Izin, Profil) serta
 * menyembunyikan layar detail `[sesiId]` dari tab bar dengan alias sorotan ke `index`.
 * Terhubung ke layar `index`, `kelas`, `izin/_layout`, `profil`, dan `[sesiId]`.
 */
import { Tabs } from "expo-router";
import { BilahTab, type ItemTab } from "../../components/navigasi/BilahTab";

// Daftar item tab yang ditampilkan pada bilah navigasi bawah asisten
const ITEM: ItemTab[] = [
  { name: "index", label: "Beranda", ikon: "beranda" },
  { name: "kelas", label: "Sesi", ikon: "kelas" },
  { name: "izin", label: "Izin", ikon: "izin" },
  { name: "profil", label: "Profil", ikon: "profil" },
];

// Navigator tab utama ruang asisten dengan perilaku tombol kembali berbasis riwayat
export default function AsistenLayout() {
  return (
    <Tabs
      backBehavior="history"
      screenOptions={{ headerShown: false }}
      tabBar={(props) => (
        <BilahTab
          {...props}
          item={ITEM}
          // Alias agar rute detail [sesiId] menyorot tab Beranda dan rute lab menyorot tab Sesi
          alias={{ "[sesiId]": "index", lab: "kelas" }}
        />
      )}
    >
      {/* Tab Beranda jadwal & ringkasan sesi asisten (/asisten) */}
      <Tabs.Screen name="index" />
      {/* Tab manajemen sesi praktikum per kelas (/asisten/kelas) */}
      <Tabs.Screen name="kelas" />
      {/* Tab daftar & verifikasi pengajuan izin praktikan (/asisten/izin) */}
      <Tabs.Screen name="izin" />
      {/* Tab profil akun asisten (/asisten/profil) */}
      <Tabs.Screen name="profil" />
      {/* Layar detail sesi & presensi, tidak tampil di tab bar (/asisten/[sesiId]) */}
      <Tabs.Screen name="[sesiId]" />
    </Tabs>
  );
}
