// src/components/asisten/FormLab.tsx
// Modal form tambah/ubah data laboratorium (nama, gedung, koordinat GPS, radius,
// grace period, dan denda keterlambatan). Dipanggil dari layar manajemen lab
// (app/asisten/lab.tsx), memakai expo-location untuk deteksi GPS perangkat,
// dan mengirim payload ke callback `onSimpan` (koleksi Firestore `labs`).
import { useState } from "react";
import {
  KeyboardAvoidingView,
  Linking,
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
import * as Location from "expo-location";
import {
  RADIUS_MAKS_METER,
  RADIUS_MIN_METER,
  type InputLab,
} from "../../hooks/useLab";
import { pesanError } from "../../lib/errors";
import type { Lab } from "../../types";
import { warna } from "../../theme";

type FormLabProps = {
  awal?: Lab | null;
  onBatal: () => void;
  onSimpan: (input: InputLab) => Promise<unknown>;
};

type StatusLokasiForm =
  | "idle"
  | "memuat"
  | "izin_ditolak"
  | "layanan_mati"
  | "tidak_tersedia";

// Mengonversi input teks angka (mendukung koma/titik desimal) menjadi number valid.
function parseAngka(teks: string): number | null {
  const bersih = teks.trim().replace(",", ".");
  if (!bersih || !/^-?\d+(\.\d+)?$/.test(bersih)) return null;
  const angka = Number(bersih);
  return Number.isFinite(angka) ? angka : null;
}

// Memformat angka menjadi string input dengan pemisah desimal koma.
function teksAngka(nilai: number | null | undefined): string {
  if (nilai == null || !Number.isFinite(nilai)) return "";
  return String(nilai).replace(".", ",");
}

// Komponen modal bottom-sheet untuk membuat atau mengedit data laboratorium.
export function FormLab({ awal, onBatal, onSimpan }: FormLabProps) {
  // Isi awal form: kosong kalau tambah lab baru, atau terisi data lama kalau sedang ubah lab
  const [nama, setNama] = useState(awal?.nama ?? "");
  const [gedung, setGedung] = useState(awal?.gedung ?? "");
  const [latitude, setLatitude] = useState(teksAngka(awal?.latitude));
  const [longitude, setLongitude] = useState(teksAngka(awal?.longitude));
  const [radius, setRadius] = useState(teksAngka(awal?.radiusMeter));
  const [mataKuliah, setMataKuliah] = useState(awal?.mataKuliah ?? "");
  const [gracePeriod, setGracePeriod] = useState(
    teksAngka(awal?.gracePeriodMenit ?? 15),
  );
  const [nominalDenda, setNominalDenda] = useState(
    teksAngka(awal?.nominalDenda ?? 5000),
  );
  const [memproses, setMemproses] = useState(false);
  const [error, setError] = useState("");
  const [statusLokasi, setStatusLokasi] = useState<StatusLokasiForm>("idle");

  // Meminta izin GPS lalu mengisi otomatis field latitude & longitude dari lokasi perangkat.
  const gunakanLokasi = async () => {
    setError("");
    setStatusLokasi("memuat");
    try {
      // 1. Cek GPS HP nyala atau mati
      const layananAktif = await Location.hasServicesEnabledAsync();
      if (!layananAktif) {
        setStatusLokasi("layanan_mati");
        return;
      }
      // 2. Minta izin lokasi ke pengguna; kalau ditolak, tampilkan tombol buka Pengaturan HP
      const izin = await Location.requestForegroundPermissionsAsync();
      if (izin.status !== Location.PermissionStatus.GRANTED) {
        setStatusLokasi("izin_ditolak");
        return;
      }
      // 3. Ambil koordinat GPS HP sekarang untuk isi Latitude & Longitude otomatis
      const posisi = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
      setLatitude(teksAngka(posisi.coords.latitude));
      setLongitude(teksAngka(posisi.coords.longitude));
      setStatusLokasi("idle");
    } catch {
      // 4. Kalau gagal ambil lokasi, beri pesan supaya bisa coba lagi atau ketik manual
      setStatusLokasi("tidak_tersedia");
    }
  };

  // Memvalidasi seluruh field laboratorium (termasuk rentang koordinat, radius, grace period, denda)
  // lalu meneruskannya ke callback onSimpan dan menutup modal jika berhasil.
  const submit = async () => {
    setError("");

    // Cek 1: Nama lab dan gedung wajib diisi serta tidak terlalu panjang
    const namaBersih = nama.trim();
    if (!namaBersih) {
      setError("Nama laboratorium wajib diisi.");
      return;
    }
    if (namaBersih.length > 120) {
      setError("Nama laboratorium maksimal 120 karakter.");
      return;
    }
    const gedungBersih = gedung.trim();
    if (!gedungBersih) {
      setError("Gedung / lokasi wajib diisi.");
      return;
    }
    if (gedungBersih.length > 160) {
      setError("Keterangan gedung maksimal 160 karakter.");
      return;
    }

    // Cek 2: Koordinat dan radius harus angka valid (Lat -90..90, Lng -180..180, Radius 1..250 meter)
    const lat = parseAngka(latitude);
    const lng = parseAngka(longitude);
    const rad = parseAngka(radius);

    if (lat == null || lng == null) {
      setError(
        "Latitude dan longitude wajib diisi angka yang valid (contoh -6.8915, 107.6107).",
      );
      return;
    }
    if (lat < -90 || lat > 90) {
      setError("Latitude harus antara -90 dan 90.");
      return;
    }
    if (lng < -180 || lng > 180) {
      setError("Longitude harus antara -180 dan 180.");
      return;
    }
    if (rad == null || rad < RADIUS_MIN_METER || rad > RADIUS_MAKS_METER) {
      setError(
        `Radius presensi harus antara ${RADIUS_MIN_METER} dan ${RADIUS_MAKS_METER} meter.`,
      );
      return;
    }
    // Cek 3: Batas telat (0–180 menit) dan nominal denda (Rp0–Rp1.000.000) harus masuk akal
    const grace = parseAngka(gracePeriod);
    const denda = parseAngka(nominalDenda);
    if (grace == null || grace < 0 || grace > 180) {
      setError("Grace period harus antara 0 dan 180 menit.");
      return;
    }
    if (denda == null || denda < 0 || denda > 1000000) {
      setError("Nominal denda harus antara Rp0 dan Rp1.000.000.");
      return;
    }

    // Kalau semua valid, simpan data ke Firestore lalu tutup form jika berhasil
    setMemproses(true);
    try {
      await onSimpan({
        nama: namaBersih,
        gedung: gedung.trim(),
        latitude: lat,
        longitude: lng,
        radiusMeter: rad,
        mataKuliah: mataKuliah.trim(),
        gracePeriodMenit: grace,
        nominalDenda: denda,
      });
      onBatal();
    } catch (e) {
      setError(pesanError(e));
    } finally {
      setMemproses(false);
    }
  };

  // Ubah status kondisi GPS menjadi pesan yang jelas untuk pengguna
  const teksStatusLokasi =
    statusLokasi === "memuat"
      ? "Mencari lokasi perangkat..."
      : statusLokasi === "izin_ditolak"
        ? "Izin lokasi ditolak. Izinkan lewat pengaturan atau isi manual."
        : statusLokasi === "layanan_mati"
          ? "Layanan lokasi (GPS) perangkat nonaktif. Nyalakan lalu coba lagi."
          : statusLokasi === "tidak_tersedia"
            ? "Lokasi belum tersedia. Coba lagi atau isi manual."
            : "";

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
              {awal ? "Ubah laboratorium" : "Tambah laboratorium"}
            </Text>

            <Text style={styles.label}>Nama laboratorium</Text>
            <TextInput
              style={styles.input}
              value={nama}
              onChangeText={setNama}
              placeholder="Contoh: Lab Komputasi Dasar E301"
              maxLength={120}
            />

            <Text style={styles.label}>Gedung / lokasi</Text>
            <TextInput
              style={styles.input}
              value={gedung}
              onChangeText={setGedung}
              placeholder="Contoh: Gedung E lantai 3"
              maxLength={160}
            />

            <Text style={styles.label}>Mata kuliah (opsional)</Text>
            <TextInput
              style={styles.input}
              value={mataKuliah}
              onChangeText={setMataKuliah}
              placeholder="Contoh: Pemrograman Web"
              maxLength={120}
            />

            <View style={styles.row}>
              <View style={styles.col}>
                <Text style={styles.label}>Grace period (menit)</Text>
                <TextInput
                  style={styles.input}
                  value={gracePeriod}
                  onChangeText={setGracePeriod}
                  keyboardType="number-pad"
                  placeholder="15"
                />
              </View>
              <View style={styles.col}>
                <Text style={styles.label}>Nominal denda (Rp)</Text>
                <TextInput
                  style={styles.input}
                  value={nominalDenda}
                  onChangeText={setNominalDenda}
                  keyboardType="number-pad"
                  placeholder="5000"
                />
              </View>
            </View>

            <View style={styles.row}>
              <View style={styles.col}>
                <Text style={styles.label}>Latitude</Text>
                <TextInput
                  style={styles.input}
                  value={latitude}
                  onChangeText={setLatitude}
                  placeholder="-6.8915"
                  keyboardType="decimal-pad"
                />
              </View>
              <View style={styles.col}>
                <Text style={styles.label}>Longitude</Text>
                <TextInput
                  style={styles.input}
                  value={longitude}
                  onChangeText={setLongitude}
                  placeholder="107.6107"
                  keyboardType="decimal-pad"
                />
              </View>
            </View>

            {/* Aksi ambil koordinat GPS perangkat untuk mengisi latitude & longitude */}
            <TouchableOpacity
              accessibilityRole="button"
              disabled={memproses || statusLokasi === "memuat"}
              activeOpacity={0.85}
              onPress={gunakanLokasi}
              style={styles.lokasiBtn}
            >
              <Text style={styles.lokasiBtnText}>
                {statusLokasi === "memuat"
                  ? "Mengambil lokasi..."
                  : "Gunakan lokasi saya saat ini"}
              </Text>
            </TouchableOpacity>

            {teksStatusLokasi ? (
              <View style={styles.lokasiStatus}>
                <Text style={styles.lokasiStatusText}>{teksStatusLokasi}</Text>
                {statusLokasi === "izin_ditolak" ? (
                  /* Mengarahkan pengguna ke halaman pengaturan izin aplikasi di sistem OS */
                  <TouchableOpacity
                    accessibilityRole="button"
                    onPress={() => void Linking.openSettings().catch(() => {})}
                  >
                    <Text style={styles.lokasiTautan}>Buka pengaturan</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            ) : null}

            {/* Kolom radius jarak maksimal (1–250 m) supaya praktikan bisa presensi di dalam area lab */}
            <Text style={styles.label}>Radius presensi (meter)</Text>
            <TextInput
              style={styles.input}
              value={radius}
              onChangeText={setRadius}
              placeholder={`${RADIUS_MIN_METER} - ${RADIUS_MAKS_METER}`}
              keyboardType="decimal-pad"
            />
            <Text style={styles.hint}>
              Presensi sah bila perangkat berada dalam radius ini dari
              laboratorium (1–250 meter).
            </Text>

            {error ? <Text style={styles.error}>{error}</Text> : null}

            {/* Tombol simpan meneruskan input tervalidasi ke callback onSimpan */}
            <Pressable
              accessibilityRole="button"
              onPress={submit}
              disabled={memproses}
              style={({ pressed }) => [styles.submit, pressed && styles.pressed]}
            >
              <Text style={styles.submitText}>
                {memproses ? "Menyimpan..." : "Simpan"}
              </Text>
            </Pressable>
            {/* Tombol batal menutup modal form laboratorium */}
            <Pressable
              accessibilityRole="button"
              onPress={onBatal}
              disabled={memproses}
              style={({ pressed }) => [styles.cancel, pressed && styles.pressed]}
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
  overlay: { flex: 1, backgroundColor: warna.overlay },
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
  label: { color: warna.teksIsi, fontSize: 14, lineHeight: 22, fontWeight: "600", marginTop: 16 },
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
  lokasiBtn: {
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: warna.utama,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 14,
    paddingHorizontal: 12,
  },
  lokasiBtnText: { color: warna.utama, fontSize: 14, fontWeight: "700" },
  lokasiStatus: { marginTop: 8, gap: 4 },
  lokasiStatusText: { color: warna.teksRedup, fontSize: 13, lineHeight: 20 },
  lokasiTautan: { color: warna.utama, fontSize: 13, fontWeight: "700" },
  hint: { color: warna.teksRedup, fontSize: 13, lineHeight: 20, marginTop: 8 },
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
