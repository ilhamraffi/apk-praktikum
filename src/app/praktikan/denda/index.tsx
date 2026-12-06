/**
 * Layar Daftar Tagihan Denda Praktikan (`/praktikan/denda`, SRS-22): menampilkan ringkasan
 * nominal denda belum lunas & lunas, filter tagihan, serta tombol bayar langsung ke Midtrans Sandbox.
 * Membaca koleksi Firestore `fines` dan `payments` lewat `useTagihanPraktikan`, memanggil endpoint
 * backend `buatTransaksiDenda` lalu membuka WebBrowser Midtrans, serta menavigasi ke `/praktikan`,
 * `/praktikan/pembayaran`, `/praktikan/denda/[fineId]` (via `KartuTagihanDenda`), atau `/`.
 */
import { Link } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { useEffect, useMemo, useRef, useState } from "react";
import { FlatList, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { KartuTagihanDenda } from "../../../components/praktikan/KartuTagihan";
import { Empty, ErrorBanner, Loading } from "../../../components/shared/StatusLayar";
import { useAuth } from "../../../context/AuthContext";
import { useTagihanPraktikan } from "../../../hooks/useTagihanPraktikan";
import { formatRupiah } from "../../../lib/denda";
import { pesanError } from "../../../lib/errors";
import { buatTransaksiDenda } from "../../../lib/pembayaran";
import { radius, warna } from "../../../theme";
import type { TagihanDenda } from "../../../types";
import {
  filterTagihan,
  ringkasTagihan,
  urlPembayaranAman,
  type FilterTagihan,
} from "../../../utils/pembayaranPraktikan";

// Pilihan pil filter status pelunasan tagihan denda
const OPSI_FILTER: { nilai: FilterTagihan; label: string }[] = [
  { nilai: "semua", label: "Semua" },
  { nilai: "belum_lunas", label: "Belum lunas" },
  { nilai: "lunas", label: "Lunas" },
];

// Komponen utama layar daftar tagihan denda keterlambatan praktikan
export default function DaftarDendaPraktikanScreen() {
  const { user, role, loading: loadingAuth } = useAuth();
  const uid = !loadingAuth && role === "PRAKTIKAN" ? user?.uid : undefined;
  // Langganan real-time daftar tagihan denda dan histori pembayaran per tagihan
  const {
    tagihan,
    mapPembayaranPerTagihan,
    loading,
    error,
    dariCache,
    cobaLagi,
  } = useTagihanPraktikan(uid);

  const [filter, setFilter] = useState<FilterTagihan>("semua");
  const [sedangBayarId, setSedangBayarId] = useState<string | null>(null);
  const [errorBayar, setErrorBayar] = useState<string | null>(null);
  const [infoBayar, setInfoBayar] = useState<string | null>(null);
  const sedangBayarRef = useRef(false);
  const aktifRef = useRef(true);

  // Melacak status mount komponen agar pembaruan state setelah await WebBrowser tetap aman
  useEffect(() => {
    aktifRef.current = true;
    return () => {
      aktifRef.current = false;
    };
  }, []);

  // Menghitung total nominal/jumlah tagihan serta menyaring daftar berdasarkan filter aktif
  const ringkasan = useMemo(() => ringkasTagihan(tagihan), [tagihan]);
  const daftarTampil = useMemo(() => filterTagihan(tagihan, filter), [tagihan, filter]);

  // Menangani aksi bayar tagihan: memakai ulang tautan pending jika ada atau membuat transaksi baru via backend lalu membuka Midtrans di WebBrowser
  const handleBayar = async (item: TagihanDenda) => {
    if (!item.id || item.status === "success" || sedangBayarRef.current) return;
    sedangBayarRef.current = true;
    setSedangBayarId(item.id);
    setErrorBayar(null);
    setInfoBayar(null);

    try {
      let targetUrl: string | null = null;
      if (item.status === "pending" && item.orderIdTerakhir) {
        const transaksiTerkait = mapPembayaranPerTagihan
          .get(item.id)
          ?.find((trx) => trx.orderId === item.orderIdTerakhir && trx.status === "pending");
        targetUrl = urlPembayaranAman(transaksiTerkait?.redirectUrl);
      }

      if (!targetUrl) {
        const hasil = await buatTransaksiDenda(item.id);
        targetUrl = urlPembayaranAman(hasil.redirectUrl);
      }

      if (!targetUrl) {
        throw new Error("Tautan pembayaran Midtrans tidak valid.");
      }

      await WebBrowser.openBrowserAsync(targetUrl);
      if (aktifRef.current) {
        setInfoBayar(
          "Status tagihan akan diperbarui otomatis setelah konfirmasi diterima dari Midtrans.",
        );
      }
    } catch (err) {
      if (aktifRef.current) {
        setErrorBayar(pesanError(err));
      }
    } finally {
      sedangBayarRef.current = false;
      if (aktifRef.current) {
        setSedangBayarId(null);
      }
    }
  };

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
            description="Tagihan denda hanya tersedia untuk akun praktikan yang sudah masuk."
          />
          {/* Mengarahkan kembali ke halaman masuk (/) jika pengguna bukan praktikan */}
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
        keyExtractor={(item) => item.id ?? ""}
        contentContainerStyle={styles.content}
        ItemSeparatorComponent={() => <View style={styles.separator} />}
        ListHeaderComponent={
          <View style={styles.header}>
            <View style={styles.topBar}>
              {/* Tombol kembali menuju beranda jadwal praktikan (/praktikan) */}
              <Link href="/praktikan" replace asChild>
                <TouchableOpacity
                  style={styles.backCircle}
                  accessibilityRole="link"
                  accessibilityLabel="Kembali ke beranda"
                >
                  <Text accessible={false} style={styles.backArrow}>‹</Text>
                </TouchableOpacity>
              </Link>
              <Text accessibilityRole="header" style={styles.topTitle}>
                Tagihan denda
              </Text>
              {/* Pintasan menuju layar riwayat seluruh transaksi pembayaran (/praktikan/pembayaran) */}
              <Link href="/praktikan/pembayaran" asChild>
                <TouchableOpacity
                  style={styles.historyChip}
                  accessibilityRole="link"
                  accessibilityLabel="Buka riwayat pembayaran"
                >
                  <Text style={styles.historyChipText}>Riwayat</Text>
                </TouchableOpacity>
              </Link>
            </View>

            <View style={styles.statRow}>
              <View style={styles.statCard}>
                <Text style={styles.statLabel}>Belum lunas</Text>
                <Text style={styles.statNumber}>
                  {formatRupiah(ringkasan.totalNominalBelumLunas)}
                </Text>
                <Text style={styles.statSub}>{ringkasan.jumlahBelumLunas} tagihan</Text>
              </View>
              <View style={styles.statCard}>
                <Text style={styles.statLabel}>Sudah lunas</Text>
                <Text style={styles.statNumber}>{ringkasan.jumlahLunas}</Text>
                <Text style={styles.statSub}>
                  {formatRupiah(ringkasan.totalNominalLunas)}
                </Text>
              </View>
            </View>

            {/* Pil filter status tagihan (Semua, Belum lunas, Lunas) */}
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

            {errorBayar ? <ErrorBanner message={errorBayar} /> : null}

            {infoBayar ? (
              <View accessibilityLiveRegion="polite" style={styles.infoBox}>
                <Text style={styles.infoText}>{infoBayar}</Text>
              </View>
            ) : null}

            {dariCache && !error ? (
              <Text style={styles.cacheNotice}>
                Menampilkan data tersimpan di perangkat. Status terbaru akan dimuat saat terhubung ke server.
              </Text>
            ) : null}
          </View>
        }
        renderItem={({ item }) => (
          /* KartuTagihanDenda menavigasi ke detail (/praktikan/denda/[fineId]) atau memicu handleBayar */
          <KartuTagihanDenda
            tagihan={item}
            onBayar={(target) => void handleBayar(target)}
            sedangMemproses={sedangBayarId === item.id}
            nonaktif={sedangBayarId !== null}
          />
        )}
        ListEmptyComponent={
          error ? (
            <View style={styles.feedback}>
              <ErrorBanner message={error} />
              {/* Aksi memuat ulang daftar tagihan denda saat galat */}
              <TouchableOpacity
                onPress={cobaLagi}
                style={styles.retryButton}
                accessibilityRole="button"
              >
                <Text style={styles.retryButtonText}>Coba lagi</Text>
              </TouchableOpacity>
            </View>
          ) : loading ? (
            <Loading label="Memuat tagihan dendamu..." />
          ) : (
            <Empty
              title={
                filter === "belum_lunas"
                  ? "Tidak ada tagihan belum lunas"
                  : filter === "lunas"
                    ? "Belum ada tagihan lunas"
                    : "Tidak ada tagihan denda"
              }
              description={
                filter === "semua"
                  ? "Kamu belum memiliki tagihan denda keterlambatan."
                  : "Ubah filter untuk melihat tagihan lainnya."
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
  historyChip: {
    minHeight: 38,
    paddingHorizontal: 14,
    borderRadius: radius.pil,
    borderWidth: 1,
    borderColor: warna.garisKuat,
    backgroundColor: warna.kartu,
    alignItems: "center",
    justifyContent: "center",
  },
  historyChipText: { color: warna.utama, fontSize: 13, fontWeight: "700" },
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
  filterRow: { flexDirection: "row", gap: 8 },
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
  infoBox: {
    padding: 14,
    borderRadius: radius.kecil,
    backgroundColor: warna.permukaanLembut,
    borderWidth: 1,
    borderColor: warna.garisKuat,
  },
  infoText: { color: warna.teksIsi, fontSize: 13, lineHeight: 20 },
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
