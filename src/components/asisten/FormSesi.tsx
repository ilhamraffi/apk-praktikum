// src/components/asisten/FormSesi.tsx
// Modal form tambah/ubah sesi praktikum (memilih kelas, tanggal, jam, lab, dan
// opsi pengulangan mingguan untuk satu semester). Dipanggil dari layar kelola
// jadwal (KelolaSesiAslab.tsx / app/asisten/jadwal.tsx), lalu mengirim input
// ke callback `onSimpan` (menulis ke koleksi Firestore `sessions`).
import { useState } from "react";
import {
  KeyboardAvoidingView,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { MAKS_PERTEMUAN, type InputSesi } from "../../hooks/useSesi";
import { pesanError } from "../../lib/errors";
import { warna } from "../../theme";
import type { Kelas, Lab, Sesi } from "../../types";
import {
  formatJamInput,
  formatTanggalInput,
  formatTanggalPanjang,
  gabungWaktu,
  keDate,
  tambahMenitKeJam,
  tambahMinggu,
} from "../../utils/waktuSesi";
import { KalenderPilihTanggal } from "../shared/KalenderPilihTanggal";
import { PilihJam } from "../shared/PilihJam";

type FormSesiProps = {
  awal?: Sesi | null;
  daftarKelas: Kelas[];
  daftarLab: Lab[];
  onBatal: () => void;
  onSimpan: (input: InputSesi, jumlahPertemuan: number) => Promise<unknown>;
};

const JUMLAH_SEMESTER = 14; // perkiraan jumlah pertemuan dalam satu semester
const DURASI_MINIMAL_MENIT = 120; // durasi sesi minimal 2 jam (tidak boleh hanya beberapa menit)

// Komponen modal bottom-sheet untuk membuat satu/banyak sesi atau mengubah sesi existing.
export function FormSesi({
  awal,
  daftarKelas,
  daftarLab,
  onBatal,
  onSimpan,
}: FormSesiProps) {
  const mulaiAwal = keDate(awal?.mulai);
  const selesaiAwal = keDate(awal?.selesai);

  const [classId, setClassId] = useState(
    awal?.classId ?? daftarKelas[0]?.id ?? "",
  );
  const [modul, setModul] = useState(awal?.modul ?? "");
  const [tanggal, setTanggal] = useState(
    mulaiAwal ? formatTanggalInput(mulaiAwal) : "",
  );
  const [jamMulai, setJamMulai] = useState(
    mulaiAwal ? formatJamInput(mulaiAwal) : "",
  );
  const [jamSelesai, setJamSelesai] = useState(
    selesaiAwal ? formatJamInput(selesaiAwal) : "",
  );
  // ID lab yang dipilih untuk sesi ini (mulai Sprint 3 tidak lagi ketik nama ruangan manual)
  const [labId, setLabId] = useState(awal?.labId ?? "");
  const [dropdownKelasTerbuka, setDropdownKelasTerbuka] = useState(false);
  const [ulang, setUlang] = useState(false);
  const [jumlah, setJumlah] = useState(String(JUMLAH_SEMESTER));
  const [memproses, setMemproses] = useState(false);
  const [error, setError] = useState("");

  // Saat jam mulai dipilih, jam selesai otomatis 2 jam setelahnya (masih bisa diubah manual).
  const aturJamMulai = (teks: string) => {
    setJamMulai(teks);
    const selesai = tambahMenitKeJam(teks, DURASI_MINIMAL_MENIT);
    if (selesai) setJamSelesai(selesai);
  };

  const kelasTerpilih = daftarKelas.find((k) => k.id === classId);
  // Ambil data lengkap lab yang dipilih supaya nama dan ID lab-nya bisa disimpan ke sesi
  const labTerpilih = daftarLab.find((l) => l.id === labId);
  const namaPraktikum = kelasTerpilih?.nama ?? awal?.namaPraktikum ?? "";
  const modeTambah = !awal;
  const berulang = modeTambah && ulang;

  const jumlahPertemuan = Number(jumlah);
  const jumlahValid =
    Number.isInteger(jumlahPertemuan) &&
    jumlahPertemuan >= 2 &&
    jumlahPertemuan <= MAKS_PERTEMUAN;
  const mulaiPreview = gabungWaktu(tanggal, jamMulai);
  const pertemuanTerakhir =
    berulang && jumlahValid && mulaiPreview
      ? tambahMinggu(mulaiPreview, jumlahPertemuan - 1)
      : null;
  // Sesi lintas tengah malam: jam selesai lebih kecil dari jam mulai (22:30 -> 00:30).
  const lintasMalam = !!jamMulai && !!jamSelesai && jamSelesai < jamMulai;

  // Memvalidasi kelas, lab, tanggal, durasi minimal 2 jam, dan jumlah pertemuan berulang,
  // lalu memanggil onSimpan ke layar induk dan menutup modal saat berhasil.
  const submit = async () => {
    setError("");
    if (!classId || !kelasTerpilih) {
      setError("Pilih kelas terlebih dahulu. Jika belum ada, buat kelas dulu.");
      return;
    }
    if (!berulang && !modul.trim()) {
      setError("Modul wajib diisi.");
      return;
    }
    // Wajib pilih salah satu lab terdaftar biar fitur Peta & cek jarak GPS punya titik lab yang jelas
    if (!labTerpilih) {
      setError(
        daftarLab.length === 0
          ? "Belum ada laboratorium. Buat laboratorium terlebih dahulu."
          : "Pilih laboratorium untuk sesi ini.",
      );
      return;
    }
    const mulai = gabungWaktu(tanggal, jamMulai);
    const selesaiMentah = gabungWaktu(tanggal, jamSelesai);
    if (!mulai) {
      setError("Pilih tanggal dan isi jam mulai (HH:MM) terlebih dahulu.");
      return;
    }
    if (!selesaiMentah) {
      setError("Jam selesai harus berformat HH:MM (contoh 10:30).");
      return;
    }
    // Sesi lintas tengah malam (mis. mulai 22:30, selesai 00:30) dianggap
    // berakhir keesokan hari, bukan hari yang sama.
    const selesai =
      selesaiMentah.getTime() > mulai.getTime()
        ? selesaiMentah
        : new Date(selesaiMentah.getTime() + 24 * 60 * 60 * 1000);
    const durasiMenit = Math.round(
      (selesai.getTime() - mulai.getTime()) / 60000,
    );
    if (durasiMenit < DURASI_MINIMAL_MENIT) {
      setError(
        `Durasi sesi minimal ${DURASI_MINIMAL_MENIT} menit (2 jam). Saat ini hanya ${durasiMenit} menit.`,
      );
      return;
    }
    if (berulang && !jumlahValid) {
      setError(
        `Jumlah pertemuan harus bilangan bulat 2 sampai ${MAKS_PERTEMUAN}.`,
      );
      return;
    }

    setMemproses(true);
    try {
      await onSimpan(
        {
          classId,
          namaPraktikum: kelasTerpilih.nama.trim(),
          modul: modul.trim(),
          mulai,
          selesai,
          // Simpan nama lab di `ruangan` (biar cepat tampil) dan `labId` (buat cek lokasi GPS & Peta)
          ruangan: labTerpilih.nama.trim(),
          labId: labTerpilih.id,
        },
        berulang ? jumlahPertemuan : 1,
      );
      onBatal();
    } catch (e) {
      setError(pesanError(e));
    } finally {
      setMemproses(false);
    }
  };

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onBatal}>
      <SafeAreaView style={styles.overlay}>
        <KeyboardAvoidingView behavior="padding" style={styles.keyboardView}>
          <ScrollView
            contentContainerStyle={styles.container}
            keyboardShouldPersistTaps="handled"
          >
            <View accessibilityViewIsModal style={styles.sheet}>
              <Text accessibilityRole="header" style={styles.title}>
                {awal ? "Ubah sesi" : "Tambah sesi"}
              </Text>

              <Text style={styles.label}>Kelas (praktikum)</Text>
              {daftarKelas.length === 0 ? (
                <Text style={styles.hint}>
                  Belum ada kelas. Buat kelas terlebih dahulu di halaman Kelas.
                </Text>
              ) : (
                <View style={styles.dropdownWrap}>
                  {/* Tombol pemicu buka/tutup daftar dropdown pilihan kelas */}
                  <TouchableOpacity
                    accessibilityRole="button"
                    accessibilityLabel={
                      kelasTerpilih
                        ? `${kelasTerpilih.nama} (${kelasTerpilih.kode})`
                        : "Pilih kelas praktikum"
                    }
                    activeOpacity={0.85}
                    onPress={() => setDropdownKelasTerbuka((v) => !v)}
                    style={[
                      styles.dropdownTrigger,
                      dropdownKelasTerbuka && styles.dropdownTriggerActive,
                    ]}
                  >
                    <Text
                      numberOfLines={1}
                      style={
                        kelasTerpilih
                          ? styles.dropdownValue
                          : styles.dropdownPlaceholder
                      }
                    >
                      {kelasTerpilih
                        ? `${kelasTerpilih.nama} (${kelasTerpilih.kode})`
                        : "Pilih kelas praktikum"}
                    </Text>
                    <Text accessible={false} style={styles.dropdownArrow}>
                      {dropdownKelasTerbuka ? "▴" : "▾"}
                    </Text>
                  </TouchableOpacity>
                  {dropdownKelasTerbuka ? (
                    <View style={styles.dropdownList}>
                      {daftarKelas.map((k) => {
                        const aktif = classId === k.id;
                        return (
                          <TouchableOpacity
                            key={k.id}
                            accessibilityRole="button"
                            accessibilityState={{ selected: aktif }}
                            onPress={() => {
                              setClassId(k.id ?? "");
                              setDropdownKelasTerbuka(false);
                            }}
                            style={[
                              styles.dropdownItem,
                              aktif && styles.dropdownItemActive,
                            ]}
                          >
                            <Text
                              style={[
                                styles.dropdownItemText,
                                aktif && styles.dropdownItemTextActive,
                              ]}
                            >
                              {k.nama} ({k.kode})
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  ) : null}
                </View>
              )}
              {namaPraktikum ? (
                <Text style={styles.hint}>Nama praktikum: {namaPraktikum}</Text>
              ) : null}

              {berulang ? (
                <Text style={styles.hint}>
                  Modul diberi nomor otomatis (Pertemuan 1, 2, ...). Tiap
                  pertemuan bisa diubah satu per satu nanti.
                </Text>
              ) : (
                <>
                  <Text style={styles.label}>Modul</Text>
                  <TextInput
                    style={styles.input}
                    value={modul}
                    onChangeText={setModul}
                    placeholder="Contoh: Modul 1"
                  />
                </>
              )}

              <Text style={styles.label}>Tanggal</Text>
              <KalenderPilihTanggal
                value={tanggal}
                onChange={setTanggal}
                placeholder="Pilih tanggal sesi"
              />

              <View style={styles.row}>
                <View style={styles.col}>
                  <Text style={styles.label}>Jam mulai</Text>
                  <PilihJam
                    value={jamMulai}
                    onChange={aturJamMulai}
                    placeholder="Jam mulai"
                  />
                </View>
                <View style={styles.col}>
                  <Text style={styles.label}>Jam selesai</Text>
                  <PilihJam
                    value={jamSelesai}
                    onChange={setJamSelesai}
                    placeholder="Jam selesai"
                  />
                </View>
              </View>
              {lintasMalam ? (
                <Text style={styles.hint}>
                  Sesi melewati tengah malam — berakhir keesokan hari.
                </Text>
              ) : null}

              <Text style={styles.label}>Laboratorium</Text>
              {daftarLab.length === 0 ? (
                <Text style={styles.hint}>
                  Belum ada laboratorium. Buat laboratorium terlebih dahulu di
                  halaman Laboratorium.
                </Text>
              ) : (
                /* Tampilkan daftar lab sebagai tombol pilihan yang tinggal diketuk */
                <View style={styles.chipRow}>
                  {daftarLab.map((l) => {
                    const aktif = labId === l.id;
                    return (
                      <TouchableOpacity
                        key={l.id}
                        onPress={() => setLabId(l.id ?? "")}
                        style={[styles.chip, aktif && styles.chipActive]}
                      >
                        <Text
                          style={[
                            styles.chipText,
                            aktif && styles.chipTextActive,
                          ]}
                        >
                          {l.nama}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}

              {modeTambah ? (
                <>
                  <Text style={styles.label}>Pengulangan</Text>
                  <View style={styles.chipRow}>
                    <TouchableOpacity
                      onPress={() => setUlang(false)}
                      style={[styles.chip, !ulang && styles.chipActive]}
                    >
                      <Text
                        style={[
                          styles.chipText,
                          !ulang && styles.chipTextActive,
                        ]}
                      >
                        Sekali saja
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => setUlang(true)}
                      style={[styles.chip, ulang && styles.chipActive]}
                    >
                      <Text
                        style={[
                          styles.chipText,
                          ulang && styles.chipTextActive,
                        ]}
                      >
                        Tiap minggu
                      </Text>
                    </TouchableOpacity>
                  </View>

                  {ulang ? (
                    <>
                      <Text style={styles.label}>Jumlah pertemuan</Text>
                      <View style={styles.chipRow}>
                        {[8, JUMLAH_SEMESTER, 16].map((n) => (
                          <TouchableOpacity
                            key={n}
                            onPress={() => setJumlah(String(n))}
                            style={[
                              styles.chip,
                              jumlah === String(n) && styles.chipActive,
                            ]}
                          >
                            <Text
                              style={[
                                styles.chipText,
                                jumlah === String(n) && styles.chipTextActive,
                              ]}
                            >
                              {n}
                              {n === JUMLAH_SEMESTER ? " (1 semester)" : ""}
                            </Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                      <TextInput
                        style={styles.input}
                        value={jumlah}
                        onChangeText={setJumlah}
                        placeholder={`2 - ${MAKS_PERTEMUAN}`}
                        keyboardType="number-pad"
                        maxLength={2}
                      />
                      {pertemuanTerakhir ? (
                        <Text style={styles.hint}>
                          Pertemuan terakhir:{" "}
                          {formatTanggalPanjang(pertemuanTerakhir)}
                        </Text>
                      ) : null}
                    </>
                  ) : null}
                </>
              ) : null}

              {error ? <Text style={styles.error}>{error}</Text> : null}

              {/* Tombol simpan meneruskan jadwal sesi (tunggal/berulang) ke callback onSimpan */}
              <Pressable
                accessibilityRole="button"
                onPress={submit}
                disabled={memproses}
                style={({ pressed }) => [
                  styles.submit,
                  pressed && styles.pressed,
                ]}
              >
                <Text style={styles.submitText}>
                  {memproses
                    ? "Menyimpan..."
                    : berulang && jumlahValid
                      ? `Simpan ${jumlahPertemuan} pertemuan`
                      : "Simpan"}
                </Text>
              </Pressable>
              {/* Tombol batal menutup modal tanpa menyimpan sesi */}
              <Pressable
                accessibilityRole="button"
                onPress={onBatal}
                disabled={memproses}
                style={({ pressed }) => [
                  styles.cancel,
                  pressed && styles.pressed,
                ]}
              >
                <Text style={styles.cancelText}>Batal</Text>
              </Pressable>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: warna.overlay,
  },
  keyboardView: { flex: 1 },
  container: { flexGrow: 1, justifyContent: "flex-end" },
  sheet: {
    backgroundColor: warna.kartu,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 24,
    paddingBottom: 32,
  },
  title: { color: warna.teks, fontSize: 22, lineHeight: 30, fontWeight: "700" },
  label: {
    color: warna.teksIsi,
    fontSize: 14,
    lineHeight: 22,
    fontWeight: "600",
    marginTop: 16,
  },
  input: {
    borderWidth: 1,
    borderColor: warna.garisKuat,
    borderRadius: 12,
    padding: 14,
    fontSize: 15,
    color: warna.teks,
    marginTop: 8,
  },
  row: { flexDirection: "row", gap: 12 },
  col: { flex: 1 },
  hint: { color: warna.teksRedup, fontSize: 14, lineHeight: 22, marginTop: 8 },
  dropdownWrap: { marginTop: 8 },
  dropdownTrigger: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    borderWidth: 1,
    borderColor: warna.garisKuat,
    backgroundColor: warna.inputLatar,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 14,
  },
  dropdownTriggerActive: {
    borderColor: warna.utama,
  },
  dropdownValue: {
    flex: 1,
    fontSize: 15,
    fontWeight: "600",
    color: warna.teks,
  },
  dropdownPlaceholder: { flex: 1, fontSize: 15, color: warna.placeholder },
  dropdownArrow: { color: warna.utama, fontSize: 14 },
  dropdownList: {
    marginTop: 6,
    borderWidth: 1,
    borderColor: warna.garis,
    borderRadius: 12,
    backgroundColor: warna.latar,
    padding: 6,
    gap: 4,
  },
  dropdownItem: {
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderRadius: 10,
  },
  dropdownItemActive: {
    backgroundColor: warna.utama,
  },
  dropdownItemText: { color: warna.teks, fontSize: 14, fontWeight: "600" },
  dropdownItemTextActive: { color: warna.utamaTeks, fontWeight: "700" },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 8 },
  chip: {
    borderWidth: 1,
    borderColor: warna.garisKuat,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  chipActive: { backgroundColor: warna.utama, borderColor: warna.utama },
  chipText: { color: warna.teksIsi, fontWeight: "600", fontSize: 14 },
  chipTextActive: { color: warna.utamaTeks },
  error: { color: warna.error, fontSize: 13, lineHeight: 20, marginTop: 12 },
  submit: {
    minHeight: 50,
    borderRadius: 12,
    backgroundColor: warna.utama,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 24,
  },
  submitText: { color: warna.utamaTeks, fontSize: 15, fontWeight: "700" },
  cancel: { minHeight: 44, alignItems: "center", justifyContent: "center" },
  cancelText: { color: warna.utama, fontWeight: "600" },
  pressed: { opacity: 0.8 },
});
