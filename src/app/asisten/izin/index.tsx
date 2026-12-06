/**
 * Layar daftar pengajuan izin Praktikan untuk Asisten (`/asisten/izin`, SRS-07).
 * Melindungi akses lewat `AksesIzinAsisten`, membaca pengajuan dari Firestore (`izin` / `leave_requests`)
 * via `useDaftarIzinAsisten` berdasarkan filter status (`pending`, `approved`, `rejected`),
 * dan menavigasi setiap item ke layar detail keputusan `/asisten/izin/[izinId]`.
 */
import { Link } from "expo-router";
import { useState } from "react";
import { FlatList, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { AksesIzinAsisten } from "../../../components/asisten/izin/AksesIzinAsisten";
import { AlasanPengajuanIzin, IdentitasPengajuanIzin, StatusPengajuanIzin } from "../../../components/asisten/izin/InformasiPengajuanIzin";
import { Empty, ErrorBanner, Loading } from "../../../components/shared/StatusLayar";
import { useDaftarIzinAsisten } from "../../../hooks/useIzinAsisten";
import type { StatusIzin } from "../../../types";
import { formatWaktuIzin, LABEL_STATUS_IZIN } from "../../../utils/izinAsisten";
import { warna } from "../../../theme";

// Daftar tab filter status pengajuan izin
const FILTER: StatusIzin[] = ["pending", "approved", "rejected"];

// Komponen root rute yang membungkus daftar izin dengan guard autentikasi asisten
export default function DaftarIzinAsistenScreen() {
  return <AksesIzinAsisten>{(uid) => <DaftarIzin key={uid} asistenUid={uid} />}</AksesIzinAsisten>;
}

// Daftar pengajuan izin dengan filter status dan pemantauan real-time per asisten
function DaftarIzin({ asistenUid }: { asistenUid: string }) {
  const [status, setStatus] = useState<StatusIzin>("pending");
  // Langganan real-time pengajuan izin sesuai status filter aktif
  const hasil = useDaftarIzinAsisten(asistenUid, status);
  return (
    <SafeAreaView style={styles.page} edges={["top"]}>
      <FlatList
        data={hasil.loading || hasil.error ? [] : hasil.izin}
        keyExtractor={(item) => item.id!}
        contentContainerStyle={styles.content}
        ItemSeparatorComponent={() => <View style={styles.separator} />}
        ListHeaderComponent={
          <View style={styles.header}>
            <Text accessibilityRole="header" style={styles.title}>Pemeriksaan izin</Text>
            <Text style={styles.subtitle}>Periksa alasan dan lihat analisa bedasarkan AI</Text>
            {/* Pil filter status pengajuan (menunggu, disetujui, ditolak) */}
            <View style={styles.filters}>
              {FILTER.map((nilai) => (
                <TouchableOpacity key={nilai} accessibilityRole="button" accessibilityState={{ selected: status === nilai }} onPress={() => setStatus(nilai)} style={[styles.filter, status === nilai && styles.activeFilter]}>
                  <Text style={[styles.filterText, status === nilai && styles.activeFilterText]}>{LABEL_STATUS_IZIN[nilai]}</Text>
                </TouchableOpacity>
              ))}
            </View>
            {hasil.dariCache && !hasil.error ? <Text style={styles.notice}>Menampilkan data tersimpan di perangkat. Tunggu koneksi server untuk memberikan keputusan.</Text> : null}
            {hasil.tertunda && !hasil.error ? <Text  style={styles.notice}>Ada perubahan yang sedang disinkronkan.</Text> : null}
          </View>
        }
        renderItem={({ item }) => (
          <View style={styles.card}>
            <StatusPengajuanIzin status={item.status} />
            <IdentitasPengajuanIzin asistenUid={asistenUid} pengajuan={item} />
            <Text style={styles.subtitle}>Diajukan: {formatWaktuIzin(item.dibuatPada)}</Text>
            <AlasanPengajuanIzin pengajuan={item} ringkas />
            {/* Navigasi menuju detail & panel keputusan izin (/asisten/izin/[izinId]) */}
            <Link href={{ pathname: "/asisten/izin/[izinId]", params: { izinId: item.id! } }} asChild>
              <TouchableOpacity accessibilityRole="link" style={styles.detailButton}><Text style={styles.link}>Lihat detail pengajuan</Text></TouchableOpacity>
            </Link>
          </View>
        )}
        ListEmptyComponent={hasil.error ? (
          <View style={styles.feedback}>
            <ErrorBanner message={hasil.error} />
            {/* Aksi memuat ulang daftar izin jika terjadi kegagalan koneksi */}
            <TouchableOpacity accessibilityRole="button" onPress={hasil.cobaLagi} style={styles.linkButton}><Text style={styles.link}>Coba lagi</Text></TouchableOpacity>
          </View>
        ) : hasil.loading ? <Loading label="Memuat pengajuan izin..." /> : (
          <Empty title={`Belum ada izin ${LABEL_STATUS_IZIN[status].toLowerCase()}`} description="Perubahan pengajuan akan muncul otomatis di daftar ini." />
        )}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: warna.latar },
  content: { flexGrow: 1, width: "100%", maxWidth: 640, alignSelf: "center", padding: 20, paddingBottom: 112 },
  header: { gap: 12, marginBottom: 24 },
  title: { color: warna.teks, fontSize: 28, lineHeight: 36, fontWeight: "800" },
  subtitle: { color: warna.teksRedup, fontSize: 14, lineHeight: 23 },
  filters: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  filter: { minHeight: 44, paddingHorizontal: 18, justifyContent: "center", borderRadius: 999, borderWidth: 1, borderColor: warna.garis, backgroundColor: warna.permukaanLembut },
  activeFilter: { backgroundColor: warna.utama, borderColor: warna.utama },
  filterText: { color: warna.teksIsi, fontSize: 14, fontWeight: "700" },
  activeFilterText: { color: warna.utamaTeks },
  card: { backgroundColor: warna.kartuKaca, borderWidth: 1, borderColor: warna.garis, borderRadius: 24, padding: 20, gap: 16 },
  separator: { height: 16 },
  linkButton: { alignSelf: "flex-start", minHeight: 48, justifyContent: "center" },
  detailButton: { minHeight: 48, justifyContent: "center", alignItems: "center", padding: 12, borderRadius: 999, backgroundColor: warna.permukaanLembut },
  link: { color: warna.utama, fontSize: 14, lineHeight: 22, fontWeight: "700" },
  notice: { color: warna.peringatanTeks, fontSize: 13, lineHeight: 21 },
  feedback: { gap: 12 },
});