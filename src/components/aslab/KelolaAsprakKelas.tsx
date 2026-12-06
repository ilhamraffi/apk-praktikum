// src/components/aslab/KelolaAsprakKelas.tsx
// Modal bottom-sheet bagi Aslab untuk menugaskan atau melepas Asprak (role ASISTEN)
// pada satu kelas praktikum. Dipanggil dari KelolaKelasAslab.tsx, dan meneruskan
// perubahan ke `onTambah` / `onHapus` (memperbarui `asprakUids` pada Firestore `classes`).
import { useState } from "react";
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { daftarAsprakKelas } from "../../hooks/useKelas";
import { pesanError } from "../../lib/errors";
import { warna } from "../../theme";
import type { Kelas, ProfilUser } from "../../types";

type KelolaAsprakKelasProps = {
  visible: boolean;
  kelas: Kelas;
  daftarAsprak: ProfilUser[];
  onBatal: () => void;
  onTambah: (uid: string) => Promise<void>;
  onHapus: (uid: string) => Promise<void>;
};

// Komponen modal pengelola daftar Asprak yang ditugaskan dan Asprak yang tersedia untuk kelas.
export function KelolaAsprakKelas({
  visible,
  kelas,
  daftarAsprak,
  onBatal,
  onTambah,
  onHapus,
}: KelolaAsprakKelasProps) {
  const [busyUid, setBusyUid] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const setUid = daftarAsprakKelas(kelas);
  const hanyaAsprak = daftarAsprak.filter((u) => u.role === "ASISTEN");
  const ditugaskan = hanyaAsprak.filter((u) => u.uid && setUid.includes(u.uid));
  const tersedia = hanyaAsprak.filter((u) => u.uid && !setUid.includes(u.uid));

  // Membungkus operasi tambah/lepas Asprak per UID dengan indikator loading & penanganan error.
  const aksi = async (uid: string, fn: () => Promise<void>) => {
    setBusyUid(uid);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(pesanError(err));
    } finally {
      setBusyUid(null);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onBatal}>
      <SafeAreaView style={styles.overlay}>
        <View style={styles.sheet}>
          <Text accessibilityRole="header" style={styles.title}>
            Asprak kelas {kelas.nama} ({kelas.kode})
          </Text>
          <Text style={styles.subtitle}>
            {ditugaskan.length} asprak ditugaskan pada kelas ini.
          </Text>

          {error ? <Text style={styles.errorText}>{error}</Text> : null}

          <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent}>
            <Text style={styles.section}>Asprak saat ini</Text>
            {ditugaskan.length === 0 ? (
              <Text style={styles.empty}>Belum ada asprak ditugaskan.</Text>
            ) : (
              ditugaskan.map((u) => (
                <View key={u.uid} style={styles.row}>
                  <View style={styles.rowInfo}>
                    <Text style={styles.rowName}>{u.nama}</Text>
                    <Text style={styles.rowNim}>{u.nim || u.email}</Text>
                  </View>
                  {/* Memanggil onHapus untuk melepas penugasan Asprak dari kelas */}
                  <TouchableOpacity
                    disabled={busyUid === u.uid}
                    onPress={() => void aksi(u.uid!, () => onHapus(u.uid!))}
                    style={styles.removeBtn}
                  >
                    <Text style={styles.removeText}>
                      {busyUid === u.uid ? "..." : "Lepas"}
                    </Text>
                  </TouchableOpacity>
                </View>
              ))
            )}

            <Text style={styles.section}>Tambah asprak</Text>
            {tersedia.length === 0 ? (
              <Text style={styles.empty}>
                Tidak ada akun asprak lain yang tersedia.
              </Text>
            ) : (
              tersedia.map((u) => (
                <View key={u.uid} style={styles.row}>
                  <View style={styles.rowInfo}>
                    <Text style={styles.rowName}>{u.nama}</Text>
                    <Text style={styles.rowNim}>{u.nim || u.email}</Text>
                  </View>
                  {/* Memanggil onTambah untuk menugaskan Asprak ke kelas ini */}
                  <TouchableOpacity
                    disabled={busyUid === u.uid}
                    onPress={() => void aksi(u.uid!, () => onTambah(u.uid!))}
                    style={styles.addBtn}
                  >
                    <Text style={styles.addText}>
                      {busyUid === u.uid ? "..." : "Tambah"}
                    </Text>
                  </TouchableOpacity>
                </View>
              ))
            )}
          </ScrollView>

          {/* Menutup modal penugasan Asprak kembali ke daftar kelas */}
          <Pressable
            accessibilityRole="button"
            onPress={onBatal}
            style={({ pressed }) => [styles.close, pressed && styles.pressed]}
          >
            <Text style={styles.closeText}>Tutup</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: "flex-end", backgroundColor: warna.overlay },
  sheet: {
    backgroundColor: warna.kartu,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 24,
    paddingBottom: 32,
    maxHeight: "85%",
  },
  title: { color: warna.teks, fontSize: 22, lineHeight: 30, fontWeight: "700" },
  subtitle: { color: warna.teksRedup, fontSize: 14, lineHeight: 22, marginTop: 6 },
  errorText: { color: warna.error, fontSize: 13, lineHeight: 20, marginTop: 10 },
  scroll: { marginTop: 16 },
  scrollContent: { paddingBottom: 8 },
  section: {
    color: warna.teksIsi,
    fontSize: 14,
    lineHeight: 22,
    fontWeight: "700",
    marginBottom: 10,
    marginTop: 6,
  },
  empty: { color: warna.teksRedup, fontSize: 14, lineHeight: 22, marginBottom: 12 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: warna.permukaanLembut,
  },
  rowInfo: { flex: 1, gap: 2 },
  rowName: { color: warna.teks, fontSize: 15, lineHeight: 22, fontWeight: "600" },
  rowNim: { color: warna.teksRedup, fontSize: 13, lineHeight: 20 },
  addBtn: {
    backgroundColor: warna.utama,
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  addText: { color: warna.utamaTeks, fontSize: 13, fontWeight: "700" },
  removeBtn: {
    borderWidth: 1,
    borderColor: warna.errorGaris,
    backgroundColor: warna.errorLatar,
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  removeText: { color: warna.error, fontSize: 13, fontWeight: "700" },
  close: {
    minHeight: 50,
    borderRadius: 12,
    backgroundColor: warna.permukaanLembut,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 16,
  },
  closeText: { color: warna.teksIsi, fontSize: 15, fontWeight: "700" },
  pressed: { opacity: 0.8 },
});
