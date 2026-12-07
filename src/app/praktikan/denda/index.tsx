/**
 * Layar Daftar Tagihan Denda Praktikan (`/praktikan/denda`, SRS-22).
 *
 * Peran utama:
 * - Menampilkan ringkasan nominal & jumlah tagihan denda (belum lunas vs lunas).
 * - Menyediakan filter status (`Semua`, `Belum lunas`, `Lunas`) dan daftar kartu tagihan real-time.
 * - Menyediakan tombol bayar langsung ke Midtrans Snap Sandbox dari setiap kartu tagihan.
 *
 * Alur terhubung:
 * - Membaca koleksi Firestore `fines` & `payments` secara real-time melalui hook `useTagihanPraktikan`
 *   (`src/hooks/useTagihanPraktikan.ts`).
 * - Aksi bayar memanggil `buatTransaksiDenda()` (`src/lib/pembayaran.ts`) -> `POST /api/pembayaran/buat`
 *   (`backend/api/pembayaran/buat.ts`) -> membuka Midtrans Snap di `expo-web-browser`.
 * - Navigasi keluar ke `/praktikan` (beranda praktikan), `/praktikan/pembayaran` (riwayat pembayaran SRS-23),
 *   `/praktikan/denda/[fineId]` (rincian tagihan via `KartuTagihanDenda`), atau `/` (halaman masuk jika bukan praktikan).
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

// Daftar opsi pil filter untuk menyaring daftar tagihan denda di tampilan utama
const OPSI_FILTER: { nilai: FilterTagihan; label: string }[] = [
  { nilai: "semua", label: "Semua" },
  { nilai: "belum_lunas", label: "Belum lunas" },
  { nilai: "lunas", label: "Lunas" },
];

// Komponen utama layar daftar tagihan denda keterlambatan praktikan (`/praktikan/denda`)
export default function DaftarDendaPraktikanScreen() {
  // Mengambil status autentikasi, akun aktif (`user`), dan peran (`role`) dari AuthContext
  const { user, role, loading: loadingAuth } = useAuth();
  // Hanya kirim `uid` ke hook Firestore apabila autentikasi selesai dan akun benar-benar berperan PRAKTIKAN
  const uid = !loadingAuth && role === "PRAKTIKAN" ? user?.uid : undefined;
  // Langganan real-time koleksi Firestore `fines` dan `payments` milik `uid` praktikan
  const {
    tagihan,
    mapPembayaranPerTagihan,
    loading,
    error,
    dariCache,
    cobaLagi,
  } = useTagihanPraktikan(uid);

  // State tab filter status tagihan aktif (`"semua" | "belum_lunas" | "lunas"`)
  const [filter, setFilter] = useState<FilterTagihan>("semua");
  // State ID tagihan yang sedang diproses ke Midtrans (menampilkan spinner di kartu terkait & menonaktifkan tombol kartu lain)
  const [sedangBayarId, setSedangBayarId] = useState<string | null>(null);
  // State pesan galat sementara jika pembuatan transaksi backend atau pembukaan browser Midtrans gagal
  const [errorBayar, setErrorBayar] = useState<string | null>(null);
  // State pesan informasi setelah browser Midtrans ditutup (menjelaskan status diperbarui otomatis oleh webhook)
  const [infoBayar, setInfoBayar] = useState<string | null>(null);
  // Ref kunci sinkron (mutex) agar klik ganda cepat tidak memicu 2 request `buatTransaksiDenda` sebelum React sempat re-render
  const sedangBayarRef = useRef(false);
  // Ref penanda status mount layar agar pemanggilan `setState` setelah `await WebBrowser.openBrowserAsync()` aman dari memory leak
  const aktifRef = useRef(true);

  // Effect lifecycle mount/unmount: set `aktifRef` ke `true` saat layar aktif dan `false` saat layar ditutup/pindah rute
  useEffect(() => {
    aktifRef.current = true;
    return () => {
      aktifRef.current = false;
    };
  }, []);

  // Memo agregasi total nominal & jumlah tagihan belum lunas vs lunas untuk kartu statistik di header
  const ringkasan = useMemo(() => ringkasTagihan(tagihan), [tagihan]);
  // Memo daftar tagihan yang sudah disaring sesuai pil `filter` aktif agar tidak dihitung ulang tiap render
  const daftarTampil = useMemo(() => filterTagihan(tagihan, filter), [tagihan, filter]);

  /**
   * Handler tombol bayar langsung pada kartu tagihan:
   * 1. Guard mencegah klik ganda, ID kosong, atau pembayaran ulang pada tagihan yang sudah lunas (`status === "success"`).
   * 2. Jika tagihan masih `pending` dan punya `orderIdTerakhir`, pakai ulang `redirectUrl` pending yang aman (hemat order).
   * 3. Jika belum ada URL pending valid, panggil `buatTransaksiDenda()` (`src/lib/pembayaran.ts`) -> `POST /api/pembayaran/buat`
   *    (`backend/api/pembayaran/buat.ts`) untuk membuat transaksi Midtrans Snap baru.
   * 4. Validasi URL HTTPS lalu buka halaman checkout Midtrans Snap di `expo-web-browser`.
   */
  const handleBayar = async (item: TagihanDenda) => {
    // Guard: hentikan jika dokumen tidak punya ID, tagihan sudah lunas, atau proses bayar lain masih berjalan
    if (!item.id || item.status === "success" || sedangBayarRef.current) return;
    // Aktifkan kunci sinkron & reset pesan feedback sebelum memulai proses asinkron
    sedangBayarRef.current = true;
    setSedangBayarId(item.id);
    setErrorBayar(null);
    setInfoBayar(null);

    try {
      let targetUrl: string | null = null;
      // Langkah 1: cek apakah sudah ada transaksi `pending` terakhir milik tagihan ini agar bisa dilanjutkan tanpa buat order baru
      if (item.status === "pending" && item.orderIdTerakhir) {
        const transaksiTerkait = mapPembayaranPerTagihan
          .get(item.id)
          ?.find((trx) => trx.orderId === item.orderIdTerakhir && trx.status === "pending");
        // Pastikan URL redirect yang tersimpan valid & berprotokol HTTPS
        targetUrl = urlPembayaranAman(transaksiTerkait?.redirectUrl);
      }

      // Langkah 2: jika tidak ada tautan pending valid, buat order Midtrans baru via backend Vercel
      // Alur: `buatTransaksiDenda(item.id)` (`src/lib/pembayaran.ts`) -> `POST /api/pembayaran/buat` (`backend/api/pembayaran/buat.ts`)
      if (!targetUrl) {
        const hasil = await buatTransaksiDenda(item.id);
        targetUrl = urlPembayaranAman(hasil.redirectUrl);
      }

      // Langkah 3: tolak membuka browser jika URL dari cache maupun server tidak lolos validasi HTTPS
      if (!targetUrl) {
        throw new Error("Tautan pembayaran Midtrans tidak valid.");
      }

      // Langkah 4: buka halaman pembayaran Midtrans Snap Sandbox di browser in-app (`expo-web-browser`)
      await WebBrowser.openBrowserAsync(targetUrl);
      // Langkah 5: setelah pengguna kembali dari browser, tampilkan info sinkronisasi webhook jika layar masih aktif
      if (aktifRef.current) {
        setInfoBayar(
          "Status tagihan akan diperbarui otomatis setelah konfirmasi diterima dari Midtrans.",
        );
      }
    } catch (err) {
      // Tangkap error jaringan/backend/validasi dan tampilkan pesan ramah pengguna jika layar masih terpasang
      if (aktifRef.current) {
        setErrorBayar(pesanError(err));
      }
    } finally {
      // Selalu lepaskan kunci bayar agar pengguna bisa mencoba lagi, lalu matikan spinner jika komponen masih aktif
      sedangBayarRef.current = false;
      if (aktifRef.current) {
        setSedangBayarId(null);
      }
    }
  };

  // Guard 1: tahan tampilan dengan indikator loading selama status sesi Firebase Auth belum selesai dimuat
  if (loadingAuth) {
    return (
      <SafeAreaView style={styles.page} edges={["top"]}>
        <Loading />
      </SafeAreaView>
    );
  }

  // Guard 2: batasi layar hanya untuk akun yang sudah login dengan peran `PRAKTIKAN` dan memiliki `uid` valid
  if (!user || role !== "PRAKTIKAN" || !user.uid) {
    return (
      <SafeAreaView style={styles.page} edges={["top"]}>
        <View style={styles.content}>
          <Empty
            title={!user ? "Belum masuk" : "Akses tidak tersedia"}
            description="Tagihan denda hanya tersedia untuk akun praktikan yang sudah masuk."
          />
          {/* Link navigasi: mengganti rute saat ini kembali ke halaman awal/masuk (`/`) */}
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
              {/* Link tombol kembali: mengganti rute menuju beranda jadwal praktikan (`/praktikan`) */}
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
              {/* Link tombol pintasan Riwayat: menavigasi ke layar riwayat seluruh pembayaran (`/praktikan/pembayaran`, SRS-23) */}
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

            {/* Ringkasan statistik denda: nominal & jumlah tagihan belum lunas vs sudah lunas */}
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

            {/* Pil filter status tagihan: klik memanggil `setFilter(opsi.nilai)` untuk menyaring daftar tagihan */}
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

            {/* Banner error pembayaran bila panggilan backend / pembukaan Midtrans gagal */}
            {errorBayar ? <ErrorBanner message={errorBayar} /> : null}

            {/* Kotak informasi pasca menutup halaman Midtrans mengenai pembaruan status otomatis via webhook */}
            {infoBayar ? (
              <View accessibilityLiveRegion="polite" style={styles.infoBox}>
                <Text style={styles.infoText}>{infoBayar}</Text>
              </View>
            ) : null}

            {/* Pemberitahuan saat data Firestore sementara dibaca dari cache lokal perangkat (offline) */}
            {dariCache && !error ? (
              <Text style={styles.cacheNotice}>
                Menampilkan data tersimpan di perangkat. Status terbaru akan dimuat saat terhubung ke server.
              </Text>
            ) : null}
          </View>
        }
        renderItem={({ item }) => (
          /* KartuTagihanDenda: tombol "Rincian" menavigasi ke `/praktikan/denda/[fineId]`, tombol bayar memicu `handleBayar(target)` */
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
              {/* Tombol Coba lagi: memanggil `cobaLagi()` dari `useTagihanPraktikan` untuk menyambung ulang listener Firestore */}
              <TouchableOpacity
                onPress={cobaLagi}
                style={styles.retryButton}
                accessibilityRole="button"
              >
                <Text style={styles.retryButtonText}>Coba lagi</Text>
              </TouchableOpacity>
            </View>
          ) : loading ? (
            /* Status memuat saat snapshot awal koleksi `fines` dan `payments` belum diterima */
            <Loading label="Memuat tagihan dendamu..." />
          ) : (
            /* Status kosong menyesuaikan filter aktif (`belum_lunas`, `lunas`, atau `semua`) */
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
