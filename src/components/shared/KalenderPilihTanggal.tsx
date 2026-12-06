// src/components/shared/KalenderPilihTanggal.tsx
// Komponen pemilih tanggal berbentuk kalender dropdown inline dengan keluaran format "DD-MM-YYYY".
// Dipakai pada formulir pembuatan/edit sesi praktikum dan meneruskan tanggal terpilih ke komponen induk melalui callback `onChange`.
import { useState } from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { radius, warna } from "../../theme";
import { formatTanggalPanjang, parseTanggal } from "../../utils/waktuSesi";

const NAMA_HARI = ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"];
const NAMA_BULAN = [
  "Januari", "Februari", "Maret", "April", "Mei", "Juni",
  "Juli", "Agustus", "September", "Oktober", "November", "Desember",
];

type Props = {
  value: string; // "DD-MM-YYYY" atau string kosong
  onChange: (tanggal: string) => void;
  placeholder?: string;
};

// Merender kolom pemicu tanggal dan panel kalender bulanan untuk memilih hari.
export function KalenderPilihTanggal({ value, onChange, placeholder = "Pilih tanggal" }: Props) {
  const [terbuka, setTerbuka] = useState(false);

  // Bulan yang sedang ditampilkan. Awali dari tanggal terpilih (jika ada) atau hari ini.
  const [acuanBulan, setAcuanBulan] = useState(() => {
    const t = parseTanggal(value);
    const sekarang = new Date();
    return new Date(
      t?.tahun ?? sekarang.getFullYear(),
      t ? t.bulan - 1 : sekarang.getMonth(),
      1,
    );
  });

  const terpilih = parseTanggal(value);
  const tahun = acuanBulan.getFullYear();
  const bulan = acuanBulan.getMonth();
  const hariPertama = new Date(tahun, bulan, 1).getDay();
  const jumlahHari = new Date(tahun, bulan + 1, 0).getDate();

  // Menggeser bulan yang ditampilkan pada kalender mundur (-1) atau maju (+1).
  const geserBulan = (delta: number) => {
    setAcuanBulan((prev) => new Date(prev.getFullYear(), prev.getMonth() + delta, 1));
  };

  // Handler saat hari dipilih: memformat tanggal ke "DD-MM-YYYY", mengirim lewat `onChange`, lalu menutup kalender.
  const pilihHari = (hari: number) => {
    const d = new Date(tahun, bulan, hari);
    const dd = String(d.getDate()).padStart(2, "0");
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    onChange(`${dd}-${mm}-${d.getFullYear()}`);
    setTerbuka(false);
  };

  const tampilan = terpilih ? formatTanggalPanjang(new Date(terpilih.tahun, terpilih.bulan - 1, terpilih.hari)) : null;

  // Sel kalender: slot kosong di awal bulan, lalu hari 1..jumlahHari.
  const sel: (number | null)[] = [
    ...Array.from({ length: hariPertama }, () => null),
    ...Array.from({ length: jumlahHari }, (_, i) => i + 1),
  ];

  return (
    <View style={styles.wrap}>
      {/* Kolom pemicu untuk membuka atau menutup kalender dropdown inline */}
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel={tampilan ?? placeholder}
        activeOpacity={0.85}
        onPress={() => setTerbuka((v) => !v)}
        style={[styles.kolom, terbuka && styles.kolomAktif]}
      >
        <Text style={tampilan ? styles.teks : styles.placeholder}>
          {tampilan ?? placeholder}
        </Text>
        <Text accessible={false} style={styles.ikon}>{terbuka ? "▴" : "▾"}</Text>
      </TouchableOpacity>

      {/* Panel kalender bulanan berisi navigasi bulan dan grid pemilihan tanggal */}
      {terbuka ? (
        <View style={styles.kalender}>
          <View style={styles.kepala}>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Bulan sebelumnya"
              onPress={() => geserBulan(-1)}
              style={styles.navBtn}
            >
              <Text style={styles.navTeks}>‹</Text>
            </TouchableOpacity>
            <Text style={styles.judulBulan}>
              {NAMA_BULAN[bulan]} {tahun}
            </Text>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Bulan berikutnya"
              onPress={() => geserBulan(1)}
              style={styles.navBtn}
            >
              <Text style={styles.navTeks}>›</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.barisHari}>
            {NAMA_HARI.map((h) => (
              <Text key={h} style={styles.namaHari}>{h}</Text>
            ))}
          </View>

          <View style={styles.grid}>
            {sel.map((hari, idx) => {
              if (hari == null) {
                return <View key={`kosong-${idx}`} style={styles.sel} />;
              }
              const aktif =
                terpilih?.hari === hari &&
                terpilih?.bulan === bulan + 1 &&
                terpilih?.tahun === tahun;
              return (
                <TouchableOpacity
                  key={hari}
                  accessibilityRole="button"
                  accessibilityState={{ selected: aktif }}
                  onPress={() => pilihHari(hari)}
                  style={[styles.sel, aktif && styles.selAktif]}
                >
                  <Text style={[styles.selTeks, aktif && styles.selTeksAktif]}>{hari}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>
      ) : null}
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
  kolomAktif: { borderColor: warna.utama, borderWidth: 1.5 },
  teks: { color: warna.teks, fontSize: 15 },
  placeholder: { color: warna.placeholder, fontSize: 15 },
  ikon: { fontSize: 16 },
  kalender: {
    marginTop: 8,
    borderWidth: 1,
    borderColor: warna.garisKuat,
    borderRadius: 16,
    padding: 12,
    backgroundColor: warna.kartu,
  },
  kepala: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 8,
  },
  navBtn: {
    width: 36,
    height: 36,
    borderRadius: radius.pil,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: warna.permukaanLembut,
  },
  navTeks: { color: warna.utama, fontSize: 22, lineHeight: 24 },
  judulBulan: { color: warna.teks, fontSize: 15, fontWeight: "800" },
  barisHari: { flexDirection: "row" },
  namaHari: {
    flex: 1,
    textAlign: "center",
    color: warna.teksRedup,
    fontSize: 12,
    fontWeight: "700",
    paddingVertical: 6,
  },
  grid: { flexDirection: "row", flexWrap: "wrap" },
  sel: {
    width: `${100 / 7}%`,
    aspectRatio: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  selAktif: {
    backgroundColor: warna.utama,
    borderRadius: 999,
  },
  selTeks: { color: warna.teksIsi, fontSize: 14 },
  selTeksAktif: { color: warna.utamaTeks, fontWeight: "800" },
});
