/*
 * Layar Bulk & Single Insert Aslab (`/aslab/bulk`) untuk menambah laboratorium per mata kuliah
 * atau mendaftarkan praktikan dan asprak ke kelas praktikum melalui file CSV maupun input manual.
 * Membaca koleksi Firestore `classes` (`useDaftarKelas`) dan `users`, serta menulis ke `labs` (addDoc)
 * atau `classes` (updateDoc `pesertaUids`/`asistenUids`). Mengarah ke `/aslab/lab?tab=kelas` jika kelas kosong.
 */
// Mendukung file CSV 2 kolom (`nim`, `nama`) maupun 3 kolom (`nim`, `nama`, `email`).
import { useRouter, type Href } from "expo-router";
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
import {
  addDoc,
  arrayUnion,
  collection,
  doc,
  getDocs,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from "@react-native-firebase/firestore";
import { useAuth } from "../../context/AuthContext";
import { DropdownPilihan } from "../../components/shared/DropdownPilihan";
import { daftarAsprakKelas, useDaftarKelas } from "../../hooks/useKelas";
import { db } from "../../lib/firebase";
import {
  buatTemplateCsv,
  cocokkanPenggunaBulk,
  parseCsvBulk,
  validasiBarisBulk,
  type BarisBulkItem,
  type DataBarisBulk,
  type DataBarisLabBulk,
  type DataBarisPenggunaBulk,
} from "../../lib/templateBulk";
import { radius, warna } from "../../theme";
import type { JenisBulkInsert, ProfilUser } from "../../types";

const JENIS: { value: JenisBulkInsert; label: string }[] = [
  { value: "lab", label: "Lab per mata kuliah" },
  { value: "praktikan", label: "Praktikan ke kelas" },
  { value: "asprak", label: "Asprak ke kelas" },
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
  email: "Email (opsional)",
};

// Mengubah nama kunci field CSV/objek menjadi label formulir yang mudah dibaca.
function labelKolomBulk(key: string): string {
  if (LABEL_KOLOM[key]) return LABEL_KOLOM[key];
  const spasi = key.replace(/([a-z])([A-Z])/g, "$1 $2");
  return spasi.charAt(0).toUpperCase() + spasi.slice(1);
}

// Menentukan jenis keyboard perangkat yang sesuai untuk tiap kolom input bulk.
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

// Komponen layar impor CSV dan entri manual data lab, praktikan, atau asprak oleh Aslab.
export default function BulkAslabScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { role, loading } = useAuth();
  const { kelas: daftarKelas, mapKelas, loading: loadingKelas } = useDaftarKelas({
    semua: true,
  });
  const [jenis, setJenis] = useState<JenisBulkInsert>("lab");
  const [baris, setBaris] = useState<BarisBulkItem[]>([]);
  const [mataKuliah, setMataKuliah] = useState("");
  const [targetKelasId, setTargetKelasId] = useState("");
  const [pesan, setPesan] = useState("");
  const [memproses, setMemproses] = useState(false);

  if (loading) return null;
  if (role !== "ASLAB") {
    return (
      <SafeAreaView style={styles.page}>
        <Text style={styles.title}>Akses ditolak</Text>
      </SafeAreaView>
    );
  }

  // Membuat file template CSV sesuai jenis bulk di cache perangkat lalu membuka dialog berbagi/unduh.
  const unduhTemplate = async () => {
    try {
      const template = buatTemplateCsv(jenis);
      const uri = `${FileSystem.cacheDirectory}${template.namaFile}`;
      await FileSystem.writeAsStringAsync(uri, template.konten, {
        encoding: FileSystem.EncodingType.UTF8,
      });
      await Sharing.shareAsync(uri, {
        mimeType: "text/csv",
        dialogTitle: template.namaFile,
      });
    } catch (error) {
      setPesan(error instanceof Error ? error.message : "Template gagal dibuat.");
    }
  };

  // Membuka pemilih file dokumen CSV, membaca isinya, lalu mem-parsing dan memvalidasi tiap baris.
  const pilihFile = async () => {
    setPesan("");
    const hasil = await DocumentPicker.getDocumentAsync({
      type: [
        "text/csv",
        "text/comma-separated-values",
        "application/csv",
        "text/plain",
        "*/*",
      ],
      copyToCacheDirectory: true,
      multiple: false,
    });
    if (hasil.canceled) return;
    try {
      const asset = hasil.assets[0];
      const teks = await FileSystem.readAsStringAsync(asset.uri, {
        encoding: FileSystem.EncodingType.UTF8,
      });
      const hasilParse = parseCsvBulk(jenis, teks);
      setBaris(hasilParse);
      if (!teks.trim() || hasilParse.length === 0) {
        setPesan("File CSV kosong atau tidak memiliki baris data.");
      }
    } catch (error) {
      setPesan(error instanceof Error ? error.message : "File CSV tidak dapat dibaca.");
    }
  };

  // Menambahkan satu baris kosong ke daftar untuk entri manual (Single Insert).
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

  // Menghapus satu baris pratinjau berdasarkan ID-nya sebelum disimpan.
  const hapusBaris = (id: string) => {
    setBaris((prev) => prev.filter((item) => item.id !== id));
  };

  // Memperbarui data kolom pada satu baris dan memvalidasi ulang status kelayakannya.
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

  // Mengaktifkan atau menonaktifkan pilihan baris yang valid agar ikut/tidak ikut disimpan.
  const toggleTerima = (item: BarisBulkItem) => {
    setBaris((prev) =>
      prev.map((row) =>
        row.id === item.id
          ? { ...row, diterima: !row.diterima && row.masalah.length === 0 }
          : row,
      ),
    );
  };

  // Menyimpan seluruh baris diterima ke Firestore: tambah dokumen `labs`, atau perbarui anggota `classes` setelah cocokkan `users`.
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
    if ((jenis === "praktikan" || jenis === "asprak") && !targetKelasId.trim()) {
      setPesan("Pilih kelas tujuan terlebih dahulu.");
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
        setPesan(`${diterima.length} laboratorium berhasil disimpan.`);
        setBaris([]);
        Alert.alert("Berhasil", `${diterima.length} laboratorium berhasil disimpan.`);
      } else {
        const roleTarget = jenis === "praktikan" ? "PRAKTIKAN" : "ASISTEN";
        const labelPeran = jenis === "praktikan" ? "Praktikan" : "Asprak";
        const usersSnap = await getDocs(
          query(collection(db, "users"), where("role", "==", roleTarget)),
        );
        const daftarPengguna: ProfilUser[] = usersSnap.docs.map(
          (d) => ({ ...d.data(), uid: d.id }) as ProfilUser,
        );

        const cocokUids: string[] = [];
        const tidakDitemukan: string[] = [];

        for (const item of diterima) {
          const u = item.data as DataBarisPenggunaBulk;
          const pengguna = cocokkanPenggunaBulk(u, daftarPengguna);
          if (!pengguna?.uid) {
            tidakDitemukan.push(`${u.nama.trim()} (${u.nim.trim()})`);
          } else if (!cocokUids.includes(pengguna.uid)) {
            cocokUids.push(pengguna.uid);
          }
        }

        if (tidakDitemukan.length > 0) {
          throw new Error(
            `${labelPeran} belum terdaftar di sistem: ${tidakDitemukan.join(", ")}.`,
          );
        }

        const kelasRef = doc(db, "classes", targetKelasId.trim());
        const kelasTujuan = mapKelas.get(targetKelasId.trim());

        if (jenis === "praktikan") {
          await updateDoc(kelasRef, {
            pesertaUids: arrayUnion(...cocokUids),
          });
        } else {
          const gabunganAsprak = [
            ...new Set([...daftarAsprakKelas(kelasTujuan), ...cocokUids]),
          ];
          await updateDoc(kelasRef, {
            asistenUids: gabunganAsprak,
            asistenUid: gabunganAsprak[0] ?? null,
          });
        }

        const namaKelas = kelasTujuan
          ? `${kelasTujuan.nama} (${kelasTujuan.kode})`
          : "kelas terpilih";
        const ringkas = `${cocokUids.length} ${labelPeran.toLowerCase()} berhasil dimasukkan ke ${namaKelas}.`;
        setPesan(ringkas);
        setBaris([]);
        Alert.alert("Berhasil", ringkas);
      }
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
              <TouchableOpacity
                key={item.value}
                onPress={() => {
                  setJenis(item.value);
                  setBaris([]);
                  setPesan("");
                }}
                style={[
                  styles.segmentButton,
                  jenis === item.value && styles.segmentActive,
                ]}
              >
                <Text
                  style={[
                    styles.segmentText,
                    jenis === item.value && styles.segmentTextActive,
                  ]}
                >
                  {item.label}
                </Text>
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
              <Text style={styles.label}>Kelas tujuan</Text>
              <Text style={styles.helperText}>
                CSV cukup berisi kolom NIM dan Nama. Akun dicocokkan berdasarkan NIM (atau nama).
              </Text>
              {loadingKelas ? (
                <Text style={styles.helperText}>Memuat daftar kelas...</Text>
              ) : daftarKelas.length === 0 ? (
                <View style={styles.emptyKelasWrap}>
                  <Text style={styles.helperText}>
                    Belum ada kelas. Buat kelas dulu di menu Lab → Kelas.
                  </Text>
                  {/* Pintasan navigasi ke tab Kelas di /aslab/lab saat belum ada kelas praktikum */}
                  <TouchableOpacity
                    style={styles.buatKelasBtn}
                    onPress={() => router.push("/aslab/lab?tab=kelas" as Href)}
                  >
                    <Text style={styles.buatKelasText}>Buka kelola kelas</Text>
                  </TouchableOpacity>
                </View>
              ) : (
                <DropdownPilihan
                  nilai={targetKelasId}
                  placeholder="Pilih kelas praktikum tujuan"
                  accessibilityLabel="Pilih kelas praktikum tujuan"
                  opsi={daftarKelas
                    .filter((itemKelas) => Boolean(itemKelas.id))
                    .map((itemKelas) => ({
                      value: itemKelas.id!,
                      label: `${itemKelas.nama} (${itemKelas.kode})`,
                    }))}
                  onPilih={(idKelas) => {
                    setTargetKelasId(idKelas);
                    setPesan("");
                  }}
                />
              )}
            </View>
          )}

          <View style={styles.actions}>
            <TouchableOpacity onPress={unduhTemplate} style={styles.secondary}>
              <Text style={styles.secondaryText}>Unduh template</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={pilihFile} style={styles.primary}>
              <Text style={styles.primaryText}>Pilih CSV</Text>
            </TouchableOpacity>
          </View>

          <TouchableOpacity
            accessibilityRole="button"
            activeOpacity={0.8}
            onPress={tambahBarisManual}
            style={styles.manualBtn}
          >
            <Text style={styles.manualBtnText}>
              + Tambah baris manual (Single Insert)
            </Text>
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
                      accessibilityState={{
                        checked: diterima,
                        disabled: adaMasalah,
                      }}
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
                        {diterima ? (
                          <Text style={styles.checkboxMark}>✓</Text>
                        ) : null}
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
                      value={String(value ?? "")}
                      onChangeText={(next) =>
                        ubahBaris(item.id, { ...item.data, [key]: next })
                      }
                      keyboardType={keyboardUntukKolom(key)}
                      autoCapitalize={key === "email" ? "none" : "sentences"}
                      autoCorrect={false}
                      style={styles.input}
                    />
                  </View>
                ))}
                {adaMasalah ? (
                  <Text style={styles.error}>{item.masalah.join(" ")}</Text>
                ) : null}
              </View>
            );
          })}

          {/* Tombol kirim akhir: mengeksekusi simpan() untuk semua baris yang berstatus diterima */}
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
  content: {
    width: "100%",
    maxWidth: 640,
    alignSelf: "center",
    padding: 20,
    paddingBottom: 120,
    gap: 12,
  },
  title: { color: warna.teks, fontSize: 28, fontWeight: "800" },
  segment: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  segmentButton: {
    minHeight: 42,
    paddingHorizontal: 12,
    borderRadius: radius.pil,
    borderWidth: 1,
    borderColor: warna.garis,
    justifyContent: "center",
  },
  segmentActive: { backgroundColor: warna.utama, borderColor: warna.utama },
  segmentText: { color: warna.utama, fontSize: 12, fontWeight: "700" },
  segmentTextActive: { color: warna.utamaTeks },
  helperText: { color: warna.teksRedup, fontSize: 13, lineHeight: 19 },
  emptyKelasWrap: { gap: 8, marginTop: 4 },
  buatKelasBtn: {
    alignSelf: "flex-start",
    minHeight: 40,
    paddingHorizontal: 14,
    borderRadius: radius.pil,
    backgroundColor: warna.permukaan,
    alignItems: "center",
    justifyContent: "center",
  },
  buatKelasText: { color: warna.utama, fontSize: 13, fontWeight: "700" },
  actions: { flexDirection: "row", gap: 8 },
  primary: {
    flex: 1,
    minHeight: 48,
    borderRadius: radius.pil,
    backgroundColor: warna.utama,
    alignItems: "center",
    justifyContent: "center",
  },
  secondary: {
    flex: 1,
    minHeight: 48,
    borderRadius: radius.pil,
    borderWidth: 1,
    borderColor: warna.garis,
    backgroundColor: warna.kartuKaca,
    alignItems: "center",
    justifyContent: "center",
  },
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
  input: {
    minHeight: 44,
    borderWidth: 1,
    borderColor: warna.garis,
    borderRadius: radius.kecil,
    backgroundColor: warna.kartu,
    paddingHorizontal: 12,
    color: warna.teks,
  },
  message: { color: warna.teksIsi, fontSize: 13, lineHeight: 20 },
  row: {
    borderWidth: 1,
    borderColor: warna.garis,
    borderRadius: radius.kartu,
    backgroundColor: warna.kartuKaca,
    padding: 14,
    gap: 8,
  },
  rowError: { borderColor: warna.errorGaris },
  rowSkipped: { backgroundColor: warna.permukaanLembut, borderColor: warna.garis },
  rowHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 10,
  },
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
  removeRowText: {
    color: warna.teksRedup,
    fontSize: 18,
    lineHeight: 20,
    fontWeight: "700",
  },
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
  save: {
    minHeight: 52,
    borderRadius: radius.pil,
    backgroundColor: warna.utama,
    alignItems: "center",
    justifyContent: "center",
  },
  saveDisabled: { opacity: 0.55 },
});
