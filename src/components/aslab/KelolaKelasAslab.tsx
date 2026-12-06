// src/components/aslab/KelolaKelasAslab.tsx
// Panel manajemen Kelas praktikum & penugasan Asprak/Praktikan oleh Aslab.
// Dipasang pada layar manajemen Aslab (`app/aslab/kelola.tsx`), membaca/menulis
// koleksi Firestore `classes` dan `users` lewat `hooks/useKelas.ts` & `usePeserta.ts`,
// membuka modal FormKelas/KelolaAsprakKelas/KelolaPeserta/KonfirmasiHapus, serta
// menavigasi ke `/aslab/bulk` untuk fitur impor peserta Bulk CSV.
import { useRouter, type Href } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { FlatList, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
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
  kataKunci?: string;
  onResetCari?: () => void;
  onJumlahBerubah?: (ringkasan: { tampil: number; total: number }) => void;
};

// Komponen daftar kelas Aslab lengkap dengan filter pencarian, CRUD kelas, dan kelola anggota.
export function KelolaKelasAslab({
  kataKunci = "",
  onResetCari,
  onJumlahBerubah,
}: KelolaKelasAslabProps) {
  const insets = useSafeAreaInsets();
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

  const kueriBersih = kataKunci.trim().toLowerCase();

  const kelasTampil = useMemo(() => {
    if (!kueriBersih) return kelas;
    return kelas.filter((item) => {
      const namaAsprak = daftarAsprakKelas(item)
        .map((uid) => mapAsprak.get(uid) ?? "")
        .join(" ");
      const teks = `${item.nama} ${item.kode} ${namaAsprak}`.toLowerCase();
      return teks.includes(kueriBersih);
    });
  }, [kelas, kueriBersih, mapAsprak]);

  // Melaporkan jumlah kelas yang tampil dan total kelas ke layar induk untuk badge/counter tab.
  useEffect(() => {
    onJumlahBerubah?.({ tampil: kelasTampil.length, total: kelas.length });
  }, [kelasTampil.length, kelas.length, onJumlahBerubah]);

  const kelasPeserta = kelasPesertaId ? (mapKelas.get(kelasPesertaId) ?? null) : null;
  const kelasAsprak = kelasAsprakId ? (mapKelas.get(kelasAsprakId) ?? null) : null;

  // Menghapus dokumen kelas (beserta seluruh sesinya) di Firestore setelah dikonfirmasi.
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
        data={kelasTampil}
        keyExtractor={(item) => item.id ?? ""}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[
          styles.content,
          { paddingBottom: Math.max(insets.bottom, 16) + 116 },
        ]}
        ItemSeparatorComponent={() => <View style={styles.separator} />}
        ListHeaderComponent={
          <View style={styles.header}>
            <Text style={styles.subtitle}>
              Buat kelas lalu tugaskan Asprak dan masukkan Praktikan secara manual atau lewat Bulk CSV.
            </Text>

            <View style={styles.topActions}>
              {/* Membuka modal FormKelas dalam mode tambah kelas baru */}
              <TouchableOpacity
                style={styles.primaryBtn}
                onPress={() => {
                  setEditKelas(null);
                  setFormTerbuka(true);
                }}
              >
                <Text style={styles.primaryText}>Tambah kelas</Text>
              </TouchableOpacity>
              {/* Navigasi ke layar `/aslab/bulk` untuk impor massal peserta lewat file CSV */}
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
                {/* Membuka modal KelolaAsprakKelas untuk kelas ini */}
                <TouchableOpacity
                  style={styles.memberBtn}
                  onPress={() => setKelasAsprakId(item.id ?? null)}
                >
                  <Text style={styles.memberBtnText} numberOfLines={1}>
                    Asprak ({asprakUids.length})
                  </Text>
                </TouchableOpacity>
                {/* Membuka modal KelolaPeserta untuk mengatur praktikan di kelas ini */}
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
                {/* Membuka modal FormKelas dalam mode ubah data kelas */}
                <TouchableOpacity
                  style={styles.editBtn}
                  onPress={() => {
                    setEditKelas(item);
                    setFormTerbuka(true);
                  }}
                >
                  <Text style={styles.editText}>Ubah</Text>
                </TouchableOpacity>
                {/* Memicu dialog KonfirmasiHapus untuk menghapus kelas */}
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
          ) : kueriBersih ? (
            <View style={styles.emptyBox}>
              <Text style={styles.emptyTitle}>Kelas tidak ditemukan</Text>
              <Text style={styles.emptyDesc}>
                Tidak ada kelas praktikum yang cocok dengan “{kataKunci.trim()}”.
              </Text>
              {onResetCari ? (
                <TouchableOpacity
                  accessibilityRole="button"
                  onPress={onResetCari}
                  style={styles.emptyActionBtn}
                >
                  <Text style={styles.emptyActionText}>Reset pencarian</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          ) : (
            <Empty
              title="Belum ada kelas"
              description="Tambahkan kelas praktikum (mis. PPKC1) lalu tugaskan asprak dan masukkan praktikan."
            />
          )
        }
      />

      {/* Modal tambah/ubah kelas (menulis ke Firestore `classes`) */}
      {formTerbuka ? (
        <FormKelas
          awal={editKelas}
          onBatal={() => setFormTerbuka(false)}
          onSimpan={(input) =>
            editKelas?.id ? perbaruiKelas(editKelas.id, input) : buatKelas(input)
          }
        />
      ) : null}

      {/* Modal kelola penugasan Asprak untuk kelas terpilih */}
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

      {/* Modal kelola peserta praktikan untuk kelas terpilih */}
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

      {/* Dialog konfirmasi sebelum menghapus kelas dan seluruh sesinya */}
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
    paddingHorizontal: 20,
    paddingTop: 16,
  },
  header: { marginBottom: 16, gap: 12 },
  subtitle: { color: warna.teksRedup, fontSize: 14, lineHeight: 21 },
  topActions: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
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
  emptyBox: {
    backgroundColor: warna.kartuKaca,
    borderWidth: 1,
    borderColor: warna.garis,
    borderRadius: radius.kartu,
    padding: 24,
    alignItems: "center",
    gap: 8,
  },
  emptyTitle: {
    color: warna.teks,
    fontSize: 16,
    fontWeight: "800",
    textAlign: "center",
  },
  emptyDesc: {
    color: warna.teksRedup,
    fontSize: 13,
    lineHeight: 20,
    textAlign: "center",
  },
  emptyActionBtn: {
    marginTop: 6,
    minHeight: 40,
    paddingHorizontal: 18,
    borderRadius: radius.pil,
    backgroundColor: warna.utama,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyActionText: {
    color: warna.utamaTeks,
    fontSize: 13,
    fontWeight: "700",
  },
});
