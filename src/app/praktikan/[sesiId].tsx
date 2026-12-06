/**
 * Layar Detail Sesi Praktikan (`/praktikan/[sesiId]`, SRS-02 & SRS-09): menampilkan detail
 * jadwal sesi yang diikuti, status kehadiran real-time, serta tautan ke halaman presensi lokasi
 * (`/praktikan/presensi/[sessionId]`), pengajuan izin (`/praktikan/izin?sesiId=...`), dan riwayat
 * (`/praktikan/riwayat`). Membaca Firestore `classes`, `sessions`, dan `attendance` via
 * `useJadwalPraktikan` & `usePresensiPraktikan`, serta kembali ke `/praktikan` atau `/`.
 */
import { Link, Redirect, useLocalSearchParams } from "expo-router";
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { InformasiSesi } from "../../components/asisten/InformasiSesi";
import { StatusSesi } from "../../components/asisten/StatusSesi";
import { RingkasanPresensi } from "../../components/praktikan/RingkasanPresensi";
import { ErrorBanner, Loading } from "../../components/shared/StatusLayar";
import { useAuth } from "../../context/AuthContext";
import { useJadwalPraktikan } from "../../hooks/useJadwalPraktikan";
import { usePresensiPraktikan } from "../../hooks/usePresensiPraktikan";
import { radius, warna } from "../../theme";
import type { Sesi } from "../../types";
import { sesiSudahSelesai } from "../../utils/waktuSesi";

// Komponen utama layar detail satu sesi praktikum milik praktikan
export default function DetailSesiPraktikanScreen() {
  // Membaca parameter dinamis sesiId dari URL rute
  const { sesiId } = useLocalSearchParams<{ sesiId?: string | string[] }>();
  const id = typeof sesiId === "string" ? sesiId.trim() : undefined;
  const { user, role, loading: loadingAuth } = useAuth();
  const uid = !loadingAuth && role === "PRAKTIKAN" && id && id !== "index"
    ? user?.uid
    : undefined;
  // Memuat seluruh sesi dari kelas praktikan agar tidak membaca dokumen sesi di luar kelasnya
  const { sesi: daftarSesi, mapKelas, loading, error, dariCache, cobaLagi } = useJadwalPraktikan(uid);
  // /praktikan/index adalah beranda praktikan.
  // Pertahankan kompatibilitas tanpa mengubah file milik anggota lain.
  if (id === "index") return <Redirect href="/praktikan" />;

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
          <View style={styles.card}>
            <Text accessibilityRole="header" style={styles.title}>{!user ? "Belum masuk" : "Akses tidak tersedia"}</Text>
            <Text style={styles.subtitle}>
              {!user
                ? "Silakan masuk terlebih dahulu."
                : role !== "PRAKTIKAN"
                  ? "Halaman ini hanya tersedia untuk akun praktikan."
                  : "Identitas akun belum lengkap. Silakan masuk ulang."}
            </Text>
          </View>
          {/* Mengarahkan kembali ke halaman masuk (/) bila peran tidak sesuai */}
          <Link href="/" replace asChild>
            <TouchableOpacity style={styles.backButton} accessibilityRole="link">
              <Text style={styles.backText}>{user ? "Kembali" : "Ke halaman masuk"}</Text>
            </TouchableOpacity>
          </Link>
        </View>
      </SafeAreaView>
    );
  }

  // Tidak membaca dokumen sesi asing meskipun id dibuka lewat deep link.
  const sesi = daftarSesi.find((item) => item.id === id);
  const kelas = sesi ? mapKelas.get(sesi.classId) : undefined;
  const kelasLabel = kelas ? `${kelas.nama} (${kelas.kode})` : undefined;

  return (
    <SafeAreaView style={styles.page} edges={["top"]}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.topBar}>
          {/* Tombol kembali menuju beranda jadwal praktikan (/praktikan) */}
          <Link href="/praktikan" replace asChild>
            <TouchableOpacity style={styles.backCircle} accessibilityRole="link" accessibilityLabel="Kembali ke jadwal">
              <Text accessible={false} style={styles.backArrow}>‹</Text>
            </TouchableOpacity>
          </Link>
          <Text accessibilityRole="header" style={styles.topTitle}>Detail sesi</Text>
        </View>
        {error ? (
          <View style={styles.feedback}>
            <ErrorBanner message={error} />
            {/* Aksi memuat ulang jadwal sesi jika terjadi galat */}
            <TouchableOpacity onPress={cobaLagi} style={styles.secondaryButton} accessibilityRole="button">
              <Text style={styles.secondaryText}>Coba lagi</Text>
            </TouchableOpacity>
          </View>
        ) : loading ? (
          <Loading label="Memuat sesi dari kelasmu..." />
        ) : sesi && kelas ? (
          <>
            {dariCache ? (
              <Text style={styles.cacheNotice}>
                Menampilkan data tersimpan di perangkat. Data terbaru akan dimuat saat terhubung ke server.
              </Text>
            ) : null}
            <View style={styles.card}>
              <View style={styles.cardHeader}>
                <Text style={styles.eyebrow}>
                  {[sesi.modul, kelasLabel].filter(Boolean).join(" · ").toUpperCase()}
                </Text>
                <StatusSesi status={sesi.status} />
              </View>
              <Text accessibilityRole="header" style={styles.title}>{sesi.namaPraktikum}</Text>
              <Text style={styles.subtitle}>{sesi.modul}</Text>
              <View style={styles.infoWrap}>
                <InformasiSesi sesi={sesi} kelasLabel={kelasLabel} />
              </View>
            </View>
            <View style={styles.card}>
              <Text accessibilityRole="header" style={styles.sectionTitle}>Status & kehadiran</Text>
              <BagianStatusKehadiran key={`${uid}:${id}`} uid={user.uid} sesi={sesi} />
            </View>
            {/* Tautan pengajuan izin untuk sesi ini (/praktikan/izin?sesiId=...) dan riwayat (/praktikan/riwayat) */}
            <View style={styles.linkGroup}>
              {sesiSudahSelesai(sesi) ? (
                <Text style={styles.notice}>Sesi sudah selesai. Pengajuan izin tidak tersedia.</Text>
              ) : (
                <Link href={{ pathname: "/praktikan/izin", params: { sesiId: id } }} asChild>
                  <TouchableOpacity style={styles.secondaryButton} accessibilityRole="link">
                    <Text style={styles.secondaryText}>Ajukan izin untuk sesi ini</Text>
                  </TouchableOpacity>
                </Link>
              )}
              <Link href="/praktikan/riwayat" asChild>
                <TouchableOpacity style={styles.secondaryButton} accessibilityRole="link">
                  <Text style={styles.secondaryText}>Lihat riwayat kehadiran</Text>
                </TouchableOpacity>
              </Link>
            </View>
          </>
        ) : (
          <View style={styles.card}>
            <Text style={styles.eyebrow}>SESI PRAKTIKUM</Text>
            <Text accessibilityRole="header" style={styles.title}>Sesi tidak tersedia</Text>
            <Text style={styles.subtitle}>Sesi tidak ditemukan atau kamu tidak terdaftar sebagai peserta kelasnya.</Text>
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

// Subkomponen yang memeriksa catatan presensi praktikan pada sesi ini dan menampilkan tombol presensi
function BagianStatusKehadiran({ uid, sesi }: { uid: string; sesi: Sesi }) {
  // Langganan real-time catatan presensi pribadi untuk sesi ini
  const hasil = usePresensiPraktikan(uid, sesi.id ? [sesi.id] : []);
  const presensi = sesi.id ? hasil.catatan.get(sesi.id) : undefined;
  const sesiDibuka = sesi.status === "DIBUKA";
  const pesanStatus = sesiDibuka
    ? "Sesi sedang dibuka. Buka halaman presensi untuk memeriksa lokasi laboratorium dan mencatat kehadiran."
    : sesi.status === "DITUTUP"
      ? "Sesi sudah ditutup oleh asisten."
      : "Presensi tersedia setelah sesi dibuka oleh asisten.";

  return (
    <View style={styles.feedback}>
      {hasil.error ? (
        <>
          <ErrorBanner message={hasil.error} />
          {/* Aksi memuat ulang status presensi bila gagal */}
          <TouchableOpacity onPress={hasil.cobaLagi} style={styles.secondaryButton} accessibilityRole="button">
            <Text style={styles.secondaryText}>Coba lagi</Text>
          </TouchableOpacity>
        </>
      ) : hasil.loading ? (
        <Loading label="Memeriksa kehadiranmu..." />
      ) : presensi ? (
        <RingkasanPresensi presensi={presensi} tertunda={hasil.tertunda.has(sesi.id ?? "")} />
      ) : (
        <>
          <Text accessibilityLiveRegion="polite" style={styles.message}>
            {pesanStatus}
          </Text>
          {/* Navigasi menuju halaman presensi lokasi GPS (/praktikan/presensi/[sessionId]) */}
          {sesi.id ? (
            <Link
              href={{ pathname: "/praktikan/presensi/[sessionId]", params: { sessionId: sesi.id } }}
              asChild
            >
              <TouchableOpacity
                accessibilityRole="link"
                style={sesiDibuka ? styles.actionButton : styles.secondaryButton}
              >
                <Text style={sesiDibuka ? styles.actionText : styles.secondaryText}>
                  {sesiDibuka ? "Buka halaman presensi" : "Lihat halaman presensi"}
                </Text>
              </TouchableOpacity>
            </Link>
          ) : null}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: warna.latar },
  content: { flexGrow: 1, width: "100%", maxWidth: 640, alignSelf: "center", padding: 20, paddingBottom: 32 },
  topBar: { flexDirection: "row", alignItems: "center", gap: 14, marginBottom: 20 },
  backCircle: { width: 44, height: 44, borderRadius: radius.pil, backgroundColor: warna.kartuKaca, borderWidth: 1, borderColor: warna.garis, alignItems: "center", justifyContent: "center" },
  backButton: { alignSelf: "flex-start", minHeight: 48, flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 8, marginLeft: -8, marginBottom: 24, borderRadius: 12 },
  backArrow: { color: warna.utama, fontSize: 26, lineHeight: 28, marginTop: -2 },
  backText: { color: warna.utama, fontSize: 14, lineHeight: 22, fontWeight: "600" },
  topTitle: { flex: 1, color: warna.teks, fontSize: 22, lineHeight: 28, fontWeight: "800" },
  cardHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, marginBottom: 10 },
  eyebrow: { flex: 1, color: warna.teksRedup, fontSize: 12, lineHeight: 18, fontWeight: "700", letterSpacing: 0.6 },
  title: { color: warna.teks, fontSize: 24, lineHeight: 32, fontWeight: "800" },
  subtitle: { color: warna.teksIsi, fontSize: 14, lineHeight: 22, marginTop: 4 },
  infoWrap: { marginTop: 14 },
  card: { backgroundColor: warna.kartuKaca, borderWidth: 1, borderColor: warna.garis, borderRadius: radius.kartu, padding: 20, marginBottom: 16 },
  sectionTitle: { color: warna.teks, fontSize: 18, lineHeight: 26, fontWeight: "800", marginBottom: 14 },
  message: { color: warna.teksRedup, fontSize: 14, lineHeight: 22 },
  cacheNotice: { color: warna.peringatanTeks, fontSize: 13, lineHeight: 21, marginBottom: 16 },
  notice: { color: warna.teksRedup, fontSize: 13, lineHeight: 20, textAlign: "center" },
  feedback: { gap: 12 },
  actionButton: { minHeight: 52, padding: 14, borderRadius: radius.pil, backgroundColor: warna.utama, alignItems: "center", justifyContent: "center", marginTop: 4 },
  actionText: { color: warna.utamaTeks, fontSize: 15, fontWeight: "700" },
  linkGroup: { gap: 10, marginTop: 4 },
  secondaryButton: { minHeight: 50, paddingHorizontal: 16, borderRadius: radius.pil, borderWidth: 1, borderColor: warna.garis, backgroundColor: warna.kartuKaca, alignItems: "center", justifyContent: "center" },
  secondaryText: { color: warna.utama, fontSize: 14, fontWeight: "700" },
});
