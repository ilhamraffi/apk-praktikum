// src/components/shared/DropdownPilihan.tsx
// Komponen dropdown serbaguna bergaya HadirLab (tanpa paket native tambahan).
import { useState } from "react";
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { radius, warna } from "../../theme";

export interface OpsiDropdown {
  value: string;
  label: string;
  disabled?: boolean;
}

interface DropdownPilihanProps {
  nilai: string;
  opsi: readonly OpsiDropdown[];
  placeholder?: string;
  onPilih: (value: string) => void;
  accessibilityLabel?: string;
}

export function DropdownPilihan({
  nilai,
  opsi,
  placeholder = "Pilih opsi",
  onPilih,
  accessibilityLabel,
}: DropdownPilihanProps) {
  const [terbuka, setTerbuka] = useState(false);
  const terpilih = opsi.find((item) => item.value === nilai);

  return (
    <View style={styles.wrap}>
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel ?? terpilih?.label ?? placeholder}
        accessibilityState={{ expanded: terbuka }}
        activeOpacity={0.85}
        onPress={() => setTerbuka((prev) => !prev)}
        style={[styles.trigger, terbuka && styles.triggerActive]}
      >
        <Text
          numberOfLines={1}
          style={terpilih ? styles.valueText : styles.placeholderText}
        >
          {terpilih ? terpilih.label : placeholder}
        </Text>
        <Text accessible={false} style={styles.arrow}>
          {terbuka ? "▴" : "▾"}
        </Text>
      </TouchableOpacity>

      {terbuka ? (
        <View style={styles.listBox}>
          <ScrollView
            nestedScrollEnabled
            keyboardShouldPersistTaps="handled"
            style={styles.listScroll}
          >
            {opsi.map((item) => {
              const aktif = item.value === nilai;
              return (
                <TouchableOpacity
                  key={item.value}
                  disabled={item.disabled}
                  accessibilityRole="button"
                  accessibilityState={{
                    selected: aktif,
                    disabled: Boolean(item.disabled),
                  }}
                  activeOpacity={0.8}
                  onPress={() => {
                    onPilih(item.value);
                    setTerbuka(false);
                  }}
                  style={[
                    styles.item,
                    aktif && styles.itemActive,
                    item.disabled && styles.itemDisabled,
                  ]}
                >
                  <Text
                    style={[
                      styles.itemText,
                      aktif && styles.itemTextActive,
                      item.disabled && styles.itemTextDisabled,
                    ]}
                  >
                    {item.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 6 },
  trigger: {
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    paddingHorizontal: 14,
    borderRadius: radius.kecil,
    borderWidth: 1,
    borderColor: warna.garisKuat,
    backgroundColor: warna.kartu,
  },
  triggerActive: {
    borderColor: warna.utama,
  },
  valueText: {
    flex: 1,
    color: warna.teks,
    fontSize: 15,
    fontWeight: "600",
  },
  placeholderText: {
    flex: 1,
    color: warna.placeholder,
    fontSize: 15,
  },
  arrow: {
    color: warna.utama,
    fontSize: 14,
    fontWeight: "700",
  },
  listBox: {
    borderRadius: radius.kecil,
    borderWidth: 1,
    borderColor: warna.garisKuat,
    backgroundColor: warna.kartu,
    overflow: "hidden",
  },
  listScroll: {
    maxHeight: 220,
  },
  item: {
    minHeight: 44,
    paddingHorizontal: 14,
    paddingVertical: 10,
    justifyContent: "center",
    borderBottomWidth: 1,
    borderBottomColor: warna.permukaanLembut,
  },
  itemActive: {
    backgroundColor: warna.utama,
  },
  itemDisabled: {
    opacity: 0.4,
  },
  itemText: {
    color: warna.teks,
    fontSize: 14,
    fontWeight: "600",
  },
  itemTextActive: {
    color: warna.utamaTeks,
    fontWeight: "700",
  },
  itemTextDisabled: {
    color: warna.teksRedup,
  },
});
