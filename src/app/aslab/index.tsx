import { useEffect, useMemo, useState } from "react";
import { FlatList, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { collection, onSnapshot, query } from "@react-native-firebase/firestore";
import { useAuth } from "../../context/AuthContext";
import { db } from "../../lib/firebase";
import { formatRupiah } from "../../lib/denda";
import { radius, warna } from "../../theme";
import type { Lab, Sesi, TagihanDenda } from "../../types";

type FilterWaktu = "hari" | "minggu" | "bulan";

export default function DashboardAslabScreen() {
  const { user, role } = useAuth();
  const [lab, setLab] = useState<Lab[]>([]);
  const [sesi, setSesi] = useState<Sesi[]>([]);
  const [fine, setFine] = useState<TagihanDenda[]>([]);
  const [praktikan, setPraktikan] = useState(0);
  const [filter, setFilter] = useState<FilterWaktu>("hari");

  useEffect(() => {
    if (role !== "ASLAB") return;
    const stops = [
      onSnapshot(query(collection(db, "labs")), (snap) =>
        setLab(snap.docs.map((d) => ({ ...d.data(), id: d.id }) as Lab))),
      onSnapshot(query(collection(db, "sessions")), (snap) =>
        setSesi(snap.docs.map((d) => ({ ...d.data(), id: d.id }) as Sesi))),
      onSnapshot(query(collection(db, "fines")), (snap) =>
        setFine(snap.docs.map((d) => ({ ...d.data(), id: d.id }) as TagihanDenda))),
      onSnapshot(query(collection(db, "users")), (snap) =>
        setPraktikan(snap.docs.filter((d) => d.data().role === "PRAKTIKAN").length)),
    ];
    return () => stops.forEach((stop) => stop());
  }, [role]);

  const batasWaktu = useMemo(() => {
    const now = new Date();
    if (filter === "hari") now.setHours(0, 0, 0, 0);
    if (filter === "minggu") now.setDate(now.getDate() - 7);
    if (filter === "bulan") now.setMonth(now.getMonth() - 1);
    return now.getTime();
  }, [filter]);

  const fineTampil = fine.filter((item) => {
    const value = item.dibuatPada as { toMillis?: () => number } | string | null;
    const millis =
      typeof value === "string" ? new Date(value).getTime()
        : value?.toMillis ? value.toMillis() : 0;
    return millis >= batasWaktu;
  });
  const totalLunas = fineTampil.filter((f) => f.status === "success").reduce((n, f) => n + f.nominal, 0);
  const totalPending = fineTampil.filter((f) => f.status === "pending").reduce((n, f) => n + f.nominal, 0);

  if (!user || role !== "ASLAB") {
    return <SafeAreaView style={styles.page}><View style={styles.empty}><Text style={styles.title}>Akses ditolak</Text></View></SafeAreaView>;
  }

  return (
    <SafeAreaView style={styles.page} edges={["top"]}>
      <FlatList
        data={lab}
        keyExtractor={(item) => item.id ?? item.nama}
        contentContainerStyle={styles.content}
        ListHeaderComponent={
          <View style={styles.header}>
            <Text style={styles.title}>Dashboard Aslab</Text>
            <View style={styles.stats}>
              <View style={styles.stat}><Text style={styles.statNumber}>{lab.length}</Text><Text style={styles.statLabel}>Laboratorium</Text></View>
              <View style={styles.stat}><Text style={styles.statNumber}>{praktikan}</Text><Text style={styles.statLabel}>Praktikan</Text></View>
              <View style={styles.stat}><Text style={styles.statNumber}>{sesi.filter((s) => s.status === "DIBUKA").length}</Text><Text style={styles.statLabel}>Sesi aktif</Text></View>
            </View>
            <View style={styles.stats}>
              <View style={styles.stat}><Text style={styles.statNumber}>{formatRupiah(totalPending)}</Text><Text style={styles.statLabel}>Denda pending</Text></View>
              <View style={styles.stat}><Text style={styles.statNumber}>{formatRupiah(totalLunas)}</Text><Text style={styles.statLabel}>Denda lunas</Text></View>
            </View>
            <View style={styles.filters}>
              {(["hari", "minggu", "bulan"] as FilterWaktu[]).map((item) => (
                <TouchableOpacity key={item} onPress={() => setFilter(item)} style={[styles.filter, filter === item && styles.filterActive]}>
                  <Text style={[styles.filterText, filter === item && styles.filterTextActive]}>{item}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        }
        renderItem={({ item }) => {
          const aktif = sesi.filter((s) => s.labId === item.id && s.status === "DIBUKA").length;
          return (
            <View style={styles.card}>
              <Text style={styles.cardTitle}>{item.nama}</Text>
              <Text style={styles.cardText}>{item.gedung || "Lokasi belum diisi"} · radius {item.radiusMeter} m</Text>
              <Text style={styles.cardText}>Grace period {item.gracePeriodMenit ?? 15} menit · denda {formatRupiah(item.nominalDenda ?? 5000)}</Text>
              <Text style={[styles.status, aktif > 0 ? styles.active : null]}>{aktif > 0 ? "Sedang berlangsung" : "Tidak ada sesi aktif"}</Text>
            </View>
          );
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: warna.latar },
  content: { width: "100%", maxWidth: 640, alignSelf: "center", padding: 20, paddingBottom: 120 },
  empty: { flex: 1, alignItems: "center", justifyContent: "center" },
  header: { marginBottom: 18, gap: 12 },
  title: { color: warna.teks, fontSize: 28, fontWeight: "800" },
  stats: { flexDirection: "row", gap: 8 },
  stat: { flex: 1, minHeight: 92, justifyContent: "center", borderRadius: radius.kartu, borderWidth: 1, borderColor: warna.garis, backgroundColor: warna.kartuKaca, padding: 12 },
  statNumber: { color: warna.utama, fontSize: 18, fontWeight: "800" },
  statLabel: { color: warna.teksRedup, fontSize: 12, marginTop: 5 },
  filters: { flexDirection: "row", gap: 8 },
  filter: { flex: 1, height: 42, borderRadius: radius.pil, borderWidth: 1, borderColor: warna.garis, alignItems: "center", justifyContent: "center" },
  filterActive: { backgroundColor: warna.utama, borderColor: warna.utama },
  filterText: { color: warna.utama, fontWeight: "700" },
  filterTextActive: { color: warna.utamaTeks },
  card: { marginBottom: 12, borderRadius: radius.kartu, borderWidth: 1, borderColor: warna.garis, backgroundColor: warna.kartuKaca, padding: 16, gap: 5 },
  cardTitle: { color: warna.teks, fontSize: 17, fontWeight: "800" },
  cardText: { color: warna.teksRedup, fontSize: 13 },
  status: { color: warna.teksRedup, marginTop: 5, fontWeight: "700" },
  active: { color: warna.suksesTeks },
});
