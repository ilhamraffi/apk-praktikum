// src/components/shared/DropdownFilterWaktu.tsx
// Dropdown berbasis modal untuk menyaring daftar jadwal praktikum berdasarkan rentang waktu (Semua / Hari ini / Minggu ini / Bulan ini).
// Dipakai bersama pada layar beranda/jadwal asisten dan praktikan, lalu mengembalikan kunci filter terpilih lewat callback `onUbah`.
import { useState } from "react";
import { Modal, Pressable, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { radius, warna } from "../../theme";
import type { FilterWaktu } from "../../utils/ringkasanSesi";

const OPSI_FILTER: { key: FilterWaktu; label: string }[] = [
  { key: "semua", label: "Semua jadwal" },
  { key: "hari", label: "Hari ini" },
  { key: "minggu", label: "Minggu ini" },
  { key: "bulan", label: "Bulan ini" },
];

// Merender tombol pemicu filter dan modal daftar opsi rentang waktu jadwal.
export function DropdownFilterWaktu({
  nilai,
  onUbah,
}: {
  nilai: FilterWaktu;
  onUbah: (baru: FilterWaktu) => void;
}) {
  const [terbuka, setTerbuka] = useState(false);
  const terpilih = OPSI_FILTER.find((o) => o.key === nilai) ?? OPSI_FILTER[0]!;

  return (
    <View style={styles.wrap}>
      {/* Tombol pemicu untuk membuka modal pilihan filter waktu */}
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel={`Filter jadwal: ${terpilih.label}`}
        activeOpacity={0.85}
        onPress={() => setTerbuka(true)}
        style={styles.trigger}
      >
        <Text style={styles.triggerLabel}>Filter:</Text>
        <Text style={styles.triggerValue}>{terpilih.label}</Text>
        <Text accessible={false} style={styles.triggerArrow}>▾</Text>
      </TouchableOpacity>

      {/* Modal overlay daftar opsi filter; memilih opsi akan memanggil `onUbah` lalu menutup modal */}
      <Modal
        visible={terbuka}
        transparent
        animationType="fade"
        onRequestClose={() => setTerbuka(false)}
      >
        <Pressable style={styles.overlay} onPress={() => setTerbuka(false)}>
          <View style={styles.menu}>
            <Text style={styles.menuTitle}>Tampilkan jadwal</Text>
            {OPSI_FILTER.map((opsi) => {
              const aktif = opsi.key === nilai;
              return (
                <TouchableOpacity
                  key={opsi.key}
                  accessibilityRole="button"
                  accessibilityState={{ selected: aktif }}
                  activeOpacity={0.8}
                  onPress={() => {
                    onUbah(opsi.key);
                    setTerbuka(false);
                  }}
                  style={[styles.menuItem, aktif && styles.menuItemActive]}
                >
                  <Text style={[styles.menuItemText, aktif && styles.menuItemTextActive]}>
                    {opsi.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    alignSelf: "flex-start",
  },
  trigger: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: 40,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: radius.pil,
    borderWidth: 1,
    borderColor: warna.garisKuat,
    backgroundColor: warna.kartuKaca,
  },
  triggerLabel: {
    color: warna.teksRedup,
    fontSize: 13,
    fontWeight: "600",
  },
  triggerValue: {
    color: warna.utama,
    fontSize: 13,
    fontWeight: "700",
  },
  triggerArrow: {
    color: warna.utama,
    fontSize: 13,
    marginLeft: 2,
  },
  overlay: {
    flex: 1,
    backgroundColor: warna.overlay,
    justifyContent: "center",
    alignItems: "center",
    padding: 24,
  },
  menu: {
    width: "100%",
    maxWidth: 320,
    backgroundColor: warna.kartu,
    borderRadius: 20,
    padding: 16,
    borderWidth: 1,
    borderColor: warna.garis,
    gap: 6,
  },
  menuTitle: {
    color: warna.teksRedup,
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 0.6,
    textTransform: "uppercase",
    paddingHorizontal: 8,
    paddingBottom: 6,
  },
  menuItem: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: 12,
    backgroundColor: warna.latar,
  },
  menuItemActive: {
    backgroundColor: warna.utama,
  },
  menuItemText: {
    color: warna.teks,
    fontSize: 14,
    fontWeight: "600",
  },
  menuItemTextActive: {
    color: warna.utamaTeks,
    fontWeight: "700",
  },
});
