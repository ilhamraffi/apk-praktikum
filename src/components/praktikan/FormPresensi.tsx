// src/components/praktikan/FormPresensi.tsx
// Modal bottom-sheet konfirmasi kehadiran (presensi Hadir) praktikan dengan validasi kode ruangan dan catatan opsional.
// Dipanggil dari layar presensi praktikan; menyerahkan hasil input ke callback `onSubmit` untuk pencatatan ke Firestore,
// dan memanggil `onClose` untuk menutup modal setelah berhasil atau dibatalkan (SRS-03; alur izin terpisah).
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { pesanError } from "../../lib/errors";
import type { Sesi } from "../../types";
import { BATAS_CATATAN_PRESENSI, validasiCatatanPresensi } from "../../utils/presensiPraktikan";
import { warna } from "../../theme";

type Props = {
  sesi: Sesi;
  visible: boolean;
  onClose: () => void;
  onSubmit: (catatan: string, kodePresensi?: string) => Promise<void>;
  pesanNonaktif?: string;
};

// Pembungkus modal presensi yang me-remount isi form setiap kali `visible` bernilai true agar state selalu bersih.
export function FormPresensi(props: Props) {
  // Form baru setiap dibuka, sehingga catatan akun/sesi sebelumnya tidak tersisa.
  return props.visible ? <IsiFormPresensi {...props} /> : null;
}

// Helper sanitasi kode presensi: hanya mempertahankan maksimal 6 karakter alfanumerik huruf kapital.
function bersihkanKodePresensi(teks: string): string {
  return teks.replace(/[^A-Za-z0-9]/g, "").toUpperCase().slice(0, 6);
}

// Komponen isi modal bottom-sheet untuk input kode presensi, catatan, validasi, dan tombol konfirmasi.
function IsiFormPresensi({ sesi, onClose, onSubmit, pesanNonaktif }: Props) {
  const [kodeInput, setKodeInput] = useState("");
  const [catatan, setCatatan] = useState("");
  const [error, setError] = useState("");
  const [memproses, setMemproses] = useState(false);
  const terkunci = useRef(false);
  const aktif = useRef(true);
  const insets = useSafeAreaInsets();
  const kodeWajib = typeof sesi.kodePresensi === "string" ? bersihkanKodePresensi(sesi.kodePresensi) : "";

  // Menandai status mount komponen agar pembaruan state/onClose aman saat request selesai.
  useEffect(() => {
    aktif.current = true;
    return () => { aktif.current = false; };
  }, []);

  // Handler tutup modal; dicegah saat proses penyimpanan presensi masih berjalan.
  const tutup = () => { if (!terkunci.current) onClose(); };
  // Handler kirim presensi: memvalidasi kode ruangan & catatan, memanggil `onSubmit`, lalu menutup modal bila sukses.
  const submit = async () => {
    // Ref menolak ketukan kedua bahkan sebelum React selesai merender tombol.
    if (terkunci.current || pesanNonaktif) return;
    let kodeTervalidasi: string | undefined;
    if (kodeWajib) {
      const bersih = bersihkanKodePresensi(kodeInput);
      if (!bersih) {
        setError("Masukkan kode presensi yang ditampilkan oleh asisten di laboratorium.");
        return;
      }
      if (bersih !== kodeWajib) {
        setError("Kode presensi tidak sesuai. Periksa kembali kode dari asisten.");
        return;
      }
      kodeTervalidasi = bersih;
    }
    terkunci.current = true;
    setMemproses(true);
    setError("");
    try {
      await onSubmit(validasiCatatanPresensi(catatan), kodeTervalidasi);
      if (aktif.current) onClose();
    } catch (err) {
      if (aktif.current) setError(pesanError(err));
    } finally {
      terkunci.current = false;
      if (aktif.current) setMemproses(false);
    }
  };

  return (
    <Modal visible transparent animationType="slide" onRequestClose={tutup}>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} style={styles.overlay}>
        <Pressable style={StyleSheet.absoluteFill} onPress={tutup} disabled={memproses} accessibilityLabel="Tutup form presensi" />
        <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 16) }]}>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
            <View style={styles.handle} />
            <Text accessibilityRole="header" style={styles.title}>Konfirmasi kehadiran</Text>
            <Text style={styles.subtitle}>{sesi.namaPraktikum}</Text>
            <Text style={styles.info}>Kehadiran dicatat sebagai Hadir. Pengajuan izin dilakukan melalui menu izin.</Text>
            {kodeWajib ? (
              <>
                <Text style={styles.label}>Kode presensi ruangan *</Text>
                <TextInput
                  accessibilityLabel="Kode presensi ruangan"
                  value={kodeInput}
                  onChangeText={(t) => {
                    const bersih = bersihkanKodePresensi(t);
                    setKodeInput(bersih);
                    if (error) setError("");
                  }}
                  placeholder="Contoh: K8M4P2"
                  placeholderTextColor={warna.placeholder}
                  keyboardType={Platform.OS === "android" ? "visible-password" : "ascii-capable"}
                  autoCapitalize="characters"
                  autoCorrect={false}
                  spellCheck={false}
                  autoComplete="off"
                  importantForAutofill="no"
                  maxLength={6}
                  editable={!memproses && !pesanNonaktif}
                  style={styles.kodeInput}
                />
              </>
            ) : null}
            <Text style={styles.label}>Catatan (opsional)</Text>
            <TextInput
              accessibilityLabel="Catatan presensi"
              value={catatan} onChangeText={setCatatan} placeholder="Tambahkan catatan"
              placeholderTextColor={warna.placeholder}
              multiline maxLength={BATAS_CATATAN_PRESENSI} editable={!memproses && !pesanNonaktif}
              style={styles.input}
            />
            <Text style={styles.counter}>{catatan.length}/{BATAS_CATATAN_PRESENSI}</Text>
            {pesanNonaktif ? <Text accessibilityRole="alert" style={styles.error}>{pesanNonaktif}</Text> : null}
            {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
            {/* Tombol konfirmasi hadir yang memicu validasi dan pengiriman presensi melalui `submit` */}
            <TouchableOpacity
              onPress={submit} disabled={memproses || Boolean(pesanNonaktif)}
              accessibilityRole="button" accessibilityState={{ disabled: memproses || Boolean(pesanNonaktif), busy: memproses }}
              style={[styles.submitButton, (memproses || pesanNonaktif) && styles.disabled]}
            >
              {memproses ? <ActivityIndicator color={warna.utamaTeks} /> : null}
              <Text style={styles.submitText}>{memproses ? "Menyimpan presensi..." : "Konfirmasi hadir"}</Text>
            </TouchableOpacity>
            {/* Tombol batal untuk menutup modal tanpa menyimpan presensi */}
            <TouchableOpacity onPress={tutup} disabled={memproses} style={styles.cancelButton} accessibilityRole="button">
              <Text style={styles.cancelText}>Batal</Text>
            </TouchableOpacity>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: "flex-end", backgroundColor: warna.overlay },
  sheet: { maxHeight: "90%", backgroundColor: warna.latar, borderTopLeftRadius: 28, borderTopRightRadius: 28 },
  content: { padding: 24, paddingBottom: 8, gap: 10 },
  handle: { alignSelf: "center", width: 42, height: 5, borderRadius: 3, backgroundColor: warna.garisKuat, marginBottom: 10 },
  title: { color: warna.teks, fontSize: 22, lineHeight: 30, fontWeight: "800" },
  subtitle: { color: warna.teksRedup, fontSize: 14, lineHeight: 22 },
  info: { color: warna.teksIsi, fontSize: 14, lineHeight: 23, marginBottom: 8 },
  label: { color: warna.teksIsi, fontSize: 14, lineHeight: 22, fontWeight: "600" },
  kodeInput: {
    minHeight: 54,
    borderWidth: 1.5,
    borderColor: warna.utama,
    backgroundColor: warna.inputLatar,
    borderRadius: 16,
    paddingHorizontal: 16,
    fontSize: 22,
    fontWeight: "800",
    letterSpacing: 4,
    textAlign: "center",
    color: warna.utama,
  },
  input: { minHeight: 80, borderWidth: 1, borderColor: warna.garis, backgroundColor: warna.inputLatar, borderRadius: 16, padding: 14, textAlignVertical: "top", color: warna.teks },
  counter: { alignSelf: "flex-end", color: warna.teksRedup, fontSize: 12 },
  error: { color: warna.error, fontSize: 13, lineHeight: 21 },
  submitButton: { minHeight: 52, borderRadius: 999, backgroundColor: warna.utama, flexDirection: "row", gap: 10, alignItems: "center", justifyContent: "center", padding: 14, marginTop: 8 },
  disabled: { opacity: 0.5 },
  submitText: { color: warna.utamaTeks, fontSize: 15, fontWeight: "700" },
  cancelButton: { minHeight: 48, borderRadius: 999, alignItems: "center", justifyContent: "center" },
  cancelText: { color: warna.utama, fontWeight: "700" },
});