/**
 * Layar Rincian 1 Tagihan Denda Praktikan (`/praktikan/denda/[fineId]`, SRS-22): menampilkan
 * detail keterlambatan & nominal, memulai atau melanjutkan checkout Midtrans Snap Sandbox melalui
 * endpoint backend `buatTransaksiDenda`, serta memantau pembaruan status real-time hasil webhook
 * dari koleksi Firestore `fines` & `payments`. Dipanggil dari `/praktikan/denda` dan menavigasi
 * kembali ke `/praktikan/denda`, ke `/praktikan/pembayaran`, atau ke `/`.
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

// Komponen utama layar detail dan pembayaran satu tagihan denda
export default function DetailDendaPraktikanScreen() {
  // Membaca parameter dinamis fineId dari URL rute
  const { fineId } = useLocalSearchParams<{ fineId?: string | string[] }>();
  const id = typeof fineId === "string" ? fineId.trim() : "";
  const { user, role, loading: loadingAuth } = useAuth();
  const uid = !loadingAuth && role === "PRAKTIKAN" && id ? user?.uid : undefined;

  // Langganan real-time tagihan dan daftar transaksi pembayaran milik praktikan
  const {
    mapTagihan,
    mapPembayaranPerTagihan,
    loading,
    error,
    dariCache,
    cobaLagi,
  } = useTagihanPraktikan(uid);

  const [sedangMemproses, setSedangMemproses] = useState(false);
  const [errorBayar, setErrorBayar] = useState<string | null>(null);
  const [infoBayar, setInfoBayar] = useState<string | null>(null);
  const kunciBayarRef = useRef(false);
  const aktifRef = useRef(true);

  // Melacak lifecycle mount untuk mencegah setState saat layar sudah ditutup
  useEffect(() => {
    aktifRef.current = true;
    return () => {
      aktifRef.current = false;
    };
  }, []);

  const tagihan = id ? mapTagihan.get(id) : undefined;
  const riwayatTagihan = useMemo(
    () => (id ? mapPembayaranPerTagihan.get(id) ?? [] : []),
    [id, mapPembayaranPerTagihan],
  );

  // Mencari transaksi pending terakhir milik tagihan ini agar bisa dilanjutkan tanpa buat order baru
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

  const urlTertundaAman = urlPembayaranAman(transaksiPendingTerakhir?.redirectUrl);

  // Membuka halaman pembayaran Midtrans Snap di browser in-app dan menampilkan info sinkronisasi webhook
  const bukaHalamanMidtrans = async (url: string) => {
    await WebBrowser.openBrowserAsync(url);
    if (aktifRef.current) {
      setInfoBayar(
        "Status pembayaran diperbarui otomatis setelah konfirmasi dari Midtrans. Jika kamu menutup halaman sebelum selesai, status tetap menunggu.",
      );
    }
  };

  // Melanjutkan tautan pembayaran Midtrans yang masih berstatus pending
  const lanjutkanTransaksiTertunda = async () => {
    if (!urlTertundaAman || kunciBayarRef.current) return;
    kunciBayarRef.current = true;
    setSedangMemproses(true);
    setErrorBayar(null);
    setInfoBayar(null);
    try {
      await bukaHalamanMidtrans(urlTertundaAman);
    } catch (err) {
      if (aktifRef.current) setErrorBayar(pesanError(err));
    } finally {
      kunciBayarRef.current = false;
      if (aktifRef.current) setSedangMemproses(false);
    }
  };

  // Meminta backend membuat order transaksi Midtrans baru untuk fineId lalu membukanya di WebBrowser
  const mulaiPembayaranBaru = async () => {
    if (!tagihan?.id || tagihan.status === "success" || kunciBayarRef.current) return;
    kunciBayarRef.current = true;
    setSedangMemproses(true);
    setErrorBayar(null);
    setInfoBayar(null);
    try {
      const hasil = await buatTransaksiDenda(tagihan.id);
      const urlAman = urlPembayaranAman(hasil.redirectUrl);
      if (!urlAman) {
        throw new Error("Tautan pembayaran Midtrans dari server tidak valid.");
      }
      await bukaHalamanMidtrans(urlAman);
    } catch (err) {
      if (aktifRef.current) setErrorBayar(pesanError(err));
    } finally {
      kunciBayarRef.current = false;
      if (aktifRef.current) setSedangMemproses(false);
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
            description="Rincian tagihan ini hanya tersedia untuk akun praktikan."
          />
          {/* Mengarahkan kembali ke halaman masuk (/) bila peran tidak sesuai */}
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

  const infoStatus = tagihan ? infoStatusTagihan(tagihan.status) : null;

  return (
    <SafeAreaView style={styles.page} edges={["top"]}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.topBar}>
          {/* Tombol kembali menuju daftar tagihan denda (/praktikan/denda) */}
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

        {dariCache && !error ? (
          <Text style={styles.cacheNotice}>
            Menampilkan data tersimpan di perangkat. Status terbaru akan dimuat saat terhubung ke server.
          </Text>
        ) : null}

        {error ? (
          <View style={styles.feedback}>
            <ErrorBanner message={error} />
            {/* Aksi memuat ulang data tagihan & transaksi jika gagal */}
            <TouchableOpacity
              onPress={cobaLagi}
              style={styles.secondaryButton}
              accessibilityRole="button"
            >
              <Text style={styles.secondaryButtonText}>Coba lagi</Text>
            </TouchableOpacity>
          </View>
        ) : loading ? (
          <Loading label="Memuat rincian tagihan..." />
        ) : !tagihan || !infoStatus ? (
          <View style={styles.feedback}>
            <Empty
              title="Tagihan tidak ditemukan"
              description="Tagihan denda tidak tersedia atau bukan milik akunmu."
            />
            {/* Kembali ke daftar tagihan (/praktikan/denda) bila fineId tidak ditemukan */}
            <Link href="/praktikan/denda" replace asChild>
              <TouchableOpacity style={styles.secondaryButton} accessibilityRole="link">
                <Text style={styles.secondaryButtonText}>Kembali ke daftar tagihan</Text>
              </TouchableOpacity>
            </Link>
          </View>
        ) : (
          <>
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
                {tagihan.status === "success" ? (
                  <View style={styles.metaRow}>
                    <Text style={styles.metaLabel}>Waktu lunas</Text>
                    <Text style={styles.metaValue}>
                      {formatWaktuPembayaran(tagihan.dibayarPada ?? tagihan.diperbaruiPada)}
                    </Text>
                  </View>
                ) : null}
                {tagihan.orderIdTerakhir ? (
                  <View style={styles.metaRow}>
                    <Text style={styles.metaLabel}>Order terakhir</Text>
                    <Text style={styles.metaValue} numberOfLines={1}>
                      {formatOrderIdRingkas(tagihan.orderIdTerakhir)}
                    </Text>
                  </View>
                ) : null}
              </View>

              <View style={styles.noteBox}>
                <Text style={styles.noteText}>
                  Denda tidak mempengaruhi status kehadiran
                </Text>
              </View>
            </View>

            {errorBayar ? <ErrorBanner message={errorBayar} /> : null}

            {infoBayar ? (
              <View accessibilityLiveRegion="polite" style={styles.infoBox}>
                <Text style={styles.infoText}>{infoBayar}</Text>
              </View>
            ) : null}

            {tagihan.status === "success" ? (
              <View style={styles.successCard}>
                <Text style={styles.successTitle}>Tagihan sudah lunas</Text>
                {/* Navigasi menuju halaman riwayat seluruh pembayaran (/praktikan/pembayaran) */}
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
              /* Panel aksi pembayaran Midtrans: lanjutkan order pending atau buat transaksi baru */
              <View style={styles.actionCard}>
                {urlTertundaAman ? (
                  <>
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

            {riwayatTagihan.length > 0 ? (
              <View style={styles.historySection}>
                <Text accessibilityRole="header" style={styles.sectionTitle}>
                  Riwayat transaksi tagihan ini
                </Text>
                {riwayatTagihan.map((trx) => (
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
