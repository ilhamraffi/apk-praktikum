// src/app/aslab/_layout.tsx
import { Tabs } from "expo-router";
import { BilahTab, type ItemTab } from "../../components/navigasi/BilahTab";

const ITEM: ItemTab[] = [
  { name: "index", label: "Dashboard", ikon: "beranda" },
  { name: "lab", label: "Lab", ikon: "peta" },
  { name: "bulk", label: "Bulk", ikon: "izin" },
  { name: "perpindahan", label: "Pindah", ikon: "riwayat" },
  { name: "profil", label: "Profil", ikon: "profil" },
];

export default function AslabLayout() {
  return (
    <Tabs
      backBehavior="history"
      screenOptions={{ headerShown: false }}
      tabBar={(props) => (
        <BilahTab
          {...props}
          item={ITEM}
          alias={{ "lab/[id]": "lab", "bulk/[jenis]": "bulk" }}
        />
      )}
    >
      <Tabs.Screen name="index" />
      <Tabs.Screen name="lab" />
      <Tabs.Screen name="bulk" />
      <Tabs.Screen name="perpindahan" />
      <Tabs.Screen name="profil" />
    </Tabs>
  );
}
