/*
 * Layar perpindahan kelas praktikum Aslab (`/aslab/perpindahan`) untuk memindahkan Praktikan,
 * Asprak, atau Aslab antar kelas tanpa mengubah jadwal sesi.
 * Membaca daftar kelas (`useDaftarKelas` -> Firestore `classes`) dan daftar akun per peran
 * (`useDaftarPenggunaPeran` -> Firestore `users`), lalu memindahkan keanggotaan secara atomik via `writeBatch`.
 */
import { useMemo, useState } from "react";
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
import {
  arrayRemove,
  arrayUnion,
  doc,
  writeBatch,
} from "@react-native-firebase/firestore";
import { useAuth } from "../../context/AuthContext";
import { DropdownPilihan } from "../../components/shared/DropdownPilihan";
import { daftarAsprakKelas, useDaftarKelas } from "../../hooks/useKelas";
import { useDaftarPenggunaPeran } from "../../hooks/usePeserta";
import { pesanError } from "../../lib/errors";
import { db } from "../../lib/firebase";
import { radius, warna } from "../../theme";
import type { Kelas, ProfilUser, Role } from "../../types";

const OPSI_PERAN: { value: Role; label: string }[] = [
  { value: "PRAKTIKAN", label: "Praktikan" },
  { value: "ASISTEN", label: "Asprak" },
  { value: "ASLAB", label: "Aslab" },
];

// Mengecek apakah UID pengguna terdaftar pada suatu kelas sesuai peran targetnya.
function terdaftarDiKelas(kelas: Kelas, uid: string, peran: Role): boolean {
  if (peran === "PRAKTIKAN") {
    return Array.isArray(kelas.pesertaUids) && kelas.pesertaUids.includes(uid);
  }
  if (peran === "ASISTEN") {
    return daftarAsprakKelas(kelas).includes(uid);
  }
  return Array.isArray(kelas.aslabUids) && kelas.aslabUids.includes(uid);
}

// Komponen layar pemindahan pengguna berdasarkan NIM dari kelas praktikum asal ke kelas tujuan.
export default function PerpindahanPraktikumScreen() {
  const insets = useSafeAreaInsets();
  const { role, loading } = useAuth();
  const { kelas: daftarKelas, mapKelas, loading: loadingKelas } = useDaftarKelas({
    semua: true,
  });

  const [peranTarget, setPeranTarget] = useState<Role>("PRAKTIKAN");
  const { pengguna: daftarPengguna, loading: loadingPengguna } =
    useDaftarPenggunaPeran(peranTarget);

  const [nimInput, setNimInput] = useState("");
  const [dariKelasId, setDariKelasId] = useState("");
  const [tujuanKelasId, setTujuanKelasId] = useState("");
  const [pesan, setPesan] = useState("");
  const [memproses, setMemproses] = useState(false);

  const nimBersih = nimInput.trim();

  // Cocokkan NIM persis (utama) dan saran parsial saat Aslab mengetik NIM
  const penggunaTerpilih = useMemo<ProfilUser | null>(() => {
    if (!nimBersih) return null;
    return (
      daftarPengguna.find((u) => (u.nim ?? "").trim() === nimBersih) ?? null
    );
  }, [daftarPengguna, nimBersih]);

  const saranPengguna = useMemo(() => {
    if (!nimBersih || penggunaTerpilih) return [];
    const cari = nimBersih.toLowerCase();
    return daftarPengguna
      .filter(
        (u) =>
          (u.nim ?? "").toLowerCase().includes(cari) ||
          (u.nama ?? "").toLowerCase().includes(cari),
      )
      .slice(0, 5);
  }, [daftarPengguna, nimBersih, penggunaTerpilih]);

  // Kelas tempat pengguna terpilih saat ini terdaftar (disinkronkan dengan dropdown Praktikum asal)
  const kelasSaatIni = useMemo(() => {
    if (!penggunaTerpilih?.uid) return [];
    return daftarKelas.filter(
      (k): k is Kelas & { id: string } =>
        Boolean(k.id) && terdaftarDiKelas(k, penggunaTerpilih.uid!, peranTarget),
    );
  }, [daftarKelas, penggunaTerpilih, peranTarget]);

  const kelasSaatIniIds = useMemo(
    () => new Set(kelasSaatIni.map((k) => k.id)),
    [kelasSaatIni],
  );

  // Praktikum asal selalu tersinkron hanya dengan kelas yang saat ini diikuti pengguna
  const dariKelasEfektif = useMemo(() => {
    if (!penggunaTerpilih?.uid || kelasSaatIni.length === 0) return "";
    if (dariKelasId && kelasSaatIniIds.has(dariKelasId)) return dariKelasId;
    return kelasSaatIni[0]?.id ?? "";
  }, [penggunaTerpilih?.uid, kelasSaatIni, kelasSaatIniIds, dariKelasId]);

  // Praktikum tujuan otomatis dibersihkan jika sama dengan kelas yang sudah diikuti pengguna
  const tujuanKelasEfektif = useMemo(() => {
    if (!tujuanKelasId) return "";
    if (tujuanKelasId === dariKelasEfektif) return "";
    if (kelasSaatIniIds.has(tujuanKelasId)) return "";
    return tujuanKelasId;
  }, [tujuanKelasId, dariKelasEfektif, kelasSaatIniIds]);

  const adaTujuanTersedia = useMemo(
    () =>
      daftarKelas.some(
        (item) => Boolean(item.id) && !kelasSaatIniIds.has(item.id!),
      ),
    [daftarKelas, kelasSaatIniIds],
  );

  const valid = Boolean(
    penggunaTerpilih?.uid &&
      dariKelasEfektif &&
      tujuanKelasEfektif &&
      dariKelasEfektif !== tujuanKelasEfektif,
  );

  if (loading) return null;
  if (role !== "ASLAB") {
    return (
      <SafeAreaView style={styles.page}>
        <View style={styles.empty}>
          <Text style={styles.title}>Akses ditolak</Text>
        </View>
      </SafeAreaView>
    );
  }

  // Mengubah peran target (Praktikan/Asprak/Aslab) dan mereset NIM serta pilihan kelas.
  const gantiPeran = (peranBaru: Role) => {
    setPeranTarget(peranBaru);
    setNimInput("");
    setDariKelasId("");
    setTujuanKelasId("");
    setPesan("");
  };

  // Mengisi input NIM dari daftar saran pencarian dan mereset pilihan kelas asal/tujuan.
  const pilihSaran = (user: ProfilUser) => {
    setNimInput(user.nim ?? "");
    setDariKelasId("");
    setTujuanKelasId("");
    setPesan("");
  };

  // Memindahkan UID pengguna dari dokumen Firestore `classes` asal ke `classes` tujuan dalam satu writeBatch atomik.
  const pindah = async () => {
    if (!penggunaTerpilih?.uid) {
      setPesan("Masukkan NIM pengguna yang valid terlebih dahulu.");
      return;
    }
    if (!dariKelasEfektif || !tujuanKelasEfektif || dariKelasEfektif === tujuanKelasEfektif) {
      setPesan("Pilih praktikum asal dan praktikum tujuan yang berbeda.");
      return;
    }

    const kelasAsal = mapKelas.get(dariKelasEfektif);
    const kelasTujuan = mapKelas.get(tujuanKelasEfektif);
    if (!kelasAsal?.id || !kelasTujuan?.id) {
      setPesan("Kelas praktikum asal atau tujuan tidak ditemukan.");
      return;
    }

    const uid = penggunaTerpilih.uid;
    if (terdaftarDiKelas(kelasTujuan, uid, peranTarget)) {
      setPesan(
        `${penggunaTerpilih.nama} sudah terdaftar di ${kelasTujuan.nama} (${kelasTujuan.kode}).`,
      );
      return;
    }
    if (!terdaftarDiKelas(kelasAsal, uid, peranTarget)) {
      setPesan(
        `${penggunaTerpilih.nama} tidak terdaftar di ${kelasAsal.nama} (${kelasAsal.kode}).`,
      );
      return;
    }

    setMemproses(true);
    setPesan("");
    try {
      const batch = writeBatch(db);
      const asalRef = doc(db, "classes", kelasAsal.id);
      const tujuanRef = doc(db, "classes", kelasTujuan.id);

      if (peranTarget === "PRAKTIKAN") {
        batch.update(asalRef, { pesertaUids: arrayRemove(uid) });
        batch.update(tujuanRef, { pesertaUids: arrayUnion(uid) });
      } else if (peranTarget === "ASISTEN") {
        const sisaAsal = daftarAsprakKelas(kelasAsal).filter((id) => id !== uid);
        const gabungTujuan = [...new Set([...daftarAsprakKelas(kelasTujuan), uid])];
        batch.update(asalRef, {
          asistenUids: sisaAsal,
          asistenUid: sisaAsal[0] ?? null,
        });
        batch.update(tujuanRef, {
          asistenUids: gabungTujuan,
          asistenUid: gabungTujuan[0] ?? null,
        });
      } else {
        batch.update(asalRef, { aslabUids: arrayRemove(uid) });
        batch.update(tujuanRef, { aslabUids: arrayUnion(uid) });
      }

      await batch.commit();
      const info = `${penggunaTerpilih.nama} (${penggunaTerpilih.nim}) berhasil dipindahkan dari ${kelasAsal.nama} ke ${kelasTujuan.nama}.`;
      setPesan(info);
      setDariKelasId(kelasTujuan.id);
      setTujuanKelasId("");
      Alert.alert("Berhasil", info);
    } catch (error) {
      setPesan(pesanError(error));
    } finally {
      setMemproses(false);
    }
  };

  const labelPeranAktif =
    OPSI_PERAN.find((o) => o.value === peranTarget)?.label ?? "Pengguna";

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
        >
          <Text style={styles.title}>Perpindahan praktikum</Text>
          <Text style={styles.subtitle}>
            Pindahkan distribusi antar kelas praktikum tanpa mengubah jadwal atau sesi.
          </Text>

          <View style={styles.segment}>
            {OPSI_PERAN.map((item) => (
              <TouchableOpacity
                key={item.value}
                onPress={() => gantiPeran(item.value)}
                style={[
                  styles.segmentButton,
                  peranTarget === item.value && styles.segmentActive,
                ]}
              >
                <Text
                  style={[
                    styles.segmentText,
                    peranTarget === item.value && styles.segmentTextActive,
                  ]}
                >
                  {item.label}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          <Text style={styles.label}>NIM {labelPeranAktif.toLowerCase()}</Text>
          <TextInput
            value={nimInput}
            onChangeText={(teks) => {
              setNimInput(teks);
              setDariKelasId("");
              setPesan("");
            }}
            style={styles.input}
            keyboardType="number-pad"
            autoCapitalize="none"
            autoCorrect={false}
            placeholder="mis 2400000003"
            placeholderTextColor={warna.placeholder}
          />

          {penggunaTerpilih ? (
            <View style={styles.matchCard}>
              <View style={styles.matchTop}>
                <Text style={styles.matchName}>{penggunaTerpilih.nama}</Text>
                <View style={styles.matchBadge}>
                  <Text style={styles.matchBadgeText}>{labelPeranAktif}</Text>
                </View>
              </View>
              <Text style={styles.matchSub}>
                NIM: {penggunaTerpilih.nim || "-"}
                {penggunaTerpilih.email ? ` · ${penggunaTerpilih.email}` : ""}
              </Text>
              <Text style={styles.matchKelas}>
                Praktikum saat ini:{" "}
                {kelasSaatIni.length > 0
                  ? kelasSaatIni.map((k) => `${k.nama} (${k.kode})`).join(", ")
                  : "Belum terdaftar di kelas mana pun"}
              </Text>
            </View>
          ) : nimBersih.length > 0 ? (
            saranPengguna.length > 0 ? (
              <View style={styles.suggestionBox}>
                {saranPengguna.map((item) => (
                  <TouchableOpacity
                    key={item.uid ?? item.nim}
                    activeOpacity={0.75}
                    onPress={() => pilihSaran(item)}
                    style={styles.suggestionRow}
                  >
                    <Text style={styles.suggestionName}>{item.nama}</Text>
                    <Text style={styles.suggestionNim}>{item.nim}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            ) : !loadingPengguna ? (
              <Text style={styles.notFoundText}>
                NIM tidak ditemukan pada akun {labelPeranAktif.toLowerCase()}.
              </Text>
            ) : null
          ) : null}

          <View style={styles.labelRow}>
            <Text style={styles.labelInline}>Praktikum asal</Text>
            {penggunaTerpilih ? (
              <View style={styles.syncBadge}>
                <Text style={styles.syncBadgeText}>
                  {kelasSaatIni.length} terdaftar
                </Text>
              </View>
            ) : null}
          </View>
          {loadingKelas ? (
            <Text style={styles.helperText}>Memuat daftar praktikum...</Text>
          ) : daftarKelas.length === 0 ? (
            <Text style={styles.helperText}>
              Belum ada kelas praktikum. Buat kelas di menu Lab → Kelas.
            </Text>
          ) : !penggunaTerpilih ? (
            <DropdownPilihan
              nilai=""
              disabled
              placeholder="Masukkan NIM pengguna terlebih dahulu"
              accessibilityLabel="Pilih praktikum asal"
              opsi={[]}
              onPilih={() => {}}
            />
          ) : kelasSaatIni.length === 0 ? (
            <>
              <DropdownPilihan
                nilai=""
                disabled
                placeholder="Belum terdaftar di praktikum mana pun"
                accessibilityLabel="Pilih praktikum asal"
                opsi={[]}
                onPilih={() => {}}
              />
              <Text style={styles.helperText}>
                {penggunaTerpilih.nama} belum terdaftar di kelas praktikum mana pun sehingga tidak dapat dipindahkan.
              </Text>
            </>
          ) : (
            <DropdownPilihan
              nilai={dariKelasEfektif}
              placeholder="Pilih praktikum asal"
              accessibilityLabel="Pilih praktikum asal"
              opsi={kelasSaatIni.map((item) => ({
                value: item.id,
                label: `${item.nama} (${item.kode})`,
              }))}
              onPilih={(id) => {
                setDariKelasId(id);
                if (tujuanKelasId === id) setTujuanKelasId("");
                setPesan("");
              }}
            />
          )}

          <Text style={styles.label}>Praktikum tujuan</Text>
          {daftarKelas.length > 0 ? (
            <>
              <DropdownPilihan
                nilai={tujuanKelasEfektif}
                disabled={
                  Boolean(penggunaTerpilih) &&
                  (kelasSaatIni.length === 0 || !adaTujuanTersedia)
                }
                placeholder={
                  Boolean(penggunaTerpilih) &&
                  kelasSaatIni.length > 0 &&
                  !adaTujuanTersedia
                    ? "Semua praktikum sudah diikuti"
                    : "Pilih praktikum tujuan"
                }
                accessibilityLabel="Pilih praktikum tujuan"
                opsi={daftarKelas
                  .filter((item): item is Kelas & { id: string } => Boolean(item.id))
                  .map((item) => {
                    const sudahTerdaftar = kelasSaatIniIds.has(item.id);
                    return {
                      value: item.id,
                      label: sudahTerdaftar
                        ? `${item.nama} (${item.kode}) · Sudah terdaftar`
                        : `${item.nama} (${item.kode})`,
                      disabled: sudahTerdaftar,
                    };
                  })}
                onPilih={(id) => {
                  setTujuanKelasId(id);
                  setPesan("");
                }}
              />
              {penggunaTerpilih && kelasSaatIni.length > 0 && !adaTujuanTersedia ? (
                <Text style={styles.helperText}>
                  {penggunaTerpilih.nama} sudah terdaftar di seluruh kelas praktikum yang ada.
                </Text>
              ) : null}
            </>
          ) : null}

          {pesan ? <Text style={styles.message}>{pesan}</Text> : null}

          {/* Tombol eksekusi perpindahan: memanggil pindah() untuk memperbarui kelas asal & tujuan di Firestore */}
          <TouchableOpacity
            onPress={() => void pindah()}
            disabled={!valid || memproses || loadingKelas}
            style={[
              styles.button,
              (!valid || memproses || loadingKelas) && styles.buttonDisabled,
            ]}
          >
            <Text style={styles.buttonText}>
              {memproses ? "Memindahkan..." : "Pindahkan pengguna"}
            </Text>
          </TouchableOpacity>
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
  empty: { flex: 1, alignItems: "center", justifyContent: "center" },
  title: { color: warna.teks, fontSize: 28, fontWeight: "800" },
  subtitle: { color: warna.teksRedup, fontSize: 14, lineHeight: 20 },
  segment: { flexDirection: "row", gap: 8, marginTop: 4 },
  segmentButton: {
    flex: 1,
    minHeight: 44,
    borderWidth: 1,
    borderColor: warna.garis,
    borderRadius: radius.pil,
    backgroundColor: warna.kartuKaca,
    alignItems: "center",
    justifyContent: "center",
  },
  segmentActive: { backgroundColor: warna.utama, borderColor: warna.utama },
  segmentText: { color: warna.utama, fontSize: 13, fontWeight: "700" },
  segmentTextActive: { color: warna.utamaTeks },
  labelRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 6,
    gap: 8,
  },
  label: { color: warna.teks, marginTop: 6, fontSize: 14, fontWeight: "700" },
  labelInline: { color: warna.teks, fontSize: 14, fontWeight: "700" },
  syncBadge: {
    backgroundColor: warna.permukaan,
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: radius.pil,
  },
  syncBadgeText: {
    color: warna.utama,
    fontSize: 11,
    fontWeight: "700",
  },
  helperText: { color: warna.teksRedup, fontSize: 13 },
  input: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: warna.garis,
    borderRadius: radius.kecil,
    backgroundColor: warna.kartu,
    paddingHorizontal: 14,
    fontSize: 15,
    color: warna.teks,
  },
  matchCard: {
    padding: 14,
    borderRadius: radius.kecil,
    borderWidth: 1,
    borderColor: warna.garisKuat,
    backgroundColor: warna.suksesLatar,
    gap: 4,
  },
  matchTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  matchName: { flex: 1, color: warna.suksesTeks, fontSize: 16, fontWeight: "800" },
  matchBadge: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: radius.pil,
    backgroundColor: warna.kartu,
  },
  matchBadgeText: { color: warna.suksesTeks, fontSize: 11, fontWeight: "700" },
  matchSub: { color: warna.suksesTeks, fontSize: 12 },
  matchKelas: { color: warna.teksIsi, fontSize: 12, fontWeight: "600", marginTop: 2 },
  suggestionBox: {
    borderWidth: 1,
    borderColor: warna.garis,
    borderRadius: radius.kecil,
    backgroundColor: warna.kartu,
    overflow: "hidden",
  },
  suggestionRow: {
    paddingVertical: 11,
    paddingHorizontal: 14,
    borderBottomWidth: 1,
    borderBottomColor: warna.permukaanLembut,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  suggestionName: { flex: 1, color: warna.teks, fontSize: 14, fontWeight: "700" },
  suggestionNim: { color: warna.teksRedup, fontSize: 13 },
  notFoundText: { color: warna.errorTeks, fontSize: 13 },
  message: { color: warna.teksIsi, fontSize: 13, lineHeight: 20 },
  button: {
    minHeight: 52,
    borderRadius: radius.pil,
    backgroundColor: warna.utama,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 8,
  },
  buttonDisabled: { opacity: 0.5 },
  buttonText: { color: warna.utamaTeks, fontSize: 15, fontWeight: "800" },
});
