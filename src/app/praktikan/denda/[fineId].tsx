/**
 * Layar Rincian 1 Tagihan Denda Praktikan (`/praktikan/denda/[fineId]`, SRS-22).
 *
 * Peran utama:
 * - Menampilkan rincian lengkap satu tagihan denda (praktikum, modul, nominal, keterlambatan, status, & riwayat order).
 * - Memungkinkan praktikan melanjutkan checkout Midtrans Snap yang masih pending atau membuat transaksi baru.
 * - Menerima pembaruan status pelunasan secara real-time setelah webhook Midtrans memperbarui Firestore.
 *
 * Alur terhubung:
 * - Dipanggil dari tombol "Rincian" pada `/praktikan/denda` (`KartuTagihanDenda`) atau tombol "Lihat tagihan"
 *   pada `/praktikan/pembayaran` (`KartuRiwayatPembayaran`).
 * - Membaca koleksi Firestore `fines` & `payments` secara real-time melalui `useTagihanPraktikan`
 *   (`src/hooks/useTagihanPraktikan.ts`).
 * - Aksi bayar baru memanggil `buatTransaksiDenda()` (`src/lib/pembayaran.ts`) -> `POST /api/pembayaran/buat`
 *   (`backend/api/pembayaran/buat.ts`) -> membuka Midtrans Snap di `expo-web-browser`.
 * - Navigasi keluar ke `/praktikan/denda` (daftar tagihan), `/praktikan/pembayaran` (riwayat pembayaran), atau `/` (halaman masuk).
 */
import { Link, useLocalSearchParams } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  KartuRiwayatPembayaran,
  LencanaStatusPembayaran,
} from "../../../components/praktikan/KartuTagihan";
import { Empty, ErrorBanner, Loading } from "../../../components/shared/StatusLayar";
import { useAuth } from "../../../context/AuthContext";
import { useTagihanPraktikan } from "../../../hooks/useTagihanPraktikan";
import { formatRupiah } from "../../../lib/denda";
import { pesanError } from "../../../lib/errors";
import { buatTransaksiDenda } from "../../../lib/pembayaran";
import { radius, warna } from "../../../theme";
import {
  formatOrderIdRingkas,
  formatWaktuPembayaran,
  infoStatusTagihan,
  urlPembayaranAman,
} from "../../../utils/pembayaranPraktikan";

// Komponen utama layar rincian & pembayaran satu tagihan denda (`/praktikan/denda/[fineId]`)
export default function DetailDendaPraktikanScreen() {
  // Membaca segmen parameter dinamis `fineId` dari rute Expo Router (`/praktikan/denda/[fineId]`)
  const { fineId } = useLocalSearchParams<{ fineId?: string | string[] }>();
  // Normalisasi `fineId` menjadi string bersih (mengabaikan bentuk array/spasi berlebih)
  const id = typeof fineId === "string" ? fineId.trim() : "";
  // Mengambil status autentikasi, akun aktif (`user`), dan peran (`role`) dari AuthContext
  const { user, role, loading: loadingAuth } = useAuth();
  // Listener Firestore hanya aktif jika autentikasi selesai, peran PRAKTIKAN, dan parameter `id` tersedia
  const uid = !loadingAuth && role === "PRAKTIKAN" && id ? user?.uid : undefined;

  // Langganan real-time koleksi `fines` & `payments` milik `uid` praktikan beserta peta lookup cepat
  const {
    mapTagihan,
    mapPembayaranPerTagihan,
    loading,
    error,
    dariCache,
    cobaLagi,
  } = useTagihanPraktikan(uid);

  // State indikator loading saat menyiapkan transaksi backend atau sedang membuka halaman Midtrans
  const [sedangMemproses, setSedangMemproses] = useState(false);
  // State pesan galat pembayaran bila request ke backend atau validasi URL gagal
  const [errorBayar, setErrorBayar] = useState<string | null>(null);
  // State pesan informasi setelah browser Midtrans ditutup (menjelaskan status diperbarui otomatis lewat webhook)
  const [infoBayar, setInfoBayar] = useState<string | null>(null);
  // Ref kunci sinkron (mutex) mencegah klik ganda tombol bayar memicu 2 transaksi bersamaan sebelum state re-render
  const kunciBayarRef = useRef(false);
  // Ref penanda status mount komponen agar `setState` pasca `await` (WebBrowser / backend) tidak jalan saat layar sudah ditutup
  const aktifRef = useRef(true);

  // Effect lifecycle mount/unmount: set `aktifRef` ke `true` saat layar terpasang dan `false` saat dibersihkan
  useEffect(() => {
    aktifRef.current = true;
    return () => {
      aktifRef.current = false;
    };
  }, []);

  // Lookup tagihan berdasarkan `id` dari peta milik `uid` login (otomatis `undefined` jika bukan milik akun ini)
  const tagihan = id ? mapTagihan.get(id) : undefined;
  // Memo daftar seluruh riwayat percobaan transaksi pembayaran (`payments`) khusus untuk `fineId` ini
  const riwayatTagihan = useMemo(
    () => (id ? mapPembayaranPerTagihan.get(id) ?? [] : []),
    [id, mapPembayaranPerTagihan],
  );

  // Memo mencari transaksi berstatus `pending` yang cocok dengan `orderIdTerakhir` agar bisa dilanjutkan tanpa buat order baru
  const transaksiPendingTerakhir = useMemo(() => {
    if (!tagihan || tagihan.status !== "pending" || !tagihan.orderIdTerakhir) {
      return null;
    }
    return (
      riwayatTagihan.find(
        (trx) => trx.orderId === tagihan.orderIdTerakhir && trx.status === "pending",
      ) ?? null
    );
  }, [riwayatTagihan, tagihan]);

  // Validasi protokol HTTPS pada `redirectUrl` transaksi pending sebelum ditawarkan di tombol "Lanjutkan pembayaran Midtrans"
  const urlTertundaAman = urlPembayaranAman(transaksiPendingTerakhir?.redirectUrl);

  /**
   * Helper membuka halaman pembayaran Midtrans Snap Sandbox di browser in-app (`expo-web-browser`).
   * Setelah pengguna menutup browser, jika layar masih aktif (`aktifRef.current`), tampilkan pesan bahwa
   * status akan diperbarui otomatis oleh webhook Midtrans ke Firestore.
   */
  const bukaHalamanMidtrans = async (url: string) => {
    await WebBrowser.openBrowserAsync(url);
    if (aktifRef.current) {
      setInfoBayar(
        "Status pembayaran diperbarui otomatis setelah konfirmasi dari Midtrans. Jika kamu menutup halaman sebelum selesai, status tetap menunggu.",
      );
    }
  };

  /**
   * Handler tombol "Lanjutkan pembayaran Midtrans":
   * 1. Guard mencegah aksi bila URL pending tidak tersedia atau `kunciBayarRef` sedang terkunci.
   * 2. Kunci proses & tampilkan status loading.
   * 3. Langsung panggil `bukaHalamanMidtrans(urlTertundaAman)` tanpa membuat order baru di backend.
   * 4. Lepaskan kunci di blok `finally` setelah selesai atau gagal.
   */
  const lanjutkanTransaksiTertunda = async () => {
    // Guard: abaikan jika tidak ada URL pending aman atau proses pembayaran lain sedang berlangsung
    if (!urlTertundaAman || kunciBayarRef.current) return;
    // Aktifkan kunci sinkron & reset pesan galat/info sebelum membuka browser
    kunciBayarRef.current = true;
    setSedangMemproses(true);
    setErrorBayar(null);
    setInfoBayar(null);
    try {
      // Buka kembali tautan Midtrans Snap yang masih berstatus pending
      await bukaHalamanMidtrans(urlTertundaAman);
    } catch (err) {
      if (aktifRef.current) setErrorBayar(pesanError(err));
    } finally {
      // Selalu buka kunci dan matikan loading agar tombol dapat digunakan lagi
      kunciBayarRef.current = false;
      if (aktifRef.current) setSedangMemproses(false);
    }
  };

  /**
   * Handler tombol "Buat transaksi baru" / "Bayar via Midtrans" / "Bayar ulang via Midtrans":
   * 1. Guard menolak jika tagihan kosong, sudah lunas (`status === "success"`), atau `kunciBayarRef` terkunci.
   * 2. Panggil `buatTransaksiDenda(tagihan.id)` (`src/lib/pembayaran.ts`) -> `POST /api/pembayaran/buat`
   *    (`backend/api/pembayaran/buat.ts`) untuk membuat order Midtrans Snap Sandbox baru & menulis `payments`.
   * 3. Validasi `redirectUrl` lewat `urlPembayaranAman()` (wajib HTTPS).
   * 4. Panggil `bukaHalamanMidtrans(urlAman)` untuk membuka halaman Snap di `expo-web-browser`.
   */
  const mulaiPembayaranBaru = async () => {
    // Guard: hentikan jika tagihan tidak valid, sudah lunas, atau proses bayar sedang terkunci
    if (!tagihan?.id || tagihan.status === "success" || kunciBayarRef.current) return;
    // Kunci aksi pembayaran & reset banner pesan sebelum memanggil backend
    kunciBayarRef.current = true;
    setSedangMemproses(true);
    setErrorBayar(null);
    setInfoBayar(null);
    try {
      // Langkah 1: minta backend membuat transaksi Midtrans Snap baru (Server Key aman di server Vercel)
      const hasil = await buatTransaksiDenda(tagihan.id);
      // Langkah 2: validasi bahwa URL redirect dari server benar-benar HTTPS yang aman
      const urlAman = urlPembayaranAman(hasil.redirectUrl);
      if (!urlAman) {
        throw new Error("Tautan pembayaran Midtrans dari server tidak valid.");
      }
      // Langkah 3: buka halaman checkout Midtrans Snap di browser in-app
      await bukaHalamanMidtrans(urlAman);
    } catch (err) {
      if (aktifRef.current) setErrorBayar(pesanError(err));
    } finally {
      // Selalu lepas kunci mutex dan reset loading pada blok finally
      kunciBayarRef.current = false;
      if (aktifRef.current) setSedangMemproses(false);
    }
  };

  // Guard 1: tampilkan indikator loading selama proses pemeriksaan sesi Firebase Auth berlangsung
  if (loadingAuth) {
    return (
      <SafeAreaView style={styles.page} edges={["top"]}>
        <Loading />
      </SafeAreaView>
    );
  }

  // Guard 2: tolak akses jika belum login atau peran bukan `PRAKTIKAN`
  if (!user || role !== "PRAKTIKAN" || !user.uid) {
    return (
      <SafeAreaView style={styles.page} edges={["top"]}>
        <View style={styles.content}>
          <Empty
            title={!user ? "Belum masuk" : "Akses tidak tersedia"}
            description="Rincian tagihan ini hanya tersedia untuk akun praktikan."
          />
          {/* Link navigasi: mengarahkan kembali ke halaman awal/masuk (`/`) */}
          <Link href="/" replace asChild>
            <TouchableOpacity style={styles.primaryButton} accessibilityRole="link">
              <Text style={styles.primaryButtonText}>
                {user ? "Kembali" : "Ke halaman masuk"}
              </Text>
            </TouchableOpacity>
          </Link>
        </View>
      </SafeAreaView>
    );
  }

  // Memetakan status tagihan (`pending` / `success` / `failed`) ke label & properti UI
  const infoStatus = tagihan ? infoStatusTagihan(tagihan.status) : null;

  return (
    <SafeAreaView style={styles.page} edges={["top"]}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.topBar}>
          {/* Link tombol kembali: mengganti rute menuju daftar tagihan denda (`/praktikan/denda`) */}
          <Link href="/praktikan/denda" replace asChild>
            <TouchableOpacity
              style={styles.backCircle}
              accessibilityRole="link"
              accessibilityLabel="Kembali ke daftar tagihan"
            >
              <Text accessible={false} style={styles.backArrow}>‹</Text>
            </TouchableOpacity>
          </Link>
          <Text accessibilityRole="header" style={styles.topTitle}>
            Rincian tagihan
          </Text>
        </View>

        {/* Peringatan saat snapshot Firestore sementara dibaca dari cache lokal perangkat (offline) */}
        {dariCache && !error ? (
          <Text style={styles.cacheNotice}>
            Menampilkan data tersimpan di perangkat. Status terbaru akan dimuat saat terhubung ke server.
          </Text>
        ) : null}

        {error ? (
          <View style={styles.feedback}>
            <ErrorBanner message={error} />
            {/* Tombol Coba lagi: memanggil `cobaLagi()` dari `useTagihanPraktikan` untuk menyambung ulang listener Firestore */}
            <TouchableOpacity
              onPress={cobaLagi}
              style={styles.secondaryButton}
              accessibilityRole="button"
            >
              <Text style={styles.secondaryButtonText}>Coba lagi</Text>
            </TouchableOpacity>
          </View>
        ) : loading ? (
          /* Status memuat selama snapshot awal Firestore belum diterima */
          <Loading label="Memuat rincian tagihan..." />
        ) : !tagihan || !infoStatus ? (
          /* Guard isolasi kepemilikan data: jika `fineId` tidak ada atau milik akun praktikan lain,
             `mapTagihan.get(id)` bernilai `undefined` (karena query dibatasi `where("uid", "==", uid)`)
             sehingga mencegah praktikan mengintip tagihan milik orang lain. */
          <View style={styles.feedback}>
            <Empty
              title="Tagihan tidak ditemukan"
              description="Tagihan denda tidak tersedia atau bukan milik akunmu."
            />
            {/* Link navigasi kembali ke daftar tagihan (`/praktikan/denda`) bila `fineId` tidak ditemukan */}
            <Link href="/praktikan/denda" replace asChild>
              <TouchableOpacity style={styles.secondaryButton} accessibilityRole="link">
                <Text style={styles.secondaryButtonText}>Kembali ke daftar tagihan</Text>
              </TouchableOpacity>
            </Link>
          </View>
        ) : (
          <>
            {/* Kartu informasi utama rincian tagihan denda */}
            <View style={styles.card}>
              <View style={styles.cardHeader}>
                <Text style={styles.eyebrow}>TAGIHAN DENDA</Text>
                <LencanaStatusPembayaran status={tagihan.status} jenis="tagihan" />
              </View>

              <Text style={styles.sessionTitle}>{tagihan.namaPraktikum || "Praktikum"}</Text>
              {tagihan.modul ? <Text style={styles.sessionSub}>{tagihan.modul}</Text> : null}

              <View style={styles.nominalBox}>
                <Text style={styles.nominalLabel}>Total yang harus dibayar</Text>
                <Text style={styles.nominalValue}>{formatRupiah(tagihan.nominal)}</Text>
              </View>

              <View style={styles.metaList}>
                <View style={styles.metaRow}>
                  <Text style={styles.metaLabel}>Status</Text>
                  <Text style={styles.metaValue}>{infoStatus.label}</Text>
                </View>
                <View style={styles.metaRow}>
                  <Text style={styles.metaLabel}>Keterlambatan</Text>
                  <Text style={styles.metaValue}>
                    {tagihan.terlambatMenit > 0 ? `${tagihan.terlambatMenit} menit` : "-"}
                  </Text>
                </View>
                <View style={styles.metaRow}>
                  <Text style={styles.metaLabel}>Tanggal tagihan</Text>
                  <Text style={styles.metaValue}>
                    {formatWaktuPembayaran(tagihan.dibuatPada)}
                  </Text>
                </View>
                {/* Baris Waktu lunas hanya muncul apabila tagihan sudah berstatus `success` */}
                {tagihan.status === "success" ? (
                  <View style={styles.metaRow}>
                    <Text style={styles.metaLabel}>Waktu lunas</Text>
                    <Text style={styles.metaValue}>
                      {formatWaktuPembayaran(tagihan.dibayarPada ?? tagihan.diperbaruiPada)}
                    </Text>
                  </View>
                ) : null}
                {/* Menampilkan Order ID Midtrans terakhir (diringkas agar rapi 1 baris) jika pernah dibuat */}
                {tagihan.orderIdTerakhir ? (
                  <View style={styles.metaRow}>
                    <Text style={styles.metaLabel}>Order terakhir</Text>
                    <Text style={styles.metaValue} numberOfLines={1}>
                      {formatOrderIdRingkas(tagihan.orderIdTerakhir)}
                    </Text>
                  </View>
                ) : null}
              </View>

              {/* Catatan aturan bisnis SRS: denda keterlambatan tidak mengubah status kehadiran */}
              <View style={styles.noteBox}>
                <Text style={styles.noteText}>
                  Denda tidak mempengaruhi status kehadiran
                </Text>
              </View>
            </View>

            {/* Banner error bila aksi pembayaran gagal */}
            {errorBayar ? <ErrorBanner message={errorBayar} /> : null}

            {/* Kotak informasi sinkronisasi webhook pasca menutup browser Midtrans */}
            {infoBayar ? (
              <View accessibilityLiveRegion="polite" style={styles.infoBox}>
                <Text style={styles.infoText}>{infoBayar}</Text>
              </View>
            ) : null}

            {/* Guard status lunas (`tagihan.status === "success"`): menyembunyikan seluruh tombol bayar
                untuk mencegah pembayaran ganda, dan menggantinya dengan kartu lunas + pintasan riwayat */}
            {tagihan.status === "success" ? (
              <View style={styles.successCard}>
                <Text style={styles.successTitle}>Tagihan sudah lunas</Text>
                {/* Link navigasi: membuka layar riwayat seluruh transaksi pembayaran (`/praktikan/pembayaran`, SRS-23) */}
                <Link href="/praktikan/pembayaran" asChild>
                  <TouchableOpacity
                    accessibilityRole="link"
                    activeOpacity={0.85}
                    style={styles.primaryButton}
                  >
                    <Text style={styles.primaryButtonText}>Lihat riwayat pembayaran</Text>
                  </TouchableOpacity>
                </Link>
              </View>
            ) : (
              /* Panel aksi pembayaran Midtrans untuk tagihan belum lunas (`pending` atau `failed`) */
              <View style={styles.actionCard}>
                {urlTertundaAman ? (
                  <>
                    {/* Tombol Lanjutkan pembayaran Midtrans: memanggil `lanjutkanTransaksiTertunda()` untuk membuka ulang URL Snap pending */}
                    <TouchableOpacity
                      accessibilityRole="button"
                      accessibilityState={{ disabled: sedangMemproses }}
                      activeOpacity={0.85}
                      disabled={sedangMemproses}
                      onPress={() => void lanjutkanTransaksiTertunda()}
                      style={[
                        styles.primaryButton,
                        sedangMemproses && styles.buttonDisabled,
                      ]}
                    >
                      {sedangMemproses ? (
                        <View style={styles.loadingInline}>
                          <ActivityIndicator size="small" color={warna.utamaTeks} />
                          <Text style={styles.primaryButtonText}>Membuka Midtrans...</Text>
                        </View>
                      ) : (
                        <Text style={styles.primaryButtonText}>
                          Lanjutkan pembayaran Midtrans
                        </Text>
                      )}
                    </TouchableOpacity>
                    {/* Tombol Buat transaksi baru: memanggil `mulaiPembayaranBaru()` -> `buatTransaksiDenda()` -> `POST /api/pembayaran/buat` */}
                    <TouchableOpacity
                      accessibilityRole="button"
                      accessibilityState={{ disabled: sedangMemproses }}
                      activeOpacity={0.85}
                      disabled={sedangMemproses}
                      onPress={() => void mulaiPembayaranBaru()}
                      style={[
                        styles.secondaryButton,
                        sedangMemproses && styles.buttonDisabled,
                      ]}
                    >
                      <Text style={styles.secondaryButtonText}>Buat transaksi baru</Text>
                    </TouchableOpacity>
                  </>
                ) : (
                  /* Tombol Bayar / Bayar ulang via Midtrans: memanggil `mulaiPembayaranBaru()` untuk membuat order Snap baru via backend */
                  <TouchableOpacity
                    accessibilityRole="button"
                    accessibilityState={{ disabled: sedangMemproses }}
                    activeOpacity={0.85}
                    disabled={sedangMemproses}
                    onPress={() => void mulaiPembayaranBaru()}
                    style={[
                      styles.primaryButton,
                      sedangMemproses && styles.buttonDisabled,
                    ]}
                  >
                    {sedangMemproses ? (
                      <View style={styles.loadingInline}>
                        <ActivityIndicator size="small" color={warna.utamaTeks} />
                        <Text style={styles.primaryButtonText}>Menyiapkan Midtrans...</Text>
                      </View>
                    ) : (
                      <Text style={styles.primaryButtonText}>
                        {tagihan.status === "failed"
                          ? "Bayar ulang via Midtrans"
                          : "Bayar via Midtrans"}
                      </Text>
                    )}
                  </TouchableOpacity>
                )}
                <Text style={styles.gatewayHint}>
                  Pembayaran diproses aman lewat Midtrans Snap Sandbox. Status diperbarui otomatis setelah verifikasi server.
                </Text>
              </View>
            )}

            {/* Daftar riwayat percobaan transaksi pembayaran (`payments`) yang terhubung dengan `fineId` ini */}
            {riwayatTagihan.length > 0 ? (
              <View style={styles.historySection}>
                <Text accessibilityRole="header" style={styles.sectionTitle}>
                  Riwayat transaksi tagihan ini
                </Text>
                {riwayatTagihan.map((trx) => (
                  /* `tampilTautanTagihan={false}` karena pengguna sudah berada di layar rincian tagihan yang bersangkutan */
                  <KartuRiwayatPembayaran
                    key={trx.orderId}
                    transaksi={trx}
                    tanggalTagihan={tagihan.dibuatPada}
                    tampilTautanTagihan={false}
                  />
                ))}
              </View>
            ) : null}
          </>
        )}
      </ScrollView>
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
    gap: 16,
  },
  topBar: { flexDirection: "row", alignItems: "center", gap: 14 },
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
  cacheNotice: { color: warna.peringatanTeks, fontSize: 13, lineHeight: 20 },
  feedback: { gap: 12 },
  card: {
    padding: 20,
    backgroundColor: warna.kartuKaca,
    borderWidth: 1,
    borderColor: warna.garis,
    borderRadius: radius.kartu,
    gap: 12,
  },
  cardHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  eyebrow: {
    color: warna.teksRedup,
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 0.6,
  },
  sessionTitle: { color: warna.teks, fontSize: 21, lineHeight: 28, fontWeight: "800" },
  sessionSub: { color: warna.teksRedup, fontSize: 14, lineHeight: 20, marginTop: -6 },
  nominalBox: {
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: radius.kecil,
    backgroundColor: warna.permukaanLembut,
    gap: 4,
  },
  nominalLabel: { color: warna.teksRedup, fontSize: 12, fontWeight: "600" },
  nominalValue: { color: warna.utama, fontSize: 24, lineHeight: 30, fontWeight: "800" },
  metaList: { gap: 8, marginTop: 4 },
  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  metaLabel: { color: warna.teksRedup, fontSize: 14, lineHeight: 20 },
  metaValue: {
    flex: 1,
    color: warna.teks,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: "700",
    textAlign: "right",
  },
  noteBox: {
    marginTop: 4,
    padding: 12,
    borderRadius: radius.kecil,
    backgroundColor: warna.latar,
    borderWidth: 1,
    borderColor: warna.garis,
  },
  noteText: { color: warna.teksIsi, fontSize: 13, lineHeight: 19 },
  infoBox: {
    padding: 14,
    borderRadius: radius.kecil,
    backgroundColor: warna.permukaanLembut,
    borderWidth: 1,
    borderColor: warna.garisKuat,
  },
  infoText: { color: warna.teksIsi, fontSize: 13, lineHeight: 20 },
  actionCard: {
    padding: 18,
    borderRadius: radius.kartu,
    backgroundColor: warna.kartu,
    borderWidth: 1,
    borderColor: warna.garis,
    gap: 10,
  },
  successCard: {
    padding: 18,
    borderRadius: radius.kartu,
    backgroundColor: warna.suksesLatar,
    borderWidth: 1,
    borderColor: warna.garis,
    gap: 10,
  },
  successTitle: { color: warna.suksesTeks, fontSize: 16, fontWeight: "800" },
  primaryButton: {
    minHeight: 48,
    paddingHorizontal: 18,
    borderRadius: radius.pil,
    backgroundColor: warna.utama,
    alignItems: "center",
    justifyContent: "center",
  },
  primaryButtonText: { color: warna.utamaTeks, fontSize: 15, fontWeight: "700" },
  secondaryButton: {
    minHeight: 46,
    paddingHorizontal: 18,
    borderRadius: radius.pil,
    borderWidth: 1,
    borderColor: warna.garisKuat,
    backgroundColor: warna.kartu,
    alignItems: "center",
    justifyContent: "center",
  },
  secondaryButtonText: { color: warna.utama, fontSize: 14, fontWeight: "700" },
  buttonDisabled: { opacity: 0.6 },
  loadingInline: { flexDirection: "row", alignItems: "center", gap: 8 },
  gatewayHint: {
    color: warna.teksRedup,
    fontSize: 12,
    lineHeight: 18,
    textAlign: "center",
  },
  historySection: { gap: 12, marginTop: 4 },
  sectionTitle: { color: warna.teks, fontSize: 18, lineHeight: 24, fontWeight: "800" },
});
