// src/components/aslab/KelolaKelasAslab.tsx
// Panel manajemen Kelas praktikum & penugasan Asprak/Praktikan oleh Aslab.
import { useRouter, type Href } from "expo-router";
import { useMemo, useState } from "react";
import { FlatList, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import {
  buatKelas,
  daftarAsprakKelas,
  hapusAsprakKelas,
  hapusKelas,
  hapusPeserta,
  perbaruiKelas,
  tambahAsprakKelas,
  tambahPeserta,
  useDaftarKelas,
} from "../../hooks/useKelas";
import { useDaftarAsprak, useDaftarPraktikan } from "../../hooks/usePeserta";
import { pesanError } from "../../lib/errors";
import { radius, warna } from "../../theme";
import type { Kelas } from "../../types";
import { FormKelas } from "../asisten/FormKelas";
import { KelolaPeserta } from "../asisten/KelolaPeserta";
import { KonfirmasiHapus } from "../asisten/KonfirmasiHapus";
import { Empty, ErrorBanner, Loading } from "../shared/StatusLayar";
import { KelolaAsprakKelas } from "./KelolaAsprakKelas";

type KelolaKelasAslabProps = {
  headerTop?: React.ReactNode;
};

export function KelolaKelasAslab({ headerTop }: KelolaKelasAslabProps) {
  const router = useRouter();
  const { kelas, mapKelas, loading, error } = useDaftarKelas({ semua: true });
  const { pengguna: daftarPraktikan } = useDaftarPraktikan();
  const { pengguna: daftarAsprak } = useDaftarAsprak();

  const [formTerbuka, setFormTerbuka] = useState(false);
  const [editKelas, setEditKelas] = useState<Kelas | null>(null);
  const [kelasDihapus, setKelasDihapus] = useState<Kelas | null>(null);
  const [kelasPesertaId, setKelasPesertaId] = useState<string | null>(null);
  const [kelasAsprakId, setKelasAsprakId] = useState<string | null>(null);
  const [memprosesHapus, setMemprosesHapus] = useState(false);
  const [errorHapus, setErrorHapus] = useState<string | null>(null);

  const mapAsprak = useMemo(() => {
    const map = new Map<string, string>();
    for (const u of daftarAsprak) {
      if (u.uid) map.set(u.uid, u.nama);
    }
    return map;
  }, [daftarAsprak]);

  const kelasPeserta = kelasPesertaId ? (mapKelas.get(kelasPesertaId) ?? null) : null;
  const kelasAsprak = kelasAsprakId ? (mapKelas.get(kelasAsprakId) ?? null) : null;

  const konfirmasiHapus = async () => {
    if (!kelasDihapus?.id) return;
    setMemprosesHapus(true);
    setErrorHapus(null);
    try {
      await hapusKelas(kelasDihapus.id);
      setKelasDihapus(null);
    } catch (err) {
      setKelasDihapus(null);
      setErrorHapus(pesanError(err));
    } finally {
      setMemprosesHapus(false);
    }
  };

  return (
    <>
      <FlatList
        data={kelas}
        keyExtractor={(item) => item.id ?? ""}
        contentContainerStyle={styles.content}
        ItemSeparatorComponent={() => <View style={styles.separator} />}
        ListHeaderComponent={
          <View style={styles.header}>
            {headerTop}
            <View style={styles.headingRow}>
              <Text accessibilityRole="header" style={styles.title}>
                Kelas praktikum
              </Text>
              <View style={styles.countBadge}>
                <Text style={styles.countText}>{kelas.length} kelas</Text>
              </View>
            </View>
            <Text style={styles.subtitle}>
              Buat kelas lalu tugaskan Asprak dan masukkan Praktikan secara manual atau lewat Bulk CSV.
            </Text>

            <View style={styles.topActions}>
              <TouchableOpacity
                style={styles.primaryBtn}
                onPress={() => {
                  setEditKelas(null);
                  setFormTerbuka(true);
                }}
              >
                <Text style={styles.primaryText}>Tambah kelas</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.secondaryBtn}
                onPress={() => router.push("/aslab/bulk" as Href)}
              >
                <Text style={styles.secondaryText}>Bulk insert CSV</Text>
              </TouchableOpacity>
            </View>

            {error ? <ErrorBanner message={error} /> : null}
            {errorHapus ? <ErrorBanner message={errorHapus} /> : null}
          </View>
        }
        renderItem={({ item }) => {
          const asprakUids = daftarAsprakKelas(item);
          const namaAsprak = asprakUids
            .map((uid) => mapAsprak.get(uid))
            .filter(Boolean);
          const teksAsprak =
            namaAsprak.length > 0
              ? namaAsprak.join(", ")
              : asprakUids.length > 0
                ? `${asprakUids.length} asprak`
                : "Belum ada asprak";

          return (
            <View style={styles.card}>
              <View style={styles.cardHeader}>
                <View style={styles.cardInfo}>
                  <Text style={styles.cardTitle}>
                    {item.nama} ({item.kode})
                  </Text>
                  <Text style={styles.cardMeta}>Asprak: {teksAsprak}</Text>
                  <Text style={styles.cardSub}>
                    {item.pesertaUids?.length ?? 0} praktikan terdaftar
                  </Text>
                </View>
              </View>

              <View style={styles.memberActions}>
                <TouchableOpacity
                  style={styles.memberBtn}
                  onPress={() => setKelasAsprakId(item.id ?? null)}
                >
                  <Text style={styles.memberBtnText} numberOfLines={1}>
                    Asprak ({asprakUids.length})
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.memberBtn}
                  onPress={() => setKelasPesertaId(item.id ?? null)}
                >
                  <Text style={styles.memberBtnText} numberOfLines={1}>
                    Praktikan ({item.pesertaUids?.length ?? 0})
                  </Text>
                </TouchableOpacity>
              </View>

              <View style={styles.cardActions}>
                <TouchableOpacity
                  style={styles.editBtn}
                  onPress={() => {
                    setEditKelas(item);
                    setFormTerbuka(true);
                  }}
                >
                  <Text style={styles.editText}>Ubah</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.deleteBtn}
                  onPress={() => setKelasDihapus(item)}
                >
                  <Text style={styles.deleteText}>Hapus</Text>
                </TouchableOpacity>
              </View>
            </View>
          );
        }}
        ListEmptyComponent={
          loading ? (
            <Loading label="Memuat daftar kelas..." />
          ) : (
            <Empty
              title="Belum ada kelas"
              description="Tambahkan kelas praktikum (mis. PPKC1) lalu tugaskan asprak dan masukkan praktikan."
            />
          )
        }
      />

      {formTerbuka ? (
        <FormKelas
          awal={editKelas}
          onBatal={() => setFormTerbuka(false)}
          onSimpan={(input) =>
            editKelas?.id ? perbaruiKelas(editKelas.id, input) : buatKelas(input)
          }
        />
      ) : null}

      {kelasAsprak?.id ? (
        <KelolaAsprakKelas
          visible
          kelas={kelasAsprak}
          daftarAsprak={daftarAsprak}
          onBatal={() => setKelasAsprakId(null)}
          onTambah={(uid) => tambahAsprakKelas(kelasAsprak.id!, uid)}
          onHapus={(uid) => hapusAsprakKelas(kelasAsprak.id!, uid)}
        />
      ) : null}

      {kelasPeserta?.id ? (
        <KelolaPeserta
          visible
          kelas={kelasPeserta}
          daftarPraktikan={daftarPraktikan}
          onBatal={() => setKelasPesertaId(null)}
          onTambah={(uid) => tambahPeserta(kelasPeserta.id!, uid)}
          onHapus={(uid) => hapusPeserta(kelasPeserta.id!, uid)}
        />
      ) : null}

      <KonfirmasiHapus
        visible={Boolean(kelasDihapus)}
        judul="Hapus kelas?"
        pesan={
          kelasDihapus
            ? `Kelas "${kelasDihapus.nama} (${kelasDihapus.kode})" beserta seluruh sesinya akan dihapus.`
            : ""
        }
        memproses={memprosesHapus}
        onBatal={() => setKelasDihapus(null)}
        onKonfirmasi={konfirmasiHapus}
      />
    </>
  );
}

const styles = StyleSheet.create({
  content: {
    flexGrow: 1,
    width: "100%",
    maxWidth: 640,
    alignSelf: "center",
    padding: 20,
    paddingBottom: 112,
  },
  header: { marginBottom: 20, gap: 12 },
  headingRow: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 10 },
  title: { color: warna.teks, fontSize: 28, lineHeight: 36, fontWeight: "800" },
  countBadge: {
    backgroundColor: warna.permukaan,
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: radius.pil,
  },
  countText: { color: warna.utama, fontSize: 12, fontWeight: "700" },
  subtitle: { color: warna.teksRedup, fontSize: 14, lineHeight: 21 },
  topActions: { flexDirection: "row", flexWrap: "wrap", gap: 10, marginTop: 4 },
  primaryBtn: {
    minHeight: 46,
    paddingHorizontal: 18,
    borderRadius: radius.pil,
    backgroundColor: warna.utama,
    alignItems: "center",
    justifyContent: "center",
  },
  primaryText: { color: warna.utamaTeks, fontSize: 14, fontWeight: "700" },
  secondaryBtn: {
    minHeight: 46,
    paddingHorizontal: 18,
    borderRadius: radius.pil,
    borderWidth: 1,
    borderColor: warna.garisKuat,
    backgroundColor: warna.kartu,
    alignItems: "center",
    justifyContent: "center",
  },
  secondaryText: { color: warna.utama, fontSize: 14, fontWeight: "700" },
  separator: { height: 14 },
  card: {
    backgroundColor: warna.kartuKaca,
    borderWidth: 1,
    borderColor: warna.garis,
    borderRadius: radius.kartu,
    padding: 20,
    gap: 12,
  },
  cardHeader: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 12 },
  cardInfo: { flex: 1, gap: 4 },
  cardTitle: { color: warna.teks, fontSize: 18, lineHeight: 26, fontWeight: "800" },
  cardMeta: { color: warna.teksIsi, fontSize: 13, lineHeight: 20, fontWeight: "600" },
  cardSub: { color: warna.teksRedup, fontSize: 13, lineHeight: 20 },
  memberActions: { flexDirection: "row", gap: 10 },
  memberBtn: {
    flex: 1,
    minHeight: 42,
    paddingHorizontal: 12,
    borderRadius: radius.pil,
    backgroundColor: warna.permukaan,
    alignItems: "center",
    justifyContent: "center",
  },
  memberBtnText: { color: warna.utama, fontSize: 13, fontWeight: "700", textAlign: "center" },
  cardActions: { flexDirection: "row", gap: 10 },
  editBtn: {
    flex: 1,
    minHeight: 42,
    paddingHorizontal: 12,
    borderRadius: radius.pil,
    borderWidth: 1,
    borderColor: warna.garis,
    backgroundColor: warna.kartu,
    alignItems: "center",
    justifyContent: "center",
  },
  editText: { color: warna.teksIsi, fontSize: 13, fontWeight: "700" },
  deleteBtn: {
    flex: 1,
    minHeight: 42,
    paddingHorizontal: 12,
    borderRadius: radius.pil,
    borderWidth: 1,
    borderColor: warna.errorGaris,
    backgroundColor: warna.errorLatar,
    alignItems: "center",
    justifyContent: "center",
  },
  deleteText: { color: warna.error, fontSize: 13, fontWeight: "700" },
});
