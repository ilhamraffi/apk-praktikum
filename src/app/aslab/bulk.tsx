import { useState } from "react";
import { Alert, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import * as DocumentPicker from "expo-document-picker";
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import { addDoc, arrayUnion, collection, doc, getDocs, query, serverTimestamp, updateDoc, where } from "@react-native-firebase/firestore";
import { useAuth } from "../../context/AuthContext";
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

export default function BulkAslabScreen() {
  const { role, loading } = useAuth();
  const [jenis, setJenis] = useState<JenisBulkInsert>("lab");
  const [baris, setBaris] = useState<BarisBulkItem[]>([]);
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

  const ubahBaris = (id: string, data: DataBarisBulk) => {
    setBaris((prev) => prev.map((item) =>
      item.id === id
        ? { ...item, data, diterima: false, masalah: validasiBarisBulk(jenis, data) }
        : item,
    ));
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
    if ((jenis === "praktikan" || jenis === "asprak") && !targetLabId.trim()) {
      setPesan("Masukkan ID laboratorium tujuan.");
      return;
    }

    setMemproses(true);
    setPesan("");
    try {
      if (jenis === "lab") {
        for (const item of diterima) {
          const d = item.data as DataBarisLabBulk;
          await addDoc(collection(db, "labs"), {
            nama: d.nama.trim(),
            gedung: d.gedung.trim(),
            latitude: Number(d.latitude.replace(",", ".")),
            longitude: Number(d.longitude.replace(",", ".")),
            radiusMeter: Number(d.radiusMeter),
            gracePeriodMenit: Number(d.gracePeriodMenit),
            nominalDenda: Number(d.nominalDenda),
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

  return (
    <SafeAreaView style={styles.page} edges={["top"]}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.title}>Bulk Insert</Text>
        <View style={styles.segment}>
          {JENIS.map((item) => (
            <TouchableOpacity key={item.value} onPress={() => { setJenis(item.value); setBaris([]); setPesan(""); }} style={[styles.segmentButton, jenis === item.value && styles.segmentActive]}>
              <Text style={[styles.segmentText, jenis === item.value && styles.segmentTextActive]}>{item.label}</Text>
            </TouchableOpacity>
          ))}
        </View>
        {(jenis === "praktikan" || jenis === "asprak") ? (
          <View style={styles.field}>
            <Text style={styles.label}>ID lab tujuan</Text>
            <TextInput value={targetLabId} onChangeText={setTargetLabId} style={styles.input} placeholder="Contoh: lab-komputasi" />
          </View>
        ) : null}
        <View style={styles.actions}>
          <TouchableOpacity onPress={unduhTemplate} style={styles.secondary}><Text style={styles.secondaryText}>Unduh template</Text></TouchableOpacity>
          <TouchableOpacity onPress={pilihFile} style={styles.primary}><Text style={styles.primaryText}>Pilih CSV</Text></TouchableOpacity>
        </View>
        {pesan ? <Text style={styles.message}>{pesan}</Text> : null}
        {baris.map((item) => (
          <View key={item.id} style={[styles.row, item.masalah.length > 0 && styles.rowError]}>
            <View style={styles.rowHeader}>
              <Text style={styles.rowTitle}>Baris {item.nomorBaris}</Text>
              <TouchableOpacity disabled={item.masalah.length > 0} onPress={() => toggleTerima(item)}>
                <Text style={item.diterima ? styles.accepted : styles.accept}>{item.diterima ? "DITERIMA" : "Terima"}</Text>
              </TouchableOpacity>
            </View>
            {Object.entries(item.data).map(([key, value]) => (
              <View key={key} style={styles.field}>
                <Text style={styles.label}>{key}</Text>
                <TextInput
                  value={String(value)}
                  onChangeText={(next) => ubahBaris(item.id, { ...item.data, [key]: next })}
                  style={styles.input}
                />
              </View>
            ))}
            {item.masalah.length > 0 ? <Text style={styles.error}>{item.masalah.join(" ")}</Text> : null}
          </View>
        ))}
        {baris.length > 0 ? (
          <TouchableOpacity disabled={memproses} onPress={simpan} style={styles.save}>
            <Text style={styles.primaryText}>{memproses ? "Menyimpan..." : "Simpan yang diterima"}</Text>
          </TouchableOpacity>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: warna.latar },
  content: { width: "100%", maxWidth: 640, alignSelf: "center", padding: 20, paddingBottom: 120, gap: 12 },
  title: { color: warna.teks, fontSize: 28, fontWeight: "800" },
  segment: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  segmentButton: { minHeight: 42, paddingHorizontal: 12, borderRadius: radius.pil, borderWidth: 1, borderColor: warna.garis, justifyContent: "center" },
  segmentActive: { backgroundColor: warna.utama, borderColor: warna.utama },
  segmentText: { color: warna.utama, fontSize: 12, fontWeight: "700" },
  segmentTextActive: { color: warna.utamaTeks },
  actions: { flexDirection: "row", gap: 8 },
  primary: { flex: 1, minHeight: 48, borderRadius: radius.pil, backgroundColor: warna.utama, alignItems: "center", justifyContent: "center" },
  secondary: { flex: 1, minHeight: 48, borderRadius: radius.pil, borderWidth: 1, borderColor: warna.garis, backgroundColor: warna.kartuKaca, alignItems: "center", justifyContent: "center" },
  primaryText: { color: warna.utamaTeks, fontWeight: "800" },
  secondaryText: { color: warna.utama, fontWeight: "800" },
  field: { gap: 4 },
  label: { color: warna.teksRedup, fontSize: 12, textTransform: "capitalize" },
  input: { minHeight: 44, borderWidth: 1, borderColor: warna.garis, borderRadius: radius.kecil, backgroundColor: warna.kartu, paddingHorizontal: 12, color: warna.teks },
  message: { color: warna.teksRedup },
  row: { borderWidth: 1, borderColor: warna.garis, borderRadius: radius.kartu, backgroundColor: warna.kartuKaca, padding: 14, gap: 8 },
  rowError: { borderColor: warna.errorGaris },
  rowHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  rowTitle: { color: warna.teks, fontWeight: "800" },
  accept: { color: warna.utama, fontWeight: "800" },
  accepted: { color: warna.suksesTeks, fontWeight: "800" },
  error: { color: warna.error, fontSize: 12 },
  save: { minHeight: 52, borderRadius: radius.pil, backgroundColor: warna.utama, alignItems: "center", justifyContent: "center" },
});
