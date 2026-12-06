/**
 * Layar Riwayat Pembayaran Praktikan (`/praktikan/pembayaran`, SRS-23): menampilkan ringkasan
 * total dibayar, jumlah transaksi, filter status (`semua`, `success`, `pending`, `failed`),
 * serta daftar kartu transaksi persisten dari koleksi Firestore `payments` & `fines` via
 * `useTagihanPraktikan`. Dipanggil dari tab Denda (`/praktikan/denda`) dan menavigasi kembali ke `/praktikan/denda` atau `/`.
 */
import { Link } from "expo-router";
import { useMemo, useState } from "react";
import { FlatList, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { KartuRiwayatPembayaran } from "../../components/praktikan/KartuTagihan";
import { Empty, ErrorBanner, Loading } from "../../components/shared/StatusLayar";
import { useAuth } from "../../context/AuthContext";
import { useTagihanPraktikan } from "../../hooks/useTagihanPraktikan";
import { formatRupiah } from "../../lib/denda";
import { radius, warna } from "../../theme";
import {
  filterPembayaran,
  ringkasPembayaran,
  type FilterPembayaran,
} from "../../utils/pembayaranPraktikan";

// Opsi pil filter status transaksi pembayaran
const OPSI_FILTER: { nilai: FilterPembayaran; label: string }[] = [
  { nilai: "semua", label: "Semua" },
  { nilai: "success", label: "Berhasil" },
  { nilai: "pending", label: "Menunggu" },
  { nilai: "failed", label: "Gagal" },
];

// Komponen utama layar riwayat pembayaran denda praktikan
export default function RiwayatPembayaranPraktikanScreen() {
  const { user, role, loading: loadingAuth } = useAuth();
  const uid = !loadingAuth && role === "PRAKTIKAN" ? user?.uid : undefined;
  // Langganan real-time koleksi payments dan fines milik praktikan
  const {
    pembayaran,
    mapTagihan,
    loading,
    error,
    dariCache,
    cobaLagi,
  } = useTagihanPraktikan(uid);

  const [filter, setFilter] = useState<FilterPembayaran>("semua");

  // Menghitung ringkasan nominal terbayar & menyaring transaksi sesuai filter aktif
  const ringkasan = useMemo(() => ringkasPembayaran(pembayaran), [pembayaran]);
  const daftarTampil = useMemo(
    () => filterPembayaran(pembayaran, filter),
    [pembayaran, filter],
  );

  if (loadingAuth) {
    return (
      <SafeAreaView style={styles.page} edges={["top"]}>
        <Loading />
      </SafeAreaView>
    );
  }

  if (!user || role !== "PRAKTIKAN" || !user.uid) {
    return (
      <SafeAreaView style={styles.page} edges={["top"]}>
        <View style={styles.content}>
          <Empty
            title={!user ? "Belum masuk" : "Akses tidak tersedia"}
            description="Riwayat pembayaran hanya tersedia untuk akun praktikan yang sudah masuk."
          />
          {/* Aksi kembali ke halaman masuk (/) jika pengguna bukan praktikan */}
          <Link href="/" replace asChild>
            <TouchableOpacity style={styles.linkButton} accessibilityRole="link">
              <Text style={styles.linkButtonText}>
                {user ? "Kembali" : "Ke halaman masuk"}
              </Text>
            </TouchableOpacity>
          </Link>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.page} edges={["top"]}>
      <FlatList
        data={error || loading ? [] : daftarTampil}
        keyExtractor={(item) => item.orderId}
        contentContainerStyle={styles.content}
        ItemSeparatorComponent={() => <View style={styles.separator} />}
        ListHeaderComponent={
          <View style={styles.header}>
            <View style={styles.topBar}>
              {/* Tombol kembali menuju daftar tagihan denda (/praktikan/denda) */}
              <Link href="/praktikan/denda" replace asChild>
                <TouchableOpacity
                  style={styles.backCircle}
                  accessibilityRole="link"
                  accessibilityLabel="Kembali ke tagihan denda"
                >
                  <Text accessible={false} style={styles.backArrow}>‹</Text>
                </TouchableOpacity>
              </Link>
              <Text accessibilityRole="header" style={styles.topTitle}>
                Riwayat pembayaran
              </Text>
              {/* Pintasan ke layar daftar tagihan denda (/praktikan/denda) */}
              <Link href="/praktikan/denda" asChild>
                <TouchableOpacity
                  style={styles.tagihanChip}
                  accessibilityRole="link"
                  accessibilityLabel="Lihat daftar tagihan denda"
                >
                  <Text style={styles.tagihanChipText}>Tagihan</Text>
                </TouchableOpacity>
              </Link>
            </View>

            <View style={styles.statRow}>
              <View style={styles.statCard}>
                <Text style={styles.statLabel}>Total dibayar</Text>
                <Text style={styles.statNumber}>
                  {formatRupiah(ringkasan.totalDibayar)}
                </Text>
                <Text style={styles.statSub}>{ringkasan.jumlahBerhasil} berhasil</Text>
              </View>
              <View style={styles.statCard}>
                <Text style={styles.statLabel}>Total transaksi</Text>
                <Text style={styles.statNumber}>{ringkasan.totalTransaksi}</Text>
                <Text style={styles.statSub}>{ringkasan.jumlahMenunggu} menunggu</Text>
              </View>
            </View>

            {/* Pil filter status pembayaran (Semua, Berhasil, Menunggu, Gagal) */}
            <View style={styles.filterRow}>
              {OPSI_FILTER.map((opsi) => {
                const aktif = filter === opsi.nilai;
                return (
                  <TouchableOpacity
                    key={opsi.nilai}
                    accessibilityRole="button"
                    accessibilityState={{ selected: aktif }}
                    onPress={() => setFilter(opsi.nilai)}
                    style={[styles.filterPill, aktif && styles.filterPillActive]}
                  >
                    <Text style={[styles.filterText, aktif && styles.filterTextActive]}>
                      {opsi.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {dariCache && !error ? (
              <Text style={styles.cacheNotice}>
                Menampilkan data tersimpan di perangkat. Data terbaru akan dimuat saat terhubung ke server.
              </Text>
            ) : null}
          </View>
        }
        renderItem={({ item }) => (
          <KartuRiwayatPembayaran
            transaksi={item}
            tanggalTagihan={mapTagihan.get(item.fineId)?.dibuatPada}
          />
        )}
        ListEmptyComponent={
          error ? (
            <View style={styles.feedback}>
              <ErrorBanner message={error} />
              {/* Aksi memuat ulang riwayat pembayaran jika terjadi galat */}
              <TouchableOpacity
                onPress={cobaLagi}
                style={styles.retryButton}
                accessibilityRole="button"
              >
                <Text style={styles.retryButtonText}>Coba lagi</Text>
              </TouchableOpacity>
            </View>
          ) : loading ? (
            <Loading label="Memuat riwayat pembayaranmu..." />
          ) : (
            <Empty
              title={
                filter === "semua"
                  ? "Belum ada riwayat pembayaran"
                  : "Tidak ada transaksi pada filter ini"
              }
              description={
                filter === "semua"
                  ? "Transaksi pembayaran denda yang sudah dibuat akan tersimpan di sini."
                  : "Pilih filter lain untuk melihat seluruh transaksi pembayaran."
              }
            />
          )
        }
      />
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
  header: { gap: 14, marginBottom: 18 },
  topBar: { flexDirection: "row", alignItems: "center", gap: 12 },
  backCircle: {
    width: 44,
    height: 44,
    borderRadius: radius.pil,
    backgroundColor: warna.kartuKaca,
    borderWidth: 1,
    borderColor: warna.garis,
    alignItems: "center",
    justifyContent: "center",
  },
  backArrow: { color: warna.utama, fontSize: 26, lineHeight: 28, marginTop: -2 },
  topTitle: { flex: 1, color: warna.teks, fontSize: 22, lineHeight: 28, fontWeight: "800" },
  tagihanChip: {
    minHeight: 38,
    paddingHorizontal: 14,
    borderRadius: radius.pil,
    borderWidth: 1,
    borderColor: warna.garisKuat,
    backgroundColor: warna.kartu,
    alignItems: "center",
    justifyContent: "center",
  },
  tagihanChipText: { color: warna.utama, fontSize: 13, fontWeight: "700" },
  statRow: { flexDirection: "row", gap: 12 },
  statCard: {
    flex: 1,
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: radius.kartu,
    borderWidth: 1,
    borderColor: warna.garis,
    backgroundColor: warna.kartuKaca,
    gap: 4,
  },
  statLabel: { color: warna.teksRedup, fontSize: 12, fontWeight: "600" },
  statNumber: { color: warna.teks, fontSize: 20, lineHeight: 26, fontWeight: "800" },
  statSub: { color: warna.teksRedup, fontSize: 12 },
  filterRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  filterPill: {
    minHeight: 38,
    paddingHorizontal: 14,
    borderRadius: radius.pil,
    borderWidth: 1,
    borderColor: warna.garis,
    backgroundColor: warna.kartuKaca,
    alignItems: "center",
    justifyContent: "center",
  },
  filterPillActive: {
    borderColor: warna.utama,
    backgroundColor: warna.utama,
  },
  filterText: { color: warna.utama, fontSize: 13, fontWeight: "700" },
  filterTextActive: { color: warna.utamaTeks },
  cacheNotice: { color: warna.peringatanTeks, fontSize: 13, lineHeight: 20 },
  separator: { height: 14 },
  feedback: { gap: 12 },
  retryButton: {
    alignSelf: "flex-start",
    minHeight: 44,
    paddingHorizontal: 18,
    borderRadius: radius.pil,
    borderWidth: 1,
    borderColor: warna.garisKuat,
    backgroundColor: warna.kartu,
    alignItems: "center",
    justifyContent: "center",
  },
  retryButtonText: { color: warna.utama, fontSize: 14, fontWeight: "700" },
  linkButton: {
    alignSelf: "flex-start",
    minHeight: 44,
    paddingHorizontal: 18,
    marginTop: 12,
    borderRadius: radius.pil,
    backgroundColor: warna.utama,
    alignItems: "center",
    justifyContent: "center",
  },
  linkButtonText: { color: warna.utamaTeks, fontSize: 14, fontWeight: "700" },
});
