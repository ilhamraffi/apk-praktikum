// src/components/shared/PilihJam.tsx
// Komponen time picker modal bottom-sheet dengan dua kolom gulir terpisah untuk Jam (00–23) dan Menit (kelipatan 5).
// Dipakai pada formulir jadwal/sesi asisten agar tidak berebut gesture scroll dengan ScrollView form,
// dan mengembalikan string waktu berformat "HH:MM" melalui callback `onChange`.
import { useState } from "react";
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from "react-native";
import { warna } from "../../theme";
import { parseJam } from "../../utils/waktuSesi";

// Helper memformat angka satuan menjadi string dua digit (mis. 5 -> "05").
const dua = (n: number) => String(n).padStart(2, "0");

const JAM = Array.from({ length: 24 }, (_, i) => dua(i)); // "00".."23"
const MENIT = Array.from({ length: 12 }, (_, i) => dua(i * 5)); // "00","05",..,"55"

const TINGGI_ITEM = 44;
const TAMPIL = 5; // jumlah baris terlihat (ganjil)
const PAD = ((TAMPIL - 1) / 2) * TINGGI_ITEM; // ruang atas/bawah agar item bisa di tengah

type Props = {
  value: string; // "HH:MM" atau string kosong
  onChange: (jam: string) => void;
  placeholder?: string;
};

// Subkomponen satu kolom pemilih gulir (Jam atau Menit) yang menyelaraskan indeks terpilih saat guliran berhenti.
function KolomGulir({
  data,
  index,
  label,
  onPilih,
}: {
  data: string[];
  index: number;
  label: string;
  onPilih: (i: number) => void;
}) {
  // Menghitung indeks item terdekat dari posisi scroll vertikal lalu melaporkannya lewat `onPilih`.
  const saatBerhentiGulir = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const i = Math.round(e.nativeEvent.contentOffset.y / TINGGI_ITEM);
    onPilih(Math.max(0, Math.min(data.length - 1, i)));
  };

  return (
    <View style={styles.kolomWrap}>
      <Text style={styles.judulKolom}>{label}</Text>
      <View style={styles.gulirWrap}>
        <ScrollView
          contentOffset={{ x: 0, y: index * TINGGI_ITEM }}
          snapToInterval={TINGGI_ITEM}
          decelerationRate="fast"
          showsVerticalScrollIndicator={false}
          onMomentumScrollEnd={saatBerhentiGulir}
          contentContainerStyle={{ paddingVertical: PAD }}
        >
          {data.map((item) => (
            <View key={item} style={styles.item}>
              <Text style={styles.itemTeks}>{item}</Text>
            </View>
          ))}
        </ScrollView>
        {/* Penanda pilihan di tengah */}
        <View pointerEvents="none" style={styles.indikator} />
      </View>
    </View>
  );
}

// Komponen utama kolom pilih jam beserta modal bottom-sheet pemilih Jam dan Menit.
export function PilihJam({ value, onChange, placeholder = "Pilih jam" }: Props) {
  const [terbuka, setTerbuka] = useState(false);
  const [jamIdx, setJamIdx] = useState(8); // default 08
  const [menitIdx, setMenitIdx] = useState(0);

  // Membuka modal sambil menyinkronkan posisi awal guliran jam & menit berdasarkan nilai `value` saat ini.
  const buka = () => {
    const p = parseJam(value);
    setJamIdx(p ? Math.max(0, Math.min(23, p.jam)) : 8);
    setMenitIdx(p ? Math.max(0, Math.min(11, Math.round(p.menit / 5))) : 0);
    setTerbuka(true);
  };

  // Mengirim nilai gabungan "HH:MM" ke komponen induk melalui `onChange`.
  const commit = (j: number, m: number) => onChange(`${JAM[j]}:${MENIT[m]}`);

  // Handler perubahan indeks jam dari KolomGulir.
  const pilihJam = (i: number) => {
    setJamIdx(i);
    commit(i, menitIdx);
  };

  // Handler perubahan indeks menit dari KolomGulir.
  const pilihMenit = (i: number) => {
    setMenitIdx(i);
    commit(jamIdx, i);
  };

  // Handler tombol Selesai: memastikan nilai terakhir tersimpan via `commit` lalu menutup modal.
  const selesai = () => {
    commit(jamIdx, menitIdx);
    setTerbuka(false);
  };

  return (
    <View style={styles.wrap}>
      {/* Kolom pemicu untuk membuka modal bottom-sheet pemilih jam */}
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel={value || placeholder}
        activeOpacity={0.85}
        onPress={buka}
        style={styles.kolom}
      >
        <Text style={value ? styles.teks : styles.placeholder}>
          {value || placeholder}
        </Text>
        <Text accessible={false} style={styles.ikon}>▾</Text>
      </TouchableOpacity>

      <Modal
        visible={terbuka}
        transparent
        animationType="slide"
        onRequestClose={() => setTerbuka(false)}
      >
        <View style={styles.overlay}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Tutup"
            style={styles.backdrop}
            onPress={() => setTerbuka(false)}
          />
          <View style={styles.sheet}>
            <Text accessibilityRole="header" style={styles.title}>
              Pilih jam
            </Text>

            <View style={styles.barisKolom}>
              <KolomGulir
                data={JAM}
                index={jamIdx}
                label="Jam"
                onPilih={pilihJam}
              />
              <KolomGulir
                data={MENIT}
                index={menitIdx}
                label="Menit"
                onPilih={pilihMenit}
              />
            </View>

            {/* Tombol Selesai untuk menerapkan jam terpilih dan menutup modal */}
            <TouchableOpacity
              accessibilityRole="button"
              activeOpacity={0.9}
              onPress={selesai}
              style={styles.tombolSelesai}
            >
              <Text style={styles.tombolSelesaiTeks}>Selesai</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginTop: 8 },
  kolom: {
    minHeight: 50,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    borderWidth: 1,
    borderColor: warna.garisKuat,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    backgroundColor: warna.inputLatar,
  },
  teks: { color: warna.teks, fontSize: 15 },
  placeholder: { color: warna.placeholder, fontSize: 15 },
  ikon: { fontSize: 16 },

  overlay: { flex: 1, justifyContent: "flex-end" },
  backdrop: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: warna.overlay,
  },
  sheet: {
    backgroundColor: warna.kartu,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    paddingBottom: 28,
  },
  title: { color: warna.teks, fontSize: 18, fontWeight: "700", marginBottom: 12 },

  barisKolom: { flexDirection: "row", gap: 12 },
  kolomWrap: { flex: 1 },
  judulKolom: {
    textAlign: "center",
    color: warna.teksRedup,
    fontSize: 12,
    fontWeight: "700",
    marginBottom: 6,
  },
  gulirWrap: {
    height: TAMPIL * TINGGI_ITEM,
    overflow: "hidden",
    borderRadius: 12,
    backgroundColor: warna.permukaanLembut,
  },
  item: {
    height: TINGGI_ITEM,
    alignItems: "center",
    justifyContent: "center",
  },
  itemTeks: { color: warna.teksIsi, fontSize: 17, fontWeight: "600" },
  indikator: {
    position: "absolute",
    top: PAD,
    left: 0,
    right: 0,
    height: TINGGI_ITEM,
    borderTopWidth: 1.5,
    borderBottomWidth: 1.5,
    borderColor: warna.utama,
    backgroundColor: "rgba(16, 44, 87, 0.06)",
  },

  tombolSelesai: {
    marginTop: 16,
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 12,
    backgroundColor: warna.utama,
  },
  tombolSelesaiTeks: { color: warna.utamaTeks, fontSize: 15, fontWeight: "700" },
});
