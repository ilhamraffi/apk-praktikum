import { useMemo, useState } from "react";
import { Alert, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { arrayRemove, arrayUnion, doc, updateDoc } from "@react-native-firebase/firestore";
import { useAuth } from "../../context/AuthContext";
import { db } from "../../lib/firebase";
import { useDaftarLab } from "../../hooks/useLab";
import { radius, warna } from "../../theme";

export default function PerpindahanLabScreen() {
  const { role, loading } = useAuth();
  const { lab, loading: loadingLab } = useDaftarLab();
  const [uid, setUid] = useState("");
  const [dari, setDari] = useState("");
  const [tujuan, setTujuan] = useState("");
  const [jenis, setJenis] = useState<"praktikanUids" | "asprakUids" | "aslabUids">("praktikanUids");
  const [pesan, setPesan] = useState("");

  const valid = useMemo(() => uid.trim() && dari.trim() && tujuan.trim() && dari !== tujuan, [uid, dari, tujuan]);

  if (loading) return null;
  if (role !== "ASLAB") {
    return <SafeAreaView style={styles.page}><View style={styles.empty}><Text style={styles.title}>Akses ditolak</Text></View></SafeAreaView>;
  }

  const pindah = async () => {
    if (!valid) {
      setPesan("Isi UID dan pilih dua lab yang berbeda.");
      return;
    }
    setPesan("");
    try {
      await updateDoc(doc(db, "labs", dari), { [jenis]: arrayRemove(uid.trim()) });
      await updateDoc(doc(db, "labs", tujuan), { [jenis]: arrayUnion(uid.trim()) });
      setPesan("Pengguna berhasil dipindahkan.");
      Alert.alert("Berhasil", "Pengguna dipindahkan tanpa mengubah jadwal.");
    } catch (error) {
      setPesan(error instanceof Error ? error.message : "Perpindahan gagal.");
    }
  };

  return (
    <SafeAreaView style={styles.page} edges={["top"]}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.title}>Perpindahan laboratorium</Text>
        <Text style={styles.subtitle}>Memindahkan distribusi tanpa mengubah jadwal atau sesi.</Text>
        <View style={styles.segment}>
          {([
            ["praktikanUids", "Praktikan"],
            ["asprakUids", "Asprak"],
            ["aslabUids", "Aslab"],
          ] as const).map(([value, label]) => (
            <TouchableOpacity key={value} onPress={() => setJenis(value)} style={[styles.segmentButton, jenis === value && styles.segmentActive]}>
              <Text style={[styles.segmentText, jenis === value && styles.segmentTextActive]}>{label}</Text>
            </TouchableOpacity>
          ))}
        </View>
        <Text style={styles.label}>UID pengguna</Text>
        <TextInput value={uid} onChangeText={setUid} style={styles.input} autoCapitalize="none" placeholder="UID Firebase Auth" />
        <Text style={styles.label}>Lab asal</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.labRow}>
          {lab.map((item) => (
            <TouchableOpacity key={item.id} onPress={() => item.id && setDari(item.id)} style={[styles.labChip, dari === item.id && styles.labChipActive]}>
              <Text style={[styles.labText, dari === item.id && styles.labTextActive]}>{item.nama}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
        <Text style={styles.label}>Lab tujuan</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.labRow}>
          {lab.map((item) => (
            <TouchableOpacity key={item.id} onPress={() => item.id && setTujuan(item.id)} style={[styles.labChip, tujuan === item.id && styles.labChipActive]}>
              <Text style={[styles.labText, tujuan === item.id && styles.labTextActive]}>{item.nama}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
        {pesan ? <Text style={styles.message}>{pesan}</Text> : null}
        <TouchableOpacity onPress={pindah} disabled={!valid || loadingLab} style={styles.button}>
          <Text style={styles.buttonText}>Pindahkan pengguna</Text>
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: warna.latar },
  content: { width: "100%", maxWidth: 640, alignSelf: "center", padding: 20, paddingBottom: 120, gap: 12 },
  empty: { flex: 1, alignItems: "center", justifyContent: "center" },
  title: { color: warna.teks, fontSize: 28, fontWeight: "800" },
  subtitle: { color: warna.teksRedup, lineHeight: 20 },
  segment: { flexDirection: "row", gap: 8 },
  segmentButton: { flex: 1, minHeight: 44, borderWidth: 1, borderColor: warna.garis, borderRadius: radius.pil, alignItems: "center", justifyContent: "center" },
  segmentActive: { backgroundColor: warna.utama, borderColor: warna.utama },
  segmentText: { color: warna.utama, fontWeight: "700" },
  segmentTextActive: { color: warna.utamaTeks },
  label: { color: warna.teks, marginTop: 8, fontWeight: "700" },
  input: { minHeight: 48, borderWidth: 1, borderColor: warna.garis, borderRadius: radius.kecil, backgroundColor: warna.kartu, paddingHorizontal: 12, color: warna.teks },
  labRow: { gap: 8 },
  labChip: { minHeight: 44, paddingHorizontal: 14, borderRadius: radius.pil, borderWidth: 1, borderColor: warna.garis, backgroundColor: warna.kartuKaca, alignItems: "center", justifyContent: "center" },
  labChipActive: { backgroundColor: warna.utama, borderColor: warna.utama },
  labText: { color: warna.utama, fontWeight: "700" },
  labTextActive: { color: warna.utamaTeks },
  message: { color: warna.teksRedup },
  button: { minHeight: 52, borderRadius: radius.pil, backgroundColor: warna.utama, alignItems: "center", justifyContent: "center", marginTop: 8 },
  buttonText: { color: warna.utamaTeks, fontWeight: "800" },
});
