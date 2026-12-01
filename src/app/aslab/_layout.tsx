import { Tabs } from "expo-router";
import { BilahTab, type ItemTab } from "../../components/navigasi/BilahTab";

const ITEM: ItemTab[] = [
  { name: "index", label: "Dashboard", ikon: "beranda" },
  { name: "lab", label: "Laboratorium", ikon: "kelas" },
  { name: "bulk", label: "Bulk", ikon: "riwayat" },
  { name: "perpindahan", label: "Pindah lab", ikon: "kelas" },
  { name: "profil", label: "Profil", ikon: "profil" },
];

export default function AslabLayout() {
  return (
    <Tabs
      backBehavior="history"
      screenOptions={{ headerShown: false }}
      tabBar={(props) => <BilahTab {...props} item={ITEM} />}
    >
      <Tabs.Screen name="index" />
      <Tabs.Screen name="lab" />
      <Tabs.Screen name="bulk" />
      <Tabs.Screen name="perpindahan" />
      <Tabs.Screen name="profil" />
    </Tabs>
  );
}
