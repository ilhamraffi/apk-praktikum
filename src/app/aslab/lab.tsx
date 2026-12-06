/*
 * Layar pengelolaan Laboratorium, Kelas, dan Sesi di ruang Aslab (`/aslab/lab`, mendukung param `?tab=lab|kelas|sesi`).
 * Membaca/menulis koleksi Firestore `labs` melalui `useDaftarLab`, `buatLab`, `perbaruiLab`, dan `hapusLab`,
 * serta mendelegasikan tab Kelas ke `KelolaKelasAslab` dan tab Sesi ke `KelolaSesiAslab`.
 * Pengguna non-ASLAB otomatis diarahkan kembali ke `/pilih-peran`.
 */
import { Redirect, useLocalSearchParams } from "expo-router";
import { useMemo, useState } from "react";
import {
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { FormLab } from "../../components/asisten/FormLab";
import { KonfirmasiHapus } from "../../components/asisten/KonfirmasiHapus";
import { KelolaKelasAslab } from "../../components/aslab/KelolaKelasAslab";
import { KelolaSesiAslab } from "../../components/aslab/KelolaSesiAslab";
import { Empty, ErrorBanner, Loading } from "../../components/shared/StatusLayar";
import { useAuth } from "../../context/AuthContext";
import { buatLab, hapusLab, perbaruiLab, useDaftarLab } from "../../hooks/useLab";
import { formatRupiah, GRACE_PERIOD_DEFAULT_MENIT, NOMINAL_DENDA_DEFAULT } from "../../lib/denda";
import { pesanError } from "../../lib/errors";
import { radius, warna } from "../../theme";
import type { Lab } from "../../types";

type TabAslab = "lab" | "kelas" | "sesi";

type RingkasanJumlah = {
  tampil: number;
  total: number;
};

const INFO_TAB: Record<
  TabAslab,
  { judul: string; placeholder: string; satuan: string }
> = {
  lab: {
    judul: "Laboratorium",
    placeholder: "Cari laboratorium, gedung, atau matkul...",
    satuan: "lab",
  },
  kelas: {
    judul: "Kelas praktikum",
    placeholder: "Cari kelas, kode, atau asprak...",
    satuan: "kelas",
  },
  sesi: {
    judul: "Sesi praktikum",
    placeholder: "Cari praktikum, kelas, modul, atau lab...",
    satuan: "pertemuan",
  },
};

// Memformat angka koordinat latitude/longitude menjadi 5 angka di belakang koma.
function formatKoordinat(nilai: number | null | undefined): string {
  if (nilai == null || !Number.isFinite(nilai)) return "-";
  return nilai.toFixed(5);
}

// Memformat nilai radius presensi ke satuan meter untuk tampilan kartu lab.
function formatRadius(nilai: number | null | undefined): string {
  if (nilai == null || !Number.isFinite(nilai)) return "-";
  const bulat = Math.round(nilai * 10) / 10;
  return `${Number.isInteger(bulat) ? String(bulat) : bulat.toFixed(1).replace(".", ",")} m`;
}

// Komponen utama tab Lab Aslab yang memuat pencarian global dan perpindahan segmen Lab, Kelas, serta Sesi.
export default function LabAslabScreen() {
  const insets = useSafeAreaInsets();
  const { tab } = useLocalSearchParams<{ tab?: string | string[] }>();
  const tabParam = typeof tab === "string" ? tab : undefined;
  const { role, loading: loadingAuth } = useAuth();
  const { lab, loading, error } = useDaftarLab();

  const [pilihanTab, setPilihanTab] = useState<{
    untukParam: string | undefined;
    tab: TabAslab;
  } | null>(null);
  const tabAktif: TabAslab =
    pilihanTab && pilihanTab.untukParam === tabParam
      ? pilihanTab.tab
      : tabParam === "kelas"
        ? "kelas"
        : tabParam === "sesi"
          ? "sesi"
          : "lab";

  // Kata kunci pencarian tersinkron dengan tab aktif (otomatis kosong saat pindah tab)
  const [cariState, setCariState] = useState<{ tab: TabAslab; teks: string }>({
    tab: "lab",
    teks: "",
  });
  const kataKunci = cariState.tab === tabAktif ? cariState.teks : "";
  const setKataKunci = (teks: string) => setCariState({ tab: tabAktif, teks });

  const [jumlahKelas, setJumlahKelas] = useState<RingkasanJumlah | null>(null);
  const [jumlahSesi, setJumlahSesi] = useState<RingkasanJumlah | null>(null);

  // Berpindah antar segmen tab (lab/kelas/sesi) sekaligus mereset kata kunci pencarian.
  const ubahTab = (tabBaru: TabAslab) => {
    setPilihanTab({ untukParam: tabParam, tab: tabBaru });
    setCariState({ tab: tabBaru, teks: "" });
  };

  const [formTerbuka, setFormTerbuka] = useState(false);
  const [editLab, setEditLab] = useState<Lab | null>(null);
  const [labDihapus, setLabDihapus] = useState<Lab | null>(null);
  const [memprosesHapus, setMemprosesHapus] = useState(false);
  const [errorHapus, setErrorHapus] = useState<string | null>(null);

  const kueriBersih = kataKunci.trim().toLowerCase();

  const labTampil = useMemo(() => {
    if (!kueriBersih) return lab;
    return lab.filter((item) => {
      const teks = `${item.nama} ${item.gedung ?? ""} ${item.mataKuliah ?? ""}`.toLowerCase();
      return teks.includes(kueriBersih);
    });
  }, [kueriBersih, lab]);

  if (loadingAuth) return null;
  // Proteksi peran: arahkan kembali ke /pilih-peran jika pengguna bukan ASLAB.
  if (role !== "ASLAB") return <Redirect href="/pilih-peran" />;

  // Menghapus dokumen laboratorium terpilih dari Firestore `labs` setelah dikonfirmasi pengguna.
  const konfirmasiHapus = async () => {
    if (!labDihapus?.id) return;
    setMemprosesHapus(true);
    setErrorHapus(null);
    try {
      await hapusLab(labDihapus.id);
      setLabDihapus(null);
    } catch (err) {
      setLabDihapus(null);
      setErrorHapus(pesanError(err));
    } finally {
      setMemprosesHapus(false);
    }
  };

  const infoAktif = INFO_TAB[tabAktif];
  const ringkasanAktif: RingkasanJumlah | null =
    tabAktif === "lab"
      ? { tampil: labTampil.length, total: lab.length }
      : tabAktif === "kelas"
        ? jumlahKelas
        : jumlahSesi;

  const teksBadge = ringkasanAktif
    ? kueriBersih
      ? `${ringkasanAktif.tampil}/${ringkasanAktif.total} ${infoAktif.satuan}`
      : `${ringkasanAktif.total} ${infoAktif.satuan}`
    : null;

  return (
    <SafeAreaView style={styles.page} edges={["top"]}>
      <View style={styles.topChrome}>
        <View style={styles.topInner}>
          <View style={styles.headingRow}>
            <Text accessibilityRole="header" style={styles.title}>
              {infoAktif.judul}
            </Text>
            {teksBadge ? (
              <View style={styles.countBadge}>
                <Text style={styles.countText}>{teksBadge}</Text>
              </View>
            ) : null}
          </View>

          <View style={styles.searchInputWrap}>
            <View accessible={false} style={styles.searchIcon}>
              <View style={styles.searchGlass} />
              <View style={styles.searchHandle} />
            </View>
            <TextInput
              value={kataKunci}
              onChangeText={setKataKunci}
              placeholder={infoAktif.placeholder}
              placeholderTextColor={warna.placeholder}
              returnKeyType="search"
              autoCapitalize="none"
              autoCorrect={false}
              style={styles.searchInput}
            />
            {kataKunci.length > 0 ? (
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="Hapus pencarian"
                onPress={() => setKataKunci("")}
                style={styles.searchClearBtn}
              >
                <Text style={styles.searchClearText}>×</Text>
              </TouchableOpacity>
            ) : null}
          </View>

          <View accessibilityRole="tablist" style={styles.segmentWrap}>
            <Pressable
              accessibilityRole="tab"
              accessibilityState={{ selected: tabAktif === "lab" }}
              onPress={() => ubahTab("lab")}
              style={[styles.segmentBtn, tabAktif === "lab" && styles.segmentBtnActive]}
            >
              <Text
                numberOfLines={1}
                style={[
                  styles.segmentText,
                  tabAktif === "lab" && styles.segmentTextActive,
                ]}
              >
                Lab
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="tab"
              accessibilityState={{ selected: tabAktif === "kelas" }}
              onPress={() => ubahTab("kelas")}
              style={[styles.segmentBtn, tabAktif === "kelas" && styles.segmentBtnActive]}
            >
              <Text
                numberOfLines={1}
                style={[
                  styles.segmentText,
                  tabAktif === "kelas" && styles.segmentTextActive,
                ]}
              >
                Kelas
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="tab"
              accessibilityState={{ selected: tabAktif === "sesi" }}
              onPress={() => ubahTab("sesi")}
              style={[styles.segmentBtn, tabAktif === "sesi" && styles.segmentBtnActive]}
            >
              <Text
                numberOfLines={1}
                style={[
                  styles.segmentText,
                  tabAktif === "sesi" && styles.segmentTextActive,
                ]}
              >
                Sesi
              </Text>
            </Pressable>
          </View>
        </View>
      </View>

      {tabAktif === "kelas" ? (
        <KelolaKelasAslab
          kataKunci={kataKunci}
          onResetCari={() => setKataKunci("")}
          onJumlahBerubah={setJumlahKelas}
        />
      ) : tabAktif === "sesi" ? (
        <KelolaSesiAslab
          kataKunci={kataKunci}
          onResetCari={() => setKataKunci("")}
          onJumlahBerubah={setJumlahSesi}
        />
      ) : (
        <>
          <FlatList
            data={labTampil}
            keyExtractor={(item) => item.id ?? ""}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={[
              styles.content,
              { paddingBottom: Math.max(insets.bottom, 16) + 116 },
            ]}
            ItemSeparatorComponent={() => <View style={styles.separator} />}
            ListHeaderComponent={
              <View style={styles.listHeader}>
                {/* Membuka modal FormLab dalam mode tambah laboratorium baru */}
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
            renderItem={({ item }) => (
              <View style={styles.card}>
                <View style={styles.cardInfo}>
                  <Text style={styles.cardTitle}>{item.nama}</Text>
                  {item.gedung ? (
                    <Text style={styles.cardSub}>{item.gedung}</Text>
                  ) : null}
                  {item.mataKuliah ? (
                    <Text style={styles.cardMeta}>Mata kuliah: {item.mataKuliah}</Text>
                  ) : null}
                  <Text style={styles.cardMeta}>
                    Koordinat: {formatKoordinat(item.latitude)}, {formatKoordinat(item.longitude)}
                  </Text>
                  <Text style={styles.cardMeta}>
                    Radius: {formatRadius(item.radiusMeter)} · Toleransi:{" "}
                    {item.gracePeriodMenit ?? GRACE_PERIOD_DEFAULT_MENIT} mnt · Denda:{" "}
                    {formatRupiah(item.nominalDenda ?? NOMINAL_DENDA_DEFAULT)}
                  </Text>
                </View>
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
                    onPress={() => setLabDihapus(item)}
                  >
                    <Text style={styles.deleteText}>Hapus</Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}
            ListEmptyComponent={
              loading ? (
                <Loading label="Memuat daftar laboratorium..." />
              ) : kueriBersih ? (
                <View style={styles.emptyBox}>
                  <Text style={styles.emptyTitle}>Laboratorium tidak ditemukan</Text>
                  <Text style={styles.emptyDesc}>
                    Tidak ada laboratorium yang cocok dengan “{kataKunci.trim()}”.
                  </Text>
                  <TouchableOpacity
                    accessibilityRole="button"
                    onPress={() => setKataKunci("")}
                    style={styles.emptyActionBtn}
                  >
                    <Text style={styles.emptyActionText}>Reset pencarian</Text>
                  </TouchableOpacity>
                </View>
              ) : (
                <Empty
                  title="Belum ada laboratorium"
                  description="Tambahkan laboratorium beserta koordinat, radius presensi, toleransi, dan nominal denda."
                />
              )
            }
          />

          {/* Modal form tambah/ubah laboratorium yang menyimpan ke Firestore via buatLab atau perbaruiLab */}
          {formTerbuka ? (
            <FormLab
              awal={editLab}
              onBatal={() => setFormTerbuka(false)}
              onSimpan={(input) =>
                editLab?.id ? perbaruiLab(editLab.id, input) : buatLab(input)
              }
            />
          ) : null}

          {/* Dialog konfirmasi sebelum memanggil konfirmasiHapus untuk menghapus lab secara permanen */}
          <KonfirmasiHapus
            visible={Boolean(labDihapus)}
            judul="Hapus laboratorium?"
            pesan={
              labDihapus
                ? `Laboratorium "${labDihapus.nama}" akan dihapus permanen.`
                : ""
            }
            memproses={memprosesHapus}
            onBatal={() => setLabDihapus(null)}
            onKonfirmasi={konfirmasiHapus}
          />
        </>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: warna.latar },
  topChrome: {
    backgroundColor: warna.latar,
    borderBottomWidth: 1,
    borderBottomColor: warna.garis,
  },
  topInner: {
    width: "100%",
    maxWidth: 640,
    alignSelf: "center",
    paddingHorizontal: 20,
    paddingTop: 14,
    paddingBottom: 14,
    gap: 12,
  },
  headingRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: 10,
  },
  title: { color: warna.teks, fontSize: 26, lineHeight: 32, fontWeight: "800" },
  countBadge: {
    backgroundColor: warna.permukaan,
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: radius.pil,
  },
  countText: { color: warna.utama, fontSize: 12, fontWeight: "700" },
  searchInputWrap: {
    minHeight: 46,
    borderRadius: radius.kecil,
    backgroundColor: warna.permukaanLembut,
    borderWidth: 1,
    borderColor: warna.garis,
    paddingLeft: 14,
    paddingRight: 8,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  searchIcon: {
    width: 16,
    height: 16,
    position: "relative",
  },
  searchGlass: {
    width: 12,
    height: 12,
    borderRadius: 6,
    borderWidth: 1.8,
    borderColor: warna.teksRedup,
  },
  searchHandle: {
    position: "absolute",
    right: 1,
    bottom: 1,
    width: 6,
    height: 1.8,
    borderRadius: 1,
    backgroundColor: warna.teksRedup,
    transform: [{ rotate: "45deg" }],
  },
  searchInput: {
    flex: 1,
    color: warna.teks,
    fontSize: 14,
    paddingVertical: 10,
  },
  searchClearBtn: {
    width: 28,
    height: 28,
    borderRadius: radius.pil,
    alignItems: "center",
    justifyContent: "center",
  },
  searchClearText: {
    color: warna.teksRedup,
    fontSize: 18,
    lineHeight: 20,
    fontWeight: "700",
  },
  segmentWrap: {
    flexDirection: "row",
    backgroundColor: warna.permukaanLembut,
    borderRadius: radius.pil,
    padding: 4,
    borderWidth: 1,
    borderColor: warna.garis,
  },
  segmentBtn: {
    flex: 1,
    minHeight: 40,
    borderRadius: radius.pil,
    alignItems: "center",
    justifyContent: "center",
  },
  segmentBtnActive: { backgroundColor: warna.utama },
  segmentText: { color: warna.teksIsi, fontSize: 13, fontWeight: "700" },
  segmentTextActive: { color: warna.utamaTeks },
  content: {
    flexGrow: 1,
    width: "100%",
    maxWidth: 640,
    alignSelf: "center",
    paddingHorizontal: 20,
    paddingTop: 16,
  },
  listHeader: { marginBottom: 16, gap: 12 },
  primaryBtn: {
    minHeight: 46,
    paddingHorizontal: 18,
    borderRadius: radius.pil,
    backgroundColor: warna.utama,
    alignItems: "center",
    justifyContent: "center",
    alignSelf: "flex-start",
  },
  primaryText: { color: warna.utamaTeks, fontSize: 14, fontWeight: "700" },
  separator: { height: 14 },
  card: {
    backgroundColor: warna.kartuKaca,
    borderWidth: 1,
    borderColor: warna.garis,
    borderRadius: radius.kartu,
    padding: 20,
    gap: 14,
  },
  cardInfo: { gap: 4 },
  cardTitle: { color: warna.teks, fontSize: 18, lineHeight: 26, fontWeight: "800" },
  cardSub: { color: warna.teksRedup, fontSize: 14, lineHeight: 20 },
  cardMeta: { color: warna.teksIsi, fontSize: 13, lineHeight: 20 },
  cardActions: { flexDirection: "row", gap: 10 },
  editBtn: {
    flex: 1,
    minHeight: 42,
    borderRadius: radius.pil,
    borderWidth: 1,
    borderColor: warna.garis,
    backgroundColor: warna.kartu,
    alignItems: "center",
    justifyContent: "center",
  },
  editText: { color: warna.teksIsi, fontSize: 13, fontWeight: "700" },
  deleteBtn: {
    flex: 1,
    minHeight: 42,
    borderRadius: radius.pil,
    borderWidth: 1,
    borderColor: warna.errorGaris,
    backgroundColor: warna.errorLatar,
    alignItems: "center",
    justifyContent: "center",
  },
  deleteText: { color: warna.error, fontSize: 13, fontWeight: "700" },
  emptyBox: {
    backgroundColor: warna.kartuKaca,
    borderWidth: 1,
    borderColor: warna.garis,
    borderRadius: radius.kartu,
    padding: 24,
    alignItems: "center",
    gap: 8,
  },
  emptyTitle: {
    color: warna.teks,
    fontSize: 16,
    fontWeight: "800",
    textAlign: "center",
  },
  emptyDesc: {
    color: warna.teksRedup,
    fontSize: 13,
    lineHeight: 20,
    textAlign: "center",
  },
  emptyActionBtn: {
    marginTop: 6,
    minHeight: 40,
    paddingHorizontal: 18,
    borderRadius: radius.pil,
    backgroundColor: warna.utama,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyActionText: {
    color: warna.utamaTeks,
    fontSize: 13,
    fontWeight: "700",
  },
});
