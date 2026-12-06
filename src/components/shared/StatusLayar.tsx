// src/components/shared/StatusLayar.tsx
// Kumpulan komponen indikator status layar bersama: `Loading`, `Empty`, dan `ErrorBanner`.
// Dipakai ulang di seluruh layar asisten dan praktikan untuk menampilkan kondisi pemuatan data, daftar kosong, atau pesan galat.
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { warna } from "../../theme";

// Menampilkan indikator pemuatan (spinner) beserta teks status di tengah area konten.
export function Loading({ label = "Memuat data..." }: { label?: string }) {
  return (
    <View style={styles.center}>
      <ActivityIndicator size="large" color={warna.utama} />
      <Text style={styles.text}>{label}</Text>
    </View>
  );
}

// Menampilkan kartu keadaan kosong dengan judul dan deskripsi opsional ketika tidak ada data.
export function Empty({
  title,
  description,
}: {
  title: string;
  description?: string;
}) {
  return (
    <View style={styles.card}>
      <Text accessibilityRole="header" style={styles.title}>
        {title}
      </Text>
      {description ? <Text style={styles.text}>{description}</Text> : null}
    </View>
  );
}

// Menampilkan banner peringatan kesalahan dengan peran aksesibilitas alert.
export function ErrorBanner({ message }: { message: string }) {
  return (
    <View accessibilityRole="alert" style={styles.errorCard}>
      <Text style={styles.errorTitle}>Terjadi kesalahan</Text>
      <Text style={styles.text}>{message}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  center: {
    paddingVertical: 40,
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
  },
  card: {
    backgroundColor: warna.kartu,
    borderWidth: 1,
    borderColor: warna.garis,
    borderRadius: 20,
    padding: 24,
    gap: 10,
  },
  title: { color: warna.teks, fontSize: 18, lineHeight: 26, fontWeight: "700" },
  text: { color: warna.teksRedup, fontSize: 15, lineHeight: 24 },
  errorCard: {
    backgroundColor: warna.errorLatar,
    borderWidth: 1,
    borderColor: warna.errorGaris,
    borderRadius: 16,
    padding: 16,
    gap: 6,
  },
  errorTitle: { color: warna.error, fontSize: 15, lineHeight: 22, fontWeight: "700" },
});