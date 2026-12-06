/**
 * Layar Beranda ruang Asisten (`/asisten`): menampilkan sapaan, statistik ringkas sesi,
 * status notifikasi perangkat, filter jadwal praktikum, dan modal pembuatan sesi baru.
 * Membaca data Firestore (`sessions`, `classes`, `labs`) via `useDaftarSesi`, `useDaftarKelas`,
 * `useDaftarLab`, menulis sesi baru via `buatSesi`, serta menavigasi ke `/asisten/[sesiId]`
 * lewat `KartuJadwal` atau ke `/` jika akses ditolak.
 */
import { Link } from "expo-router";
import { useMemo, useState } from "react";
import {
  FlatList,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { FormSesi } from "../../components/asisten/FormSesi";
import { KartuJadwal } from "../../components/asisten/KartuJadwal";
import { DropdownFilterWaktu } from "../../components/shared/DropdownFilterWaktu";
import { HeaderBeranda } from "../../components/shared/HeaderBeranda";
import { KartuStatistik } from "../../components/shared/KartuStatistik";
import { PeringatanNotifikasi } from "../../components/shared/PeringatanPerangkat";
import {
  Empty,
  ErrorBanner,
  Loading,
} from "../../components/shared/StatusLayar";
import { useAuth } from "../../context/AuthContext";
import { useWajibAsisten } from "../../hooks/useWajibAsisten";
import { useDaftarKelas } from "../../hooks/useKelas";
import { useDaftarLab } from "../../hooks/useLab";
import { buatSesi, useDaftarSesi } from "../../hooks/useSesi";
import { radius, warna } from "../../theme";
import {
  filterSesiBerdasarkanWaktu,
  ringkasSesi,
  type FilterWaktu,
} from "../../utils/ringkasanSesi";

// Komponen utama layar beranda jadwal praktikum asisten
export default function JadwalAsistenScreen() {
  const {
    user,
    statusNotifikasi,
    errorNotifikasi,
    aktifkanUlangNotifikasi,
  } = useAuth();
  // Memastikan pengguna yang masuk berhak mengakses ruang asisten
  const { loading: loadingAuth, boleh } = useWajibAsisten();
  const { sesi, loading, error } = useDaftarSesi();
  const { mapKelas } = useDaftarKelas();
  const { mapLab } = useDaftarLab();
  const [formTerbuka, setFormTerbuka] = useState(false);
  const [filterWaktu, setFilterWaktu] = useState<FilterWaktu>("minggu");

  // Menyaring sesi berdasarkan rentang waktu aktif sambil memprioritaskan sesi berstatus DIBUKA di paling atas
  const sekarang = useMemo(() => new Date(), []);
  const sesiTampil = useMemo(() => {
    const hasil = filterSesiBerdasarkanWaktu(sesi, filterWaktu, sekarang);
    // Pastikan sesi yang sedang DIBUKA selalu tampil di atas
    const dibuka = sesi.filter((s) => s.status === "DIBUKA");
    const idsDibuka = new Set(dibuka.map((s) => s.id));
    return [...dibuka, ...hasil.filter((s) => !idsDibuka.has(s.id))];
  }, [filterWaktu, sekarang, sesi]);

  if (loadingAuth) {
    return (
      <SafeAreaView style={styles.page} edges={["top"]}>
        <Loading />
      </SafeAreaView>
    );
  }

  if (!boleh) {
    return (
      <SafeAreaView style={styles.page} edges={["top"]}>
        <View style={styles.denied}>
          <Text style={styles.deniedTitle}>Akses ditolak</Text>
          <Text style={styles.deniedText}>
            Halaman ini hanya untuk asisten. Silakan masuk sebagai asisten.
          </Text>
          {/* Aksi kembali ke halaman login utama (/) bagi pengguna non-asisten */}
          <Link href="/" asChild>
            <TouchableOpacity style={styles.deniedBtn}>
              <Text style={styles.deniedBtnText}>Ke halaman masuk</Text>
            </TouchableOpacity>
          </Link>
        </View>
      </SafeAreaView>
    );
  }

  // Helper untuk memformat nama dan kode kelas dari mapKelas berdasarkan classId
  const labelKelas = (classId: string) => {
    const k = mapKelas.get(classId);
    return k ? `${k.nama} (${k.kode})` : undefined;
  };
  // Menghitung ringkasan angka sesi (hari ini, sedang dibuka, total)
  const ringkas = ringkasSesi(sesi, sekarang);

  return (
    <SafeAreaView style={styles.page} edges={["top"]}>
      <FlatList
        data={sesiTampil}
        keyExtractor={(item, index) => item.id || `sesi-${index}`}
        renderItem={({ item }) => (
          /* KartuJadwal akan menavigasi ke detail sesi (/asisten/[sesiId]) saat ditekan */
          <KartuJadwal sesi={item} kelasLabel={labelKelas(item.classId)} />
        )}
        contentContainerStyle={styles.content}
        ItemSeparatorComponent={() => <View style={styles.separator} />}
        ListHeaderComponent={
          <View style={styles.header}>
            <HeaderBeranda nama={user?.nama} peran="Ruang asisten" />

            <View style={styles.statistik}>
              <KartuStatistik angka={ringkas.hariIni} label="Sesi hari ini" />
              <KartuStatistik angka={ringkas.dibuka} label="Sedang dibuka" />
              <KartuStatistik angka={ringkas.total} label="Total sesi" />
            </View>

            {/* Peringatan izin push notification dengan aksi aktivasi ulang */}
            {statusNotifikasi ? (
              <PeringatanNotifikasi
                status={statusNotifikasi}
                pesanError={errorNotifikasi}
                onCobaLagi={() => void aktifkanUlangNotifikasi?.()}
              />
            ) : null}

            <View style={styles.seksi}>
              <Text accessibilityRole="header" style={styles.seksiJudul}>
                Jadwal praktikum
              </Text>
              {/* Membuka modal FormSesi untuk menambahkan sesi praktikum baru */}
              <TouchableOpacity
                accessibilityRole="button"
                activeOpacity={0.85}
                style={styles.tombolTambah}
                onPress={() => setFormTerbuka(true)}
              >
                <Text style={styles.tombolTambahTeks}>+ Tambah sesi</Text>
              </TouchableOpacity>
            </View>

            {/* Filter rentang waktu daftar jadwal (mis. minggu ini, bulan ini, semua) */}
            <DropdownFilterWaktu nilai={filterWaktu} onUbah={setFilterWaktu} />

            {error ? <ErrorBanner message={error} /> : null}
          </View>
        }
        ListEmptyComponent={
          loading ? (
            <Loading />
          ) : (
            <Empty
              title={
                sesi.length > 0
                  ? "Tidak ada jadwal minggu ini"
                  : "Belum ada jadwal"
              }
              description={
                sesi.length > 0
                  ? "Anda memiliki jadwal pada minggu lainnya. Buka tab Kelas › Sesi untuk melihat atau mengubah seluruh sesi."
                  : "Tambahkan sesi praktikum untuk memulai."
              }
            />
          )
        }
      />

      {/* Modal tambah sesi baru yang menyimpan dokumen ke koleksi sessions via buatSesi */}
      {formTerbuka ? (
        <FormSesi
          daftarKelas={Array.from(mapKelas.values())}
          daftarLab={Array.from(mapLab.values())}
          onBatal={() => setFormTerbuka(false)}
          onSimpan={buatSesi}
        />
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: warna.latar },
  content: {
    flexGrow: 1,
    width: "100%",
    maxWidth: 640,
    alignSelf: "center",
    padding: 20,
    paddingBottom: 112,
  },
  separator: { height: 16 },
  header: { marginBottom: 20, gap: 20 },
  statistik: { flexDirection: "row", gap: 10 },
  aksiBaris: { flexDirection: "row", gap: 10 },
  tombolLab: {
    flex: 1,
    height: 46,
    paddingHorizontal: 14,
    borderRadius: radius.pil,
    borderWidth: 1,
    borderColor: warna.garis,
    backgroundColor: warna.kartuKaca,
    alignItems: "center",
    justifyContent: "center",
  },
  tombolLabTeks: {
    color: warna.utama,
    fontSize: 14,
    lineHeight: 18,
    fontWeight: "700",
    textAlign: "center",
  },
  seksi: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  seksiJudul: { flexShrink: 1, color: warna.teks, fontSize: 20, lineHeight: 28, fontWeight: "700" },
  tombolTambah: {
    minHeight: 44,
    paddingHorizontal: 18,
    borderRadius: radius.pil,
    backgroundColor: warna.utama,
    alignItems: "center",
    justifyContent: "center",
  },
  tombolTambahTeks: { color: warna.utamaTeks, fontSize: 14, fontWeight: "700" },
  denied: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
    gap: 10,
  },
  deniedTitle: { color: warna.teks, fontSize: 22, fontWeight: "700" },
  deniedText: { color: warna.teksRedup, fontSize: 15, lineHeight: 24, textAlign: "center" },
  deniedBtn: { marginTop: 12, paddingHorizontal: 20, paddingVertical: 12, borderRadius: radius.pil, backgroundColor: warna.utama },
  deniedBtnText: { color: warna.utamaTeks, fontWeight: "700" },
});