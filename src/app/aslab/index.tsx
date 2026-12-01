// src/app/aslab/index.tsx
import { StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { warna } from "../../theme";

export default function DashboardAslabScreen() {
  return (
    <SafeAreaView style={styles.page}>
      <View style={styles.content}>
        <Text style={styles.title}>Dashboard Aslab</Text>
        <Text style={styles.subtitle}>Bagian ini akan dikerjakan oleh Rajib.</Text>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: warna.latar },
  content: { flex: 1, padding: 24, justifyContent: "center", alignItems: "center" },
  title: { fontSize: 24, fontWeight: "800", color: warna.teks },
  subtitle: { fontSize: 16, color: warna.teksRedup, marginTop: 8 },
});
