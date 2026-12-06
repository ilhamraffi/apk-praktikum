// src/components/navigasi/IkonTab.tsx
// Komponen penggambar ikon vektor sederhana untuk bilah tab menggunakan primitif View (kanvas 24x24, gaya garis 2px)
// agar tidak memerlukan dependensi paket ikon tambahan maupun build ulang native.
// Dipanggil oleh BilahTab.tsx untuk merender ikon setiap menu navigasi asisten dan praktikan.
import { StyleSheet, View } from "react-native";

export type NamaIkon = "beranda" | "kelas" | "izin" | "riwayat" | "denda" | "peta" | "profil";

type IkonTabProps = { nama: NamaIkon; warna: string; ukuran?: number };

// Merender bentuk ikon sesuai nama tab (`beranda`, `kelas`, `izin`, `riwayat`, `denda`, `peta`, `profil`) dengan skala proporsional.
export function IkonTab({ nama, warna, ukuran = 24 }: IkonTabProps) {
  const garis = { borderColor: warna };
  const isi = { backgroundColor: warna };

  return (
    <View
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      style={[styles.kanvas, { transform: [{ scale: ukuran / 24 }] }]}
    >
      {/* Pilih susunan bentuk View sesuai jenis ikon tab yang diminta */}
      {nama === "beranda" ? (
        <>
          <View style={[styles.atapKiri, isi]} />
          <View style={[styles.atapKanan, isi]} />
          <View style={[styles.badanRumah, garis]} />
          <View style={[styles.pintuRumah, garis]} />
        </>
      ) : null}

      {nama === "kelas" ? (
        <>
          <View style={[styles.buku, garis]} />
          <View style={[styles.jilidBuku, isi]} />
          <View style={[styles.barisBuku, isi, { top: 8 }]} />
          <View style={[styles.barisBuku, isi, { top: 13 }]} />
        </>
      ) : null}

      {nama === "izin" ? (
        <>
          <View style={[styles.dokumen, garis]} />
          <View style={[styles.baris, isi, { top: 8 }]} />
          <View style={[styles.baris, isi, { top: 13 }]} />
        </>
      ) : null}

      {nama === "riwayat" ? (
        <>
          <View style={[styles.jam, garis]} />
          <View style={[styles.jarumTegak, isi]} />
          <View style={[styles.jarumMendatar, isi]} />
        </>
      ) : null}

      {nama === "denda" ? (
        <>
          <View style={[styles.kartuBayar, garis]} />
          <View style={[styles.pitaKartu, isi]} />
          <View style={[styles.chipKartu, isi]} />
        </>
      ) : null}

      {nama === "peta" ? (
        <>
          <View style={[styles.petaLipatKiri, garis]} />
          <View style={[styles.petaLipatTengah, garis]} />
          <View style={[styles.petaLipatKanan, garis]} />
        </>
      ) : null}

      {nama === "profil" ? (
        <>
          <View style={[styles.kepala, garis]} />
          <View style={[styles.bahu, garis]} />
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  kanvas: { width: 24, height: 24 },
  // Rumah: dua bilah miring membentuk atap segitiga, badan rumah di bawah, dan pintu di tengah.
  atapKiri: {
    position: "absolute",
    left: 2,
    top: 7,
    width: 12,
    height: 2,
    borderRadius: 1,
    transform: [{ rotate: "-42deg" }],
  },
  atapKanan: {
    position: "absolute",
    left: 10,
    top: 7,
    width: 12,
    height: 2,
    borderRadius: 1,
    transform: [{ rotate: "42deg" }],
  },
  badanRumah: {
    position: "absolute",
    left: 5,
    top: 10,
    width: 14,
    height: 11,
    borderLeftWidth: 2,
    borderRightWidth: 2,
    borderBottomWidth: 2,
    borderBottomLeftRadius: 3,
    borderBottomRightRadius: 3,
  },
  pintuRumah: {
    position: "absolute",
    left: 10,
    top: 15,
    width: 4,
    height: 6,
    borderLeftWidth: 1.5,
    borderTopWidth: 1.5,
    borderRightWidth: 1.5,
    borderTopLeftRadius: 1,
    borderTopRightRadius: 1,
  },
  buku: {
    position: "absolute",
    left: 4,
    top: 2,
    width: 16,
    height: 20,
    borderWidth: 2,
    borderRadius: 3,
  },
  jilidBuku: { position: "absolute", left: 8, top: 4, width: 2, height: 16 },
  barisBuku: { position: "absolute", left: 12, width: 5, height: 2, borderRadius: 1 },
  dokumen: {
    position: "absolute",
    left: 4,
    top: 2,
    width: 16,
    height: 20,
    borderWidth: 2,
    borderRadius: 4,
  },
  baris: { position: "absolute", left: 8, width: 8, height: 2, borderRadius: 1 },
  jam: {
    position: "absolute",
    left: 2,
    top: 2,
    width: 20,
    height: 20,
    borderWidth: 2,
    borderRadius: 10,
  },
  jarumTegak: { position: "absolute", left: 11, top: 6, width: 2, height: 7, borderRadius: 1 },
  jarumMendatar: { position: "absolute", left: 11, top: 11, width: 5, height: 2, borderRadius: 1 },
  kartuBayar: {
    position: "absolute",
    left: 2,
    top: 5,
    width: 20,
    height: 14,
    borderWidth: 2,
    borderRadius: 4,
  },
  pitaKartu: {
    position: "absolute",
    left: 3,
    top: 9,
    width: 18,
    height: 2,
  },
  chipKartu: {
    position: "absolute",
    left: 6,
    top: 13.5,
    width: 5,
    height: 2,
    borderRadius: 1,
  },
  petaLipatKiri: {
    position: "absolute",
    left: 2,
    top: 4,
    width: 7,
    height: 16,
    borderWidth: 2,
    borderRightWidth: 1,
    borderTopLeftRadius: 3,
    borderBottomLeftRadius: 2,
    transform: [{ skewY: "-10deg" }],
  },
  petaLipatTengah: {
    position: "absolute",
    left: 8.5,
    top: 5,
    width: 7,
    height: 16,
    borderWidth: 2,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    transform: [{ skewY: "10deg" }],
  },
  petaLipatKanan: {
    position: "absolute",
    left: 15,
    top: 4,
    width: 7,
    height: 16,
    borderWidth: 2,
    borderLeftWidth: 1,
    borderTopRightRadius: 2,
    borderBottomRightRadius: 3,
    transform: [{ skewY: "-10deg" }],
  },
  kepala: {
    position: "absolute",
    left: 8,
    top: 2,
    width: 8,
    height: 8,
    borderWidth: 2,
    borderRadius: 4,
  },
  bahu: {
    position: "absolute",
    left: 4,
    top: 13,
    width: 16,
    height: 9,
    borderWidth: 2,
    borderBottomWidth: 0,
    borderTopLeftRadius: 8,
    borderTopRightRadius: 8,
  },
});