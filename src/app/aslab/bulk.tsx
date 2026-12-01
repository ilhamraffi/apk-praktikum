import { useState } from "react";
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import * as DocumentPicker from "expo-document-picker";
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import { addDoc, arrayUnion, collection, doc, getDocs, query, serverTimestamp, updateDoc, where } from "@react-native-firebase/firestore";
import { useAuth } from "../../context/AuthContext";
import { useDaftarLab } from "../../hooks/useLab";
import { db } from "../../lib/firebase";
import {
  buatTemplateCsv,
  parseCsvBulk,
  validasiBarisBulk,
  type BarisBulkItem,
  type DataBarisBulk,
  type DataBarisLabBulk,
  type DataBarisPenggunaBulk,
} from "../../lib/templateBulk";
import type { JenisBulkInsert } from "../../types";
import { radius, warna } from "../../theme";

const JENIS: { value: JenisBulkInsert; label: string }[] = [
  { value: "lab", label: "Lab per mata kuliah" },
  { value: "praktikan", label: "Praktikan ke lab" },
  { value: "asprak", label: "Asprak ke lab" },
];

const LABEL_KOLOM: Record<string, string> = {
  nama: "Nama",
  gedung: "Gedung / lokasi",
  latitude: "Latitude",
  longitude: "Longitude",
  radiusMeter: "Radius (meter)",
  gracePeriodMenit: "Grace period (menit)",
  nominalDenda: "Nominal denda (Rp)",
  nim: "NIM",
  email: "Email",
};

function labelKolomBulk(key: string): string {
  if (LABEL_KOLOM[key]) return LABEL_KOLOM[key];
  const spasi = key.replace(/([a-z])([A-Z])/g, "$1 $2");
  return spasi.charAt(0).toUpperCase() + spasi.slice(1);
}

function keyboardUntukKolom(key: string) {
  if (key === "email") return "email-address" as const;
  if (key === "nim" || key === "radiusMeter" || key === "gracePeriodMenit" || key === "nominalDenda") {
    return "number-pad" as const;
  }
  if (key === "latitude" || key === "longitude") {
    return "numbers-and-punctuation" as const;
  }
  return "default" as const;
}

export default function BulkAslabScreen() {
  const insets = useSafeAreaInsets();
  const { role, loading } = useAuth();
  const { lab: daftarLab, loading: loadingLab } = useDaftarLab();
  const [jenis, setJenis] = useState<JenisBulkInsert>("lab");
  const [baris, setBaris] = useState<BarisBulkItem[]>([]);
  const [mataKuliah, setMataKuliah] = useState("");
  const [targetLabId, setTargetLabId] = useState("");
  const [pesan, setPesan] = useState("");
  const [memproses, setMemproses] = useState(false);

  if (loading) return null;
  if (role !== "ASLAB") return <SafeAreaView style={styles.page}><Text style={styles.title}>Akses ditolak</Text></SafeAreaView>;

  const unduhTemplate = async () => {
    try {
      const template = buatTemplateCsv(jenis);
      const uri = `${FileSystem.cacheDirectory}${template.namaFile}`;
      await FileSystem.writeAsStringAsync(uri, template.konten, { encoding: FileSystem.EncodingType.UTF8 });
      await Sharing.shareAsync(uri, { mimeType: "text/csv", dialogTitle: template.namaFile });
    } catch (error) {
      setPesan(error instanceof Error ? error.message : "Template gagal dibuat.");
    }
  };

  const pilihFile = async () => {
    setPesan("");
    const hasil = await DocumentPicker.getDocumentAsync({
      type: "text/csv",
      copyToCacheDirectory: true,
      multiple: false,
    });
    if (hasil.canceled) return;
    try {
      const asset = hasil.assets[0];
      const teks = await FileSystem.readAsStringAsync(asset.uri, { encoding: FileSystem.EncodingType.UTF8 });
      setBaris(parseCsvBulk(jenis, teks));
      if (!teks.trim()) setPesan("File CSV kosong.");
    } catch (error) {
      setPesan(error instanceof Error ? error.message : "File CSV tidak dapat dibaca.");
    }
  };

  const tambahBarisManual = () => {
    setPesan("");
    const dataBaru: DataBarisBulk =
      jenis === "lab"
        ? {
            nama: "",
            gedung: "",
            latitude: "",
            longitude: "",
            radiusMeter: "100",
            gracePeriodMenit: "15",
            nominalDenda: "5000",
          }
        : {
            nim: "",
            nama: "",
            email: "",
          };
    const masalah = validasiBarisBulk(jenis, dataBaru);
    setBaris((prev) => [
      ...prev,
      {
        id: `manual-${jenis}-${Date.now()}-${prev.length + 1}`,
        nomorBaris: prev.length + 1,
        data: dataBaru,
        diterima: masalah.length === 0,
        masalah,
      },
    ]);
  };

  const hapusBaris = (id: string) => {
    setBaris((prev) => prev.filter((item) => item.id !== id));
  };

  const ubahBaris = (id: string, data: DataBarisBulk) => {
    const masalah = validasiBarisBulk(jenis, data);
    setBaris((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;
        const baruJadiValid = item.masalah.length > 0 && masalah.length === 0;
        return {
          ...item,
          data,
          diterima:
            masalah.length === 0
              ? baruJadiValid
                ? true
                : item.diterima
              : false,
          masalah,
        };
      }),
    );
  };

  const toggleTerima = (item: BarisBulkItem) => {
    setBaris((prev) => prev.map((row) => row.id === item.id
      ? { ...row, diterima: !row.diterima && row.masalah.length === 0 }
      : row));
  };

  const simpan = async () => {
    const diterima = baris.filter((item) => item.diterima);
    if (diterima.length === 0) {
      setPesan("Belum ada baris yang diterima.");
      return;
    }
    if (jenis === "lab" && !mataKuliah.trim()) {
      setPesan("Masukkan nama mata kuliah terlebih dahulu.");
      return;
    }
    if ((jenis === "praktikan" || jenis === "asprak") && !targetLabId.trim()) {
      setPesan("Pilih laboratorium tujuan terlebih dahulu.");
      return;
    }

    setMemproses(true);
    setPesan("");
    try {
      if (jenis === "lab") {
        const matkulBersih = mataKuliah.trim();
        for (const item of diterima) {
          const d = item.data as DataBarisLabBulk;
          await addDoc(collection(db, "labs"), {
            nama: d.nama.trim(),
            gedung: d.gedung.trim(),
            mataKuliah: matkulBersih,
            latitude: Number(d.latitude.replace(",", ".")),
            longitude: Number(d.longitude.replace(",", ".")),
            radiusMeter: Number(d.radiusMeter),
            gracePeriodMenit: Number(d.gracePeriodMenit || "15"),
            nominalDenda: Number(d.nominalDenda || "5000"),
            aslabUids: [],
            asprakUids: [],
            praktikanUids: [],
            dibuatPada: serverTimestamp(),
            diubahPada: serverTimestamp(),
          });
        }
      } else {
        for (const item of diterima) {
          const u = item.data as DataBarisPenggunaBulk;
          const penggunaSnap = await getDocs(
            query(collection(db, "users"), where("nim", "==", u.nim.trim())),
          );
          const pengguna = penggunaSnap.docs.find((docUser) => {
            const data = docUser.data();
            return jenis === "praktikan"
              ? data.role === "PRAKTIKAN"
              : data.role === "ASISTEN";
          });
          if (!pengguna) {
            throw new Error(`${u.nama} (${u.nim}) belum terdaftar dengan peran ${jenis === "praktikan" ? "Praktikan" : "Asprak"}.`);
          }
          const field = jenis === "praktikan" ? "praktikanUids" : "asprakUids";
          await updateDoc(doc(db, "labs", targetLabId.trim()), {
            [field]: arrayUnion(pengguna.id),
          });
        }
      }
      setPesan(`${diterima.length} baris berhasil disimpan.`);
      setBaris([]);
      Alert.alert("Berhasil", `${diterima.length} baris bulk berhasil disimpan.`);
    } catch (error) {
      setPesan(error instanceof Error ? error.message : "Gagal menyimpan bulk.");
    } finally {
      setMemproses(false);
    }
  };

  const jumlahDiterima = baris.filter((item) => item.diterima).length;

  return (
    <SafeAreaView style={styles.page} edges={["top"]}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
      >
        <ScrollView
          contentContainerStyle={[
            styles.content,
            { paddingBottom: Math.max(insets.bottom, 16) + 116 },
          ]}
          keyboardShouldPersistTaps="handled"
          removeClippedSubviews={false}
        >
          <Text style={styles.title}>Bulk Insert</Text>
          <View style={styles.segment}>
            {JENIS.map((item) => (
              <TouchableOpacity key={item.value} onPress={() => { setJenis(item.value); setBaris([]); setPesan(""); }} style={[styles.segmentButton, jenis === item.value && styles.segmentActive]}>
                <Text style={[styles.segmentText, jenis === item.value && styles.segmentTextActive]}>{item.label}</Text>
              </TouchableOpacity>
            ))}
          </View>
          {jenis === "lab" ? (
            <View style={styles.field}>
              <Text style={styles.label}>Mata kuliah</Text>
              <TextInput
                value={mataKuliah}
                onChangeText={(teks) => {
                  setMataKuliah(teks);
                  if (pesan) setPesan("");
                }}
                style={styles.input}
                placeholder="Contoh: Pemrograman Mobile"
                placeholderTextColor={warna.placeholder}
                maxLength={120}
              />
            </View>
          ) : (
            <View style={styles.field}>
              <Text style={styles.label}>Laboratorium tujuan</Text>
              {loadingLab ? (
                <Text style={styles.helperText}>Memuat daftar laboratorium...</Text>
              ) : daftarLab.length === 0 ? (
                <Text style={styles.helperText}>
                  Belum ada laboratorium. Tambahkan lab terlebih dahulu.
                </Text>
              ) : (
                <View style={styles.labChipWrap}>
                  {daftarLab.map((itemLab) => {
                    const idLab = itemLab.id ?? "";
                    const terpilih = targetLabId === idLab;
                    return (
                      <TouchableOpacity
                        key={idLab}
                        accessibilityRole="button"
                        accessibilityState={{ selected: terpilih }}
                        activeOpacity={0.8}
                        onPress={() => {
                          setTargetLabId(idLab);
                          setPesan("");
                        }}
                        style={[
                          styles.labChip,
                          terpilih && styles.labChipActive,
                        ]}
                      >
                        <Text
                          style={[
                            styles.labChipText,
                            terpilih && styles.labChipTextActive,
                          ]}
                        >
                          {itemLab.nama}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}
            </View>
          )}
          <View style={styles.actions}>
            <TouchableOpacity onPress={unduhTemplate} style={styles.secondary}><Text style={styles.secondaryText}>Unduh template</Text></TouchableOpacity>
            <TouchableOpacity onPress={pilihFile} style={styles.primary}><Text style={styles.primaryText}>Pilih CSV</Text></TouchableOpacity>
          </View>
          <TouchableOpacity
            accessibilityRole="button"
            activeOpacity={0.8}
            onPress={tambahBarisManual}
            style={styles.manualBtn}
          >
            <Text style={styles.manualBtnText}>+ Tambah baris manual (Single Insert)</Text>
          </TouchableOpacity>
          {pesan ? <Text style={styles.message}>{pesan}</Text> : null}
          {baris.map((item) => {
            const adaMasalah = item.masalah.length > 0;
            const diterima = item.diterima && !adaMasalah;
            return (
              <View
                key={item.id}
                style={[
                  styles.row,
                  adaMasalah && styles.rowError,
                  !adaMasalah && !diterima && styles.rowSkipped,
                ]}
              >
                <View style={styles.rowHeader}>
                  <Text style={styles.rowTitle}>Baris {item.nomorBaris}</Text>
                  <View style={styles.rowHeaderActions}>
                    <TouchableOpacity
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: diterima, disabled: adaMasalah }}
                      accessibilityLabel={`Baris ${item.nomorBaris} ${diterima ? "diterima" : "tidak diterima"}`}
                      activeOpacity={0.75}
                      disabled={adaMasalah}
                      onPress={() => toggleTerima(item)}
                      style={[
                        styles.checkButton,
                        diterima && styles.checkButtonActive,
                        adaMasalah && styles.checkButtonDisabled,
                      ]}
                    >
                      <View
                        style={[
                          styles.checkboxBox,
                          diterima && styles.checkboxBoxActive,
                          adaMasalah && styles.checkboxBoxDisabled,
                        ]}
                      >
                        {diterima ? <Text style={styles.checkboxMark}>✓</Text> : null}
                      </View>
                      <Text
                        style={[
                          styles.checkLabel,
                          diterima && styles.checkLabelActive,
                          adaMasalah && styles.checkLabelDisabled,
                        ]}
                      >
                        {adaMasalah
                          ? "Perlu diperbaiki"
                          : diterima
                            ? "Diterima"
                            : "Tidak diterima"}
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      accessibilityRole="button"
                      accessibilityLabel={`Hapus baris ${item.nomorBaris}`}
                      activeOpacity={0.75}
                      onPress={() => hapusBaris(item.id)}
                      style={styles.removeRowBtn}
                    >
                      <Text style={styles.removeRowText}>×</Text>
                    </TouchableOpacity>
                  </View>
                </View>
                {Object.entries(item.data).map(([key, value]) => (
                  <View key={key} style={styles.field}>
                    <Text style={styles.label}>{labelKolomBulk(key)}</Text>
                    <TextInput
                      value={String(value)}
                      onChangeText={(next) => ubahBaris(item.id, { ...item.data, [key]: next })}
                      keyboardType={keyboardUntukKolom(key)}
                      autoCapitalize={key === "email" ? "none" : "sentences"}
                      autoCorrect={false}
                      style={styles.input}
                    />
                  </View>
                ))}
                {adaMasalah ? <Text style={styles.error}>{item.masalah.join(" ")}</Text> : null}
              </View>
            );
          })}
          {baris.length > 0 ? (
            <TouchableOpacity
              disabled={memproses || jumlahDiterima === 0}
              onPress={simpan}
              style={[
                styles.save,
                (memproses || jumlahDiterima === 0) && styles.saveDisabled,
              ]}
            >
              <Text style={styles.primaryText}>
                {memproses
                  ? "Menyimpan..."
                  : `Simpan yang diterima (${jumlahDiterima}/${baris.length})`}
              </Text>
            </TouchableOpacity>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: warna.latar },
  flex: { flex: 1 },
  content: { width: "100%", maxWidth: 640, alignSelf: "center", padding: 20, paddingBottom: 120, gap: 12 },
  title: { color: warna.teks, fontSize: 28, fontWeight: "800" },
  segment: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  segmentButton: { minHeight: 42, paddingHorizontal: 12, borderRadius: radius.pil, borderWidth: 1, borderColor: warna.garis, justifyContent: "center" },
  segmentActive: { backgroundColor: warna.utama, borderColor: warna.utama },
  segmentText: { color: warna.utama, fontSize: 12, fontWeight: "700" },
  segmentTextActive: { color: warna.utamaTeks },
  helperText: { color: warna.teksRedup, fontSize: 13 },
  labChipWrap: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 2 },
  labChip: {
    minHeight: 40,
    paddingHorizontal: 14,
    borderRadius: radius.pil,
    borderWidth: 1,
    borderColor: warna.garis,
    backgroundColor: warna.kartu,
    alignItems: "center",
    justifyContent: "center",
  },
  labChipActive: {
    backgroundColor: warna.utama,
    borderColor: warna.utama,
  },
  labChipText: { color: warna.utama, fontSize: 13, fontWeight: "700" },
  labChipTextActive: { color: warna.utamaTeks },
  actions: { flexDirection: "row", gap: 8 },
  primary: { flex: 1, minHeight: 48, borderRadius: radius.pil, backgroundColor: warna.utama, alignItems: "center", justifyContent: "center" },
  secondary: { flex: 1, minHeight: 48, borderRadius: radius.pil, borderWidth: 1, borderColor: warna.garis, backgroundColor: warna.kartuKaca, alignItems: "center", justifyContent: "center" },
  primaryText: { color: warna.utamaTeks, fontWeight: "800" },
  secondaryText: { color: warna.utama, fontWeight: "800" },
  manualBtn: {
    minHeight: 44,
    borderRadius: radius.pil,
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: warna.garisKuat,
    backgroundColor: warna.kartu,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 16,
  },
  manualBtnText: { color: warna.utama, fontSize: 13, fontWeight: "700" },
  field: { gap: 4 },
  label: { color: warna.teksRedup, fontSize: 12, fontWeight: "600" },
  input: { minHeight: 44, borderWidth: 1, borderColor: warna.garis, borderRadius: radius.kecil, backgroundColor: warna.kartu, paddingHorizontal: 12, color: warna.teks },
  message: { color: warna.teksRedup },
  row: { borderWidth: 1, borderColor: warna.garis, borderRadius: radius.kartu, backgroundColor: warna.kartuKaca, padding: 14, gap: 8 },
  rowError: { borderColor: warna.errorGaris },
  rowSkipped: { backgroundColor: warna.permukaanLembut, borderColor: warna.garis },
  rowHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 10 },
  rowHeaderActions: { flexDirection: "row", alignItems: "center", gap: 6 },
  removeRowBtn: {
    width: 34,
    height: 34,
    borderRadius: radius.pil,
    borderWidth: 1,
    borderColor: warna.garis,
    backgroundColor: warna.kartu,
    alignItems: "center",
    justifyContent: "center",
  },
  removeRowText: { color: warna.teksRedup, fontSize: 18, lineHeight: 20, fontWeight: "700" },
  rowTitle: { color: warna.teks, fontSize: 16, fontWeight: "800" },
  checkButton: {
    minHeight: 38,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radius.pil,
    borderWidth: 1.5,
    borderColor: warna.garisKuat,
    backgroundColor: warna.kartu,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  checkButtonActive: {
    borderColor: warna.suksesTeks,
    backgroundColor: warna.suksesLatar,
  },
  checkButtonDisabled: {
    borderColor: warna.errorGaris,
    backgroundColor: warna.errorLatar,
  },
  checkboxBox: {
    width: 20,
    height: 20,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: warna.utama,
    backgroundColor: warna.kartu,
    alignItems: "center",
    justifyContent: "center",
  },
  checkboxBoxActive: {
    borderColor: warna.suksesTeks,
    backgroundColor: warna.suksesTeks,
  },
  checkboxBoxDisabled: {
    borderColor: warna.error,
    backgroundColor: warna.kartu,
  },
  checkboxMark: {
    color: warna.utamaTeks,
    fontSize: 12,
    fontWeight: "800",
    lineHeight: 14,
  },
  checkLabel: { color: warna.teksIsi, fontSize: 13, fontWeight: "700" },
  checkLabelActive: { color: warna.suksesTeks },
  checkLabelDisabled: { color: warna.errorTeks },
  error: { color: warna.error, fontSize: 12 },
  save: { minHeight: 52, borderRadius: radius.pil, backgroundColor: warna.utama, alignItems: "center", justifyContent: "center" },
  saveDisabled: { opacity: 0.55 },
});
