// src/components/aslab/KelolaSesiAslab.tsx
// Panel manajemen Sesi praktikum (tunggal maupun seri pertemuan berulang) oleh Aslab.
// Dipasang pada layar manajemen Aslab (`app/aslab/kelola.tsx`), membaca/menulis
// koleksi Firestore `sessions`, `classes`, dan `labs` melalui `hooks/useSesi.ts`,
// `useKelas.ts`, dan `useLab.ts`, serta memakai modal `FormSesi` dan `KonfirmasiHapus`.
import { useEffect, useMemo, useState } from "react";
import { FlatList, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useDaftarKelas } from "../../hooks/useKelas";
import { useDaftarLab } from "../../hooks/useLab";
import {
  buatSesi,
  hapusSeriSesi,
  hapusSesi,
  perbaruiSeriSesi,
  perbaruiSesi,
  useDaftarSesi,
} from "../../hooks/useSesi";
import { pesanError } from "../../lib/errors";
import { radius, warna } from "../../theme";
import type { Sesi } from "../../types";
import { teksWaktuSesi } from "../../utils/waktuSesi";
import { FormSesi } from "../asisten/FormSesi";
import { KonfirmasiHapus } from "../asisten/KonfirmasiHapus";
import { StatusSesi } from "../asisten/StatusSesi";
import { Empty, ErrorBanner, Loading } from "../shared/StatusLayar";

interface GrupSesi {
  key: string;
  seriId: string | null;
  utama: Sesi;
  daftar: Sesi[];
}

// Mengelompokkan sesi yang memiliki seriId sama ke satu kartu grup dan mengurutkannya per pertemuanKe.
function kelompokkanSesi(daftarSesi: Sesi[]): GrupSesi[] {
  const hasil: GrupSesi[] = [];
  const indeksSeri = new Map<string, number>();

  for (const s of daftarSesi) {
    if (s.seriId) {
      const idx = indeksSeri.get(s.seriId);
      if (idx !== undefined) {
        hasil[idx]!.daftar.push(s);
      } else {
        indeksSeri.set(s.seriId, hasil.length);
        hasil.push({
          key: `seri-${s.seriId}`,
          seriId: s.seriId,
          utama: s,
          daftar: [s],
        });
      }
    } else {
      hasil.push({
        key: `sesi-${s.id ?? hasil.length}`,
        seriId: null,
        utama: s,
        daftar: [s],
      });
    }
  }

  for (const grup of hasil) {
    if (grup.daftar.length > 1) {
      grup.daftar.sort((a, b) => (a.pertemuanKe ?? 0) - (b.pertemuanKe ?? 0));
      grup.utama = grup.daftar[0]!;
    }
  }

  return hasil;
}

type KelolaSesiAslabProps = {
  kataKunci?: string;
  onResetCari?: () => void;
  onJumlahBerubah?: (ringkasan: { tampil: number; total: number }) => void;
};

// Komponen daftar jadwal sesi Aslab dengan pencarian, grup seri yang dapat diperluas, dan CRUD sesi.
export function KelolaSesiAslab({
  kataKunci = "",
  onResetCari,
  onJumlahBerubah,
}: KelolaSesiAslabProps) {
  const insets = useSafeAreaInsets();
  const { kelas, mapKelas, loading: loadingKelas } = useDaftarKelas({ semua: true });
  const { sesi, loading: loadingSesi, error: errorSesi } = useDaftarSesi(undefined, {
    semua: true,
  });
  const { mapLab } = useDaftarLab();

  const [formSesiTerbuka, setFormSesiTerbuka] = useState(false);
  const [editTargetSesi, setEditTargetSesi] = useState<
    | { mode: "seri"; grup: GrupSesi }
    | { mode: "satuan"; sesi: Sesi }
    | null
  >(null);
  const [hapusTargetSesi, setHapusTargetSesi] = useState<
    | { mode: "seri"; grup: GrupSesi }
    | { mode: "satuan"; sesi: Sesi }
    | null
  >(null);
  const [seriTerbuka, setSeriTerbuka] = useState<Record<string, boolean>>({});
  const [memprosesHapus, setMemprosesHapus] = useState(false);
  const [errorHapus, setErrorHapus] = useState<string | null>(null);

  const daftarGrupSesi = useMemo(() => kelompokkanSesi(sesi), [sesi]);
  const kueriBersih = kataKunci.trim().toLowerCase();

  const daftarGrupTampil = useMemo(() => {
    if (!kueriBersih) return daftarGrupSesi;
    return daftarGrupSesi.filter((grup) => {
      const k = mapKelas.get(grup.utama.classId);
      const infoKelas = k ? `${k.nama} ${k.kode}` : "";
      const detailPertemuan = grup.daftar
        .map((s) => `${s.namaPraktikum ?? ""} ${s.modul ?? ""} ${s.ruangan ?? ""}`)
        .join(" ");
      const teks = `${infoKelas} ${detailPertemuan}`.toLowerCase();
      return teks.includes(kueriBersih);
    });
  }, [daftarGrupSesi, kueriBersih, mapKelas]);

  const jumlahPertemuanTampil = useMemo(
    () => daftarGrupTampil.reduce((total, grup) => total + grup.daftar.length, 0),
    [daftarGrupTampil],
  );

  // Melaporkan jumlah pertemuan tampil dan total sesi ke layar induk untuk indikator tab.
  useEffect(() => {
    onJumlahBerubah?.({ tampil: jumlahPertemuanTampil, total: sesi.length });
  }, [jumlahPertemuanTampil, sesi.length, onJumlahBerubah]);

  // Membuka atau menutup daftar rincian pertemuan dalam satu seri sesi.
  const toggleSeriTerbuka = (key: string) => {
    setSeriTerbuka((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  // Mengambil label "Nama (Kode)" kelas dari peta kelas berdasarkan classId.
  const labelKelas = (classId: string) => {
    const k = mapKelas.get(classId);
    return k ? `${k.nama} (${k.kode})` : "Kelas praktikum";
  };

  // Menghapus sesi satuan atau seluruh seri sesi dari Firestore (`sessions`) setelah konfirmasi.
  const konfirmasiHapusSesi = async () => {
    if (!hapusTargetSesi) return;
    setMemprosesHapus(true);
    setErrorHapus(null);
    try {
      if (
        hapusTargetSesi.mode === "seri" &&
        hapusTargetSesi.grup.seriId &&
        hapusTargetSesi.grup.daftar.length > 1
      ) {
        await hapusSeriSesi(hapusTargetSesi.grup.seriId);
      } else if (hapusTargetSesi.mode === "seri" && hapusTargetSesi.grup.utama.id) {
        await hapusSesi(hapusTargetSesi.grup.utama.id);
      } else if (hapusTargetSesi.mode === "satuan" && hapusTargetSesi.sesi.id) {
        await hapusSesi(hapusTargetSesi.sesi.id);
      }
      setHapusTargetSesi(null);
    } catch (err) {
      setHapusTargetSesi(null);
      setErrorHapus(pesanError(err));
    } finally {
      setMemprosesHapus(false);
    }
  };

  return (
    <>
      <FlatList
        data={daftarGrupTampil}
        keyExtractor={(item) => item.key}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[
          styles.content,
          { paddingBottom: Math.max(insets.bottom, 16) + 116 },
        ]}
        ItemSeparatorComponent={() => <View style={styles.separator} />}
        ListHeaderComponent={
          <View style={styles.header}>
            <Text style={styles.subtitle}>
              Atur jadwal sesi, jam pelaksanaan, lab, dan jumlah pertemuan berulang untuk setiap kelas.
            </Text>

            {/* Membuka modal FormSesi untuk membuat sesi baru (tunggal atau berulang) */}
            <TouchableOpacity
              disabled={kelas.length === 0}
              style={[styles.primaryBtn, kelas.length === 0 && styles.btnDisabled]}
              onPress={() => {
                setEditTargetSesi(null);
                setFormSesiTerbuka(true);
              }}
            >
              <Text style={styles.primaryText}>Tambah sesi</Text>
            </TouchableOpacity>
            {kelas.length === 0 && !loadingKelas ? (
              <Text style={styles.helperNote}>
                Buat kelas terlebih dahulu di tab Kelas sebelum menambahkan sesi.
              </Text>
            ) : null}

            {errorSesi ? <ErrorBanner message={errorSesi} /> : null}
            {errorHapus ? <ErrorBanner message={errorHapus} /> : null}
          </View>
        }
        renderItem={({ item }) => {
          const jumlahPertemuan = item.daftar.length;
          const adalahSeri = Boolean(item.seriId && jumlahPertemuan > 1);
          const sesiUtama = item.utama;
          const terbuka = Boolean(seriTerbuka[item.key]);

          return (
            <View style={styles.card}>
              <View style={styles.cardHeader}>
                <View style={styles.cardInfo}>
                  <Text style={styles.cardTitle}>
                    {sesiUtama.namaPraktikum?.trim() || "Praktikum"}
                  </Text>
                  <Text style={styles.cardSub}>
                    {adalahSeri
                      ? `${jumlahPertemuan} pertemuan berulang · ${labelKelas(sesiUtama.classId)}`
                      : `${sesiUtama.modul?.trim() || "Sesi tunggal"} · ${labelKelas(sesiUtama.classId)}`}
                  </Text>
                  <Text style={styles.cardMeta}>
                    {adalahSeri ? "Mulai: " : ""}
                    {teksWaktuSesi(sesiUtama)}
                  </Text>
                  <Text style={styles.cardMeta}>
                    Lab: {sesiUtama.ruangan?.trim() || "Belum diatur"}
                  </Text>
                </View>
                {!adalahSeri ? <StatusSesi status={sesiUtama.status} /> : null}
              </View>

              <View style={styles.cardActions}>
                {/* Membuka FormSesi untuk mengubah seluruh seri atau sesi tunggal */}
                <TouchableOpacity
                  style={styles.editBtn}
                  onPress={() => {
                    setEditTargetSesi({ mode: "seri", grup: item });
                    setFormSesiTerbuka(true);
                  }}
                >
                  <Text style={styles.editText} numberOfLines={1}>
                    {adalahSeri ? "Ubah semua" : "Ubah"}
                  </Text>
                </TouchableOpacity>
                {/* Membuka dialog KonfirmasiHapus untuk menghapus seri atau sesi tunggal */}
                <TouchableOpacity
                  style={styles.deleteBtn}
                  onPress={() => setHapusTargetSesi({ mode: "seri", grup: item })}
                >
                  <Text style={styles.deleteText} numberOfLines={1}>
                    {adalahSeri ? "Hapus semua" : "Hapus"}
                  </Text>
                </TouchableOpacity>
              </View>

              {adalahSeri ? (
                <>
                  {/* Expand/collapse daftar pertemuan individual di dalam seri ini */}
                  <TouchableOpacity
                    accessibilityRole="button"
                    onPress={() => toggleSeriTerbuka(item.key)}
                    style={styles.expandToggleBtn}
                  >
                    <Text style={styles.expandToggleText} numberOfLines={1}>
                      {terbuka
                        ? "Sembunyikan pertemuan ▴"
                        : `Lihat ${jumlahPertemuan} pertemuan ▾`}
                    </Text>
                  </TouchableOpacity>

                  {terbuka ? (
                    <View style={styles.subSessionList}>
                      {item.daftar.map((s) => (
                        <View
                          key={s.id ?? s.modul}
                          style={styles.subSessionItem}
                        >
                          <View style={styles.subSessionTop}>
                            <Text style={styles.subSessionTitle}>
                              {s.modul?.trim() ||
                                (s.pertemuanKe
                                  ? `Pertemuan ${s.pertemuanKe}`
                                  : "Pertemuan")}
                            </Text>
                            <StatusSesi status={s.status} />
                          </View>
                          <Text style={styles.subSessionMeta}>
                            {teksWaktuSesi(s)} · {s.ruangan?.trim() || "Lab belum diatur"}
                          </Text>
                          <View style={styles.subSessionActions}>
                            {/* Membuka FormSesi khusus untuk mengubah satu pertemuan ini saja */}
                            <TouchableOpacity
                              style={styles.subEditBtn}
                              onPress={() => {
                                setEditTargetSesi({ mode: "satuan", sesi: s });
                                setFormSesiTerbuka(true);
                              }}
                            >
                              <Text style={styles.subEditText}>Ubah ini</Text>
                            </TouchableOpacity>
                            {/* Membuka dialog KonfirmasiHapus khusus untuk satu pertemuan ini */}
                            <TouchableOpacity
                              style={styles.subDeleteBtn}
                              onPress={() =>
                                setHapusTargetSesi({ mode: "satuan", sesi: s })
                              }
                            >
                              <Text style={styles.subDeleteText}>Hapus ini</Text>
                            </TouchableOpacity>
                          </View>
                        </View>
                      ))}
                    </View>
                  ) : null}
                </>
              ) : null}
            </View>
          );
        }}
        ListEmptyComponent={
          loadingSesi ? (
            <Loading label="Memuat daftar sesi..." />
          ) : kueriBersih ? (
            <View style={styles.emptyBox}>
              <Text style={styles.emptyTitle}>Sesi tidak ditemukan</Text>
              <Text style={styles.emptyDesc}>
                Tidak ada sesi praktikum yang cocok dengan “{kataKunci.trim()}”.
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
              title="Belum ada sesi praktikum"
              description="Tambahkan sesi (tunggal atau berulang) agar otomatis muncul di jadwal Asprak dan Praktikan."
            />
          )
        }
      />

      {/* Modal FormSesi untuk buat sesi baru, ubah sesi satuan, atau ubah satu seri sekaligus */}
      {formSesiTerbuka ? (
        <FormSesi
          key={
            editTargetSesi?.mode === "satuan"
              ? `satuan-${editTargetSesi.sesi.id}`
              : editTargetSesi?.mode === "seri"
                ? `seri-${editTargetSesi.grup.key}`
                : "sesi-baru"
          }
          awal={
            editTargetSesi?.mode === "satuan"
              ? editTargetSesi.sesi
              : editTargetSesi?.mode === "seri"
                ? editTargetSesi.grup.utama
                : null
          }
          daftarKelas={kelas}
          daftarLab={Array.from(mapLab.values())}
          onBatal={() => {
            setFormSesiTerbuka(false);
            setEditTargetSesi(null);
          }}
          onSimpan={(input, jumlahPertemuan) => {
            if (editTargetSesi?.mode === "satuan") {
              return perbaruiSesi(editTargetSesi.sesi.id!, input);
            }
            if (editTargetSesi?.mode === "seri") {
              if (
                editTargetSesi.grup.seriId &&
                editTargetSesi.grup.daftar.length > 1
              ) {
                return perbaruiSeriSesi(editTargetSesi.grup.seriId, input);
              }
              return perbaruiSesi(editTargetSesi.grup.utama.id!, input);
            }
            return buatSesi(input, jumlahPertemuan);
          }}
        />
      ) : null}

      {/* Dialog konfirmasi hapus sesi satuan maupun seri sesi sekaligus */}
      <KonfirmasiHapus
        visible={Boolean(hapusTargetSesi)}
        judul={
          hapusTargetSesi?.mode === "seri" &&
          hapusTargetSesi.grup.seriId &&
          hapusTargetSesi.grup.daftar.length > 1
            ? `Hapus ${hapusTargetSesi.grup.daftar.length} sesi sekaligus?`
            : "Hapus sesi ini?"
        }
        pesan={
          hapusTargetSesi?.mode === "seri" &&
          hapusTargetSesi.grup.seriId &&
          hapusTargetSesi.grup.daftar.length > 1
            ? `Seluruh ${hapusTargetSesi.grup.daftar.length} pertemuan untuk ${hapusTargetSesi.grup.utama.namaPraktikum} beserta data presensinya akan dihapus sekaligus.`
            : hapusTargetSesi?.mode === "satuan"
              ? `Hanya pertemuan ${hapusTargetSesi.sesi.modul || ""} (${hapusTargetSesi.sesi.namaPraktikum}) yang akan dihapus. Pertemuan lainnya tetap aman.`
              : `Sesi ${hapusTargetSesi?.grup.utama.namaPraktikum ?? ""} (${hapusTargetSesi?.grup.utama.modul ?? ""}) beserta seluruh presensinya akan dihapus.`
        }
        memproses={memprosesHapus}
        onBatal={() => setHapusTargetSesi(null)}
        onKonfirmasi={konfirmasiHapusSesi}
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
  helperNote: { color: warna.teksRedup, fontSize: 13, lineHeight: 20 },
  primaryBtn: {
    minHeight: 46,
    paddingHorizontal: 18,
    borderRadius: radius.pil,
    backgroundColor: warna.utama,
    alignItems: "center",
    justifyContent: "center",
    alignSelf: "flex-start",
  },
  btnDisabled: { opacity: 0.5 },
  primaryText: { color: warna.utamaTeks, fontSize: 14, fontWeight: "700" },
  separator: { height: 14 },
  card: {
    backgroundColor: warna.kartuKaca,
    borderWidth: 1,
    borderColor: warna.garis,
    borderRadius: radius.kartu,
    padding: 20,
    gap: 14,
  },
  cardHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 12,
  },
  cardInfo: { flex: 1, gap: 4 },
  cardTitle: { color: warna.teks, fontSize: 18, lineHeight: 26, fontWeight: "800" },
  cardSub: { color: warna.teksRedup, fontSize: 14, lineHeight: 20 },
  cardMeta: { color: warna.teksIsi, fontSize: 13, lineHeight: 20 },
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
  editText: { color: warna.teksIsi, fontSize: 13, fontWeight: "700", textAlign: "center" },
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
  deleteText: { color: warna.error, fontSize: 13, fontWeight: "700", textAlign: "center" },
  expandToggleBtn: {
    minHeight: 40,
    borderRadius: 14,
    backgroundColor: warna.permukaanLembut,
    borderWidth: 1,
    borderColor: warna.garis,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  expandToggleText: {
    color: warna.utama,
    fontSize: 13,
    fontWeight: "700",
    textAlign: "center",
  },
  subSessionList: { gap: 10, paddingTop: 4 },
  subSessionItem: {
    backgroundColor: warna.kartu,
    borderWidth: 1,
    borderColor: warna.garis,
    borderRadius: 16,
    padding: 14,
    gap: 8,
  },
  subSessionTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  subSessionTitle: { color: warna.teks, fontSize: 14, fontWeight: "800" },
  subSessionMeta: { color: warna.teksRedup, fontSize: 12, lineHeight: 18 },
  subSessionActions: { flexDirection: "row", gap: 8, marginTop: 2 },
  subEditBtn: {
    flex: 1,
    minHeight: 36,
    borderRadius: radius.pil,
    borderWidth: 1,
    borderColor: warna.garis,
    backgroundColor: warna.permukaanLembut,
    alignItems: "center",
    justifyContent: "center",
  },
  subEditText: { color: warna.utama, fontSize: 12, fontWeight: "700" },
  subDeleteBtn: {
    flex: 1,
    minHeight: 36,
    borderRadius: radius.pil,
    borderWidth: 1,
    borderColor: warna.errorGaris,
    backgroundColor: warna.errorLatar,
    alignItems: "center",
    justifyContent: "center",
  },
  subDeleteText: { color: warna.error, fontSize: 12, fontWeight: "700" },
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
