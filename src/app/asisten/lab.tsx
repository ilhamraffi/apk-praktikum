/**
 * Layar manajemen Laboratorium (`/asisten/lab`, khusus peran ASLAB): menampilkan daftar lab
 * serta mendukung tambah, ubah, dan hapus koordinat GPS & radius presensi.
 * Membaca/menulis koleksi Firestore `labs` via `useDaftarLab`, `buatLab`, `perbaruiLab`, `hapusLab`,
 * dan menavigasi kembali ke `/aslab` atau ke `/` bila akses ditolak.
 */
import { Link } from "expo-router";
import { useState } from "react";
import {
  FlatList,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { FormLab } from "../../components/asisten/FormLab";
import { KonfirmasiHapus } from "../../components/asisten/KonfirmasiHapus";
import {
  Empty,
  ErrorBanner,
  Loading,
} from "../../components/shared/StatusLayar";
import { useAuth } from "../../context/AuthContext";
import {
  buatLab,
  hapusLab,
  perbaruiLab,
  useDaftarLab,
} from "../../hooks/useLab";
import { pesanError } from "../../lib/errors";
import type { Lab } from "../../types";
import { warna } from "../../theme";

// Memformat nilai latitude/longitude hingga 5 angka di belakang koma
function formatKoordinat(nilai: number | null | undefined): string {
  if (nilai == null || !Number.isFinite(nilai)) return "-";
  return nilai.toFixed(5);
}

// Memformat angka radius presensi dalam satuan meter dengan koma lokal
function formatRadius(nilai: number | null | undefined): string {
  if (nilai == null || !Number.isFinite(nilai)) return "-";
  const bulat = Math.round(nilai * 10) / 10;
  return `${Number.isInteger(bulat) ? String(bulat) : bulat.toFixed(1).replace(".", ",")} m`;
}

// Komponen utama layar kelola laboratorium (akses dibatasi untuk peran ASLAB)
export default function KelolaLabScreen() {
  const insets = useSafeAreaInsets();
  // Cek peran akun: mulai Sprint 4, halaman kelola lab ini hanya boleh dibuka oleh Aslab
  const { loading: loadingAuth, role } = useAuth();
  const boleh = role === "ASLAB";
  // Ambil daftar lab langsung dari Firestore secara real-time
  const { lab, loading, error } = useDaftarLab();

  // State untuk mengatur buka/tutup form tambah-ubah lab dan konfirmasi hapus
  const [formTerbuka, setFormTerbuka] = useState(false);
  const [editLab, setEditLab] = useState<Lab | null>(null);
  const [labDihapus, setLabDihapus] = useState<Lab | null>(null);
  const [memprosesHapus, setMemprosesHapus] = useState(false);
  const [errorHapus, setErrorHapus] = useState<string | null>(null);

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
            Halaman ini hanya untuk Aslab.
          </Text>
          {/* Mengarahkan pengguna non-ASLAB kembali ke halaman masuk (/) */}
          <Link href="/" asChild>
            <TouchableOpacity style={styles.deniedBtn}>
              <Text style={styles.deniedBtnText}>Ke halaman masuk</Text>
            </TouchableOpacity>
          </Link>
        </View>
      </SafeAreaView>
    );
  }

  // Menghapus dokumen laboratorium terpilih dari Firestore lewat hapusLab
  const konfirmasiHapus = async () => {
    if (!labDihapus?.id) return;
    setMemprosesHapus(true);
    setErrorHapus(null);
    try {
      await hapusLab(labDihapus.id);
      setLabDihapus(null);
    } catch (e) {
      // Kalau lab masih dipakai sesi praktikum, pesan penolakan dari hapusLab tampil di banner atas
      setErrorHapus(pesanError(e));
      setLabDihapus(null);
    } finally {
      setMemprosesHapus(false);
    }
  };

  return (
    <SafeAreaView style={styles.page} edges={["top"]}>
      {/* Tampilkan semua kartu laboratorium secara real-time */}
      <FlatList
        data={lab}
        keyExtractor={(item) => item.id ?? ""}
        contentContainerStyle={[
          styles.content,
          { paddingBottom: Math.max(insets.bottom, 16) + 116 },
        ]}
        ItemSeparatorComponent={() => <View style={styles.separator} />}
        renderItem={({ item }) => (
          <View style={styles.card}>
            <View style={styles.cardHeader}>
              <View style={styles.cardInfo}>
                <Text style={styles.cardTitle}>{item.nama}</Text>
                <Text style={styles.cardSub}>
                  {item.gedung?.trim()
                    ? `${item.gedung.trim()} · `
                    : ""}
                  Radius {formatRadius(item.radiusMeter)}
                </Text>
                <Text style={styles.cardSub}>
                  {formatKoordinat(item.latitude)}, {formatKoordinat(item.longitude)}
                </Text>
              </View>
            </View>
            {/* Aksi ubah (buka FormLab dengan data awal) dan hapus lab */}
            <View style={styles.cardActions}>
              <TouchableOpacity
                style={styles.editBtn}
                onPress={() => {
                  setEditLab(item);
                  setFormTerbuka(true);
                }}
              >
                <Text style={styles.editText}>Ubah</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.deleteBtn}
                onPress={() => {
                  setErrorHapus(null);
                  setLabDihapus(item);
                }}
              >
                <Text style={styles.deleteText}>Hapus</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}
        ListHeaderComponent={
          <View style={styles.header}>
            {/* Tombol kembali menuju beranda Aslab (/aslab) */}
            <View style={styles.brandRow}>
              <Link href="/aslab" replace asChild>
                <TouchableOpacity accessibilityRole="link" style={styles.backLink}>
                  <Text style={styles.backArrow}>‹</Text>
                  <Text style={styles.backText}>Kembali</Text>
                </TouchableOpacity>
              </Link>
            </View>
            <View style={styles.headingRow}>
              <Text accessibilityRole="header" style={styles.title}>
                Laboratorium
              </Text>
              <View style={styles.countBadge}>
                <Text style={styles.countText}>{lab.length} lab</Text>
              </View>
            </View>
            <Text style={styles.subtitle}>
              Atur nama, lokasi, dan radius presensi tiap laboratorium.
            </Text>
            {/* Membuka modal FormLab untuk menambah laboratorium baru */}
            <TouchableOpacity
              style={styles.primaryBtn}
              onPress={() => {
                setEditLab(null);
                setFormTerbuka(true);
              }}
            >
              <Text style={styles.primaryText}>Tambah laboratorium</Text>
            </TouchableOpacity>
            {error ? <ErrorBanner message={error} /> : null}
            {errorHapus ? <ErrorBanner message={errorHapus} /> : null}
          </View>
        }
        ListEmptyComponent={
          loading ? (
            <Loading />
          ) : (
            <Empty
              title="Belum ada laboratorium"
              description="Tambahkan laboratorium beserta koordinat dan radius presensinya."
            />
          )
        }
      />

      {/* `key` dibuat unik per target agar isi form selalu fresh saat pindah dari mode tambah ke ubah */}
      {/* Modal formulir tambah/ubah laboratorium yang memanggil buatLab atau perbaruiLab */}
      {formTerbuka ? (
        <FormLab
          key={editLab?.id ?? "baru"}
          awal={editLab}
          onBatal={() => setFormTerbuka(false)}
          onSimpan={(input) =>
            editLab?.id ? perbaruiLab(editLab.id, input) : buatLab(input)
          }
        />
      ) : null}

      {/* Dialog konfirmasi sebelum menghapus laboratorium */}
      <KonfirmasiHapus
        visible={Boolean(labDihapus)}
        judul="Hapus laboratorium?"
        pesan={`Laboratorium ${labDihapus?.nama ?? ""} akan dihapus. Tindakan ini tidak dapat dibatalkan.`}
        memproses={memprosesHapus}
        onBatal={() => setLabDihapus(null)}
        onKonfirmasi={konfirmasiHapus}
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
    paddingBottom: 32,
  },
  separator: { height: 16 },
  header: { marginBottom: 24 },
  brandRow: { flexDirection: "row", alignItems: "center", marginBottom: 16 },
  backLink: { minHeight: 48, flexDirection: "row", alignItems: "center", gap: 8, marginLeft: -8 },
  backArrow: { color: warna.utama, fontSize: 28, lineHeight: 32 },
  backText: { color: warna.utama, fontSize: 14, lineHeight: 22, fontWeight: "600" },
  headingRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 12, marginBottom: 10 },
  title: { color: warna.teks, fontSize: 28, lineHeight: 36, fontWeight: "800" },
  countBadge: { backgroundColor: warna.permukaan, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999 },
  countText: { color: warna.utama, fontSize: 12, lineHeight: 18, fontWeight: "700" },
  subtitle: { color: warna.teksRedup, fontSize: 15, lineHeight: 24 },
  primaryBtn: { minHeight: 48, paddingHorizontal: 20, borderRadius: 999, backgroundColor: warna.utama, alignItems: "center", justifyContent: "center", marginTop: 16, alignSelf: "flex-start" },
  primaryText: { color: warna.utamaTeks, fontSize: 14, fontWeight: "700" },
  card: {
    backgroundColor: warna.kartuKaca,
    borderWidth: 1,
    borderColor: warna.garis,
    borderRadius: 24,
    padding: 20,
    gap: 16,
  },
  cardHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  cardInfo: { flex: 1, gap: 4 },
  cardTitle: { color: warna.teks, fontSize: 18, lineHeight: 26, fontWeight: "800" },
  cardSub: { color: warna.teksRedup, fontSize: 13, lineHeight: 20 },
  cardActions: { flexDirection: "row", gap: 12 },
  editBtn: { flex: 1, minHeight: 44, borderRadius: 999, borderWidth: 1, borderColor: warna.garis, backgroundColor: warna.kartu, alignItems: "center", justifyContent: "center" },
  editText: { color: warna.teksIsi, fontSize: 14, fontWeight: "700" },
  deleteBtn: { flex: 1, minHeight: 44, borderRadius: 999, borderWidth: 1, borderColor: warna.errorGaris, backgroundColor: warna.errorLatar, alignItems: "center", justifyContent: "center" },
  deleteText: { color: warna.error, fontSize: 14, fontWeight: "700" },
  denied: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24, gap: 10 },
  deniedTitle: { color: warna.teks, fontSize: 22, fontWeight: "700" },
  deniedText: { color: warna.teksRedup, fontSize: 15, lineHeight: 24, textAlign: "center" },
  deniedBtn: { marginTop: 12, paddingHorizontal: 20, paddingVertical: 12, borderRadius: 12, backgroundColor: warna.utama },
  deniedBtnText: { color: warna.utamaTeks, fontWeight: "700" },
});
