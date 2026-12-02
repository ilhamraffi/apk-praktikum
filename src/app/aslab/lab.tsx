// src/app/aslab/lab.tsx
// Ruang Aslab: Kelola Laboratorium & Kelola Kelas (beserta penugasan Asprak & Praktikan).
import { Redirect, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import {
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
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

function formatKoordinat(nilai: number | null | undefined): string {
  if (nilai == null || !Number.isFinite(nilai)) return "-";
  return nilai.toFixed(5);
}

function formatRadius(nilai: number | null | undefined): string {
  if (nilai == null || !Number.isFinite(nilai)) return "-";
  const bulat = Math.round(nilai * 10) / 10;
  return `${Number.isInteger(bulat) ? String(bulat) : bulat.toFixed(1).replace(".", ",")} m`;
}

export default function LabAslabScreen() {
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
  const ubahTab = (tabBaru: TabAslab) => {
    setPilihanTab({ untukParam: tabParam, tab: tabBaru });
  };
  const [formTerbuka, setFormTerbuka] = useState(false);
  const [editLab, setEditLab] = useState<Lab | null>(null);
  const [labDihapus, setLabDihapus] = useState<Lab | null>(null);
  const [memprosesHapus, setMemprosesHapus] = useState(false);
  const [errorHapus, setErrorHapus] = useState<string | null>(null);

  if (loadingAuth) return null;
  if (role !== "ASLAB") return <Redirect href="/pilih-peran" />;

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

  const segmen = (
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
          Lab ({lab.length})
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
  );

  return (
    <SafeAreaView style={styles.page} edges={["top"]}>
      {tabAktif === "kelas" ? (
        <KelolaKelasAslab headerTop={segmen} />
      ) : tabAktif === "sesi" ? (
        <KelolaSesiAslab headerTop={segmen} />
      ) : (
        <>
          <FlatList
            data={lab}
            keyExtractor={(item) => item.id ?? ""}
            contentContainerStyle={styles.content}
            ItemSeparatorComponent={() => <View style={styles.separator} />}
            ListHeaderComponent={
              <View style={styles.header}>
                {segmen}
                <View style={styles.headingRow}>
                  <Text accessibilityRole="header" style={styles.title}>
                    Laboratorium
                  </Text>
                  <View style={styles.countBadge}>
                    <Text style={styles.countText}>{lab.length} lab</Text>
                  </View>
                </View>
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
              ) : (
                <Empty
                  title="Belum ada laboratorium"
                  description="Tambahkan laboratorium beserta koordinat, radius presensi, toleransi, dan nominal denda."
                />
              )
            }
          />

          {formTerbuka ? (
            <FormLab
              awal={editLab}
              onBatal={() => setFormTerbuka(false)}
              onSimpan={(input) =>
                editLab?.id ? perbaruiLab(editLab.id, input) : buatLab(input)
              }
            />
          ) : null}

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
  content: {
    flexGrow: 1,
    width: "100%",
    maxWidth: 640,
    alignSelf: "center",
    padding: 20,
    paddingBottom: 112,
  },
  header: { marginBottom: 20, gap: 12 },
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
    minHeight: 42,
    borderRadius: radius.pil,
    alignItems: "center",
    justifyContent: "center",
  },
  segmentBtnActive: { backgroundColor: warna.utama },
  segmentText: { color: warna.teksIsi, fontSize: 13, fontWeight: "700" },
  segmentTextActive: { color: warna.utamaTeks },
  headingRow: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 10 },
  title: { color: warna.teks, fontSize: 28, lineHeight: 36, fontWeight: "800" },
  countBadge: {
    backgroundColor: warna.permukaan,
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: radius.pil,
  },
  countText: { color: warna.utama, fontSize: 12, fontWeight: "700" },
  primaryBtn: {
    minHeight: 46,
    paddingHorizontal: 18,
    borderRadius: radius.pil,
    backgroundColor: warna.utama,
    alignItems: "center",
    justifyContent: "center",
    alignSelf: "flex-start",
    marginTop: 4,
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
});
