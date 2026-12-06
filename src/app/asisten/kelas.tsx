/**
 * Layar tab Sesi Asisten (`/asisten/kelas`): mengelola seluruh sesi praktikum satuan maupun
 * seri pertemuan berulang pada kelas yang ditugaskan kepada asisten (kelas dibuat oleh Aslab).
 * Membaca/menulis koleksi Firestore `classes`, `sessions`, `labs` melalui hook `useKelas`,
 * `useSesi`, `useLab`, serta menavigasi ke detail sesi (`/asisten/[sesiId]`) atau ke `/` jika ditolak.
 */
import { Link, useRouter } from "expo-router";
import { useMemo, useState } from "react";
import {
  FlatList,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { FormSesi } from "../../components/asisten/FormSesi";
import { KonfirmasiHapus } from "../../components/asisten/KonfirmasiHapus";
import { StatusSesi } from "../../components/asisten/StatusSesi";
import {
  Empty,
  ErrorBanner,
  Loading,
} from "../../components/shared/StatusLayar";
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
import { useWajibAsisten } from "../../hooks/useWajibAsisten";
import { pesanError } from "../../lib/errors";
import { warna } from "../../theme";
import type { Sesi } from "../../types";
import { teksWaktuSesi } from "../../utils/waktuSesi";

interface GrupSesi {
  key: string;
  seriId: string | null;
  utama: Sesi;
  daftar: Sesi[];
}

// Mengelompokkan daftar sesi berdasarkan seriId agar sesi berulang tampil sebagai satu kartu grup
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

// Komponen utama layar pengelolaan daftar sesi praktikum asisten
export default function KelolaKelasScreen() {
  const router = useRouter();
  // Guard akses khusus peran asisten
  const { loading: loadingAuth, boleh } = useWajibAsisten();
  const { kelas, mapKelas, loading: loadingKelas, error: errorKelas } = useDaftarKelas();
  const { sesi, loading: loadingSesi, error: errorSesi } = useDaftarSesi();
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
  const [memprosesHapusSesi, setMemprosesHapusSesi] = useState(false);
  const [errorHapusSesi, setErrorHapusSesi] = useState<string | null>(null);

  // Daftar sesi yang sudah dikelompokkan per seri atau satuan
  const daftarGrupSesi = useMemo(() => kelompokkanSesi(sesi), [sesi]);

  // Membuka atau menutup rincian pertemuan di dalam kartu seri sesi
  const toggleSeriTerbuka = (key: string) => {
    setSeriTerbuka((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  if (loadingAuth) {
    return (
      <SafeAreaView style={styles.page} edges={["top"]}>
        <Loading />
      </SafeAreaView>
    );
  }
  if (!boleh) {
    return (
      <SafeAreaView style={styles.page} edges={["top"]}>
        <View style={styles.denied}>
          <Text style={styles.deniedTitle}>Akses ditolak</Text>
          <Text style={styles.deniedText}>
            Halaman ini hanya untuk asisten.
          </Text>
          {/* Kembali ke layar login (/) jika pengguna bukan asisten */}
          <Link href="/" asChild>
            <TouchableOpacity style={styles.deniedBtn}>
              <Text style={styles.deniedBtnText}>Ke halaman masuk</Text>
            </TouchableOpacity>
          </Link>
        </View>
      </SafeAreaView>
    );
  }

  // Menghapus sesi satuan atau seluruh seri sesi dari Firestore sesuai target konfirmasi
  const konfirmasiHapusSesi = async () => {
    if (!hapusTargetSesi) return;
    setMemprosesHapusSesi(true);
    setErrorHapusSesi(null);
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
      setErrorHapusSesi(pesanError(err));
    } finally {
      setMemprosesHapusSesi(false);
    }
  };

  // Memformat label kelas (nama & kode) berdasarkan classId
  const labelKelas = (classId: string) => {
    const k = mapKelas.get(classId);
    return k ? `${k.nama} (${k.kode})` : "Kelas praktikum";
  };

  return (
    <SafeAreaView style={styles.page} edges={["top"]}>
      <FlatList
        data={daftarGrupSesi}
        keyExtractor={(item) => item.key}
        contentContainerStyle={styles.content}
        ItemSeparatorComponent={() => <View style={styles.separator} />}
        ListHeaderComponent={
          <View style={styles.header}>
            <View style={styles.headingRow}>
              <Text accessibilityRole="header" style={styles.title}>
                Sesi praktikum
              </Text>
              <View style={styles.countBadge}>
                <Text style={styles.countText}>{sesi.length} pertemuan</Text>
              </View>
            </View>
            {/* Membuka modal FormSesi mode tambah baru (nonaktif bila belum ada kelas yang ditugaskan) */}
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
                Tunggu Aslab menugaskan kelas kepadamu sebelum membuat sesi.
              </Text>
            ) : null}
            {errorKelas ? <ErrorBanner message={errorKelas} /> : null}
            {errorSesi ? <ErrorBanner message={errorSesi} /> : null}
            {errorHapusSesi ? <ErrorBanner message={errorHapusSesi} /> : null}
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
                {/* Menavigasi ke layar detail & kontrol presensi sesi (/asisten/[sesiId]) */}
                {sesiUtama.id ? (
                  <TouchableOpacity
                    style={styles.manageBtn}
                    onPress={() =>
                      router.navigate({
                        pathname: "/asisten/[sesiId]",
                        params: { sesiId: sesiUtama.id! },
                      })
                    }
                  >
                    <Text style={styles.manageText}>Detail</Text>
                  </TouchableOpacity>
                ) : null}
              </View>

              {/* Tombol ubah dan hapus untuk keseluruhan seri atau sesi tunggal */}
              <View style={styles.cardActions}>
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
                <TouchableOpacity
                  style={styles.deleteBtn}
                  onPress={() => setHapusTargetSesi({ mode: "seri", grup: item })}
                >
                  <Text style={styles.deleteText} numberOfLines={1}>
                    {adalahSeri ? "Hapus semua" : "Hapus"}
                  </Text>
                </TouchableOpacity>
              </View>

              {/* Accordion daftar pertemuan individual jika kartu merupakan seri berulang */}
              {adalahSeri ? (
                <>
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
                            <TouchableOpacity
                              style={styles.subEditBtn}
                              onPress={() => {
                                setEditTargetSesi({ mode: "satuan", sesi: s });
                                setFormSesiTerbuka(true);
                              }}
                            >
                              <Text style={styles.subEditText}>Ubah ini</Text>
                            </TouchableOpacity>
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
          ) : (
            <Empty
              title="Belum ada sesi yang dibuat"
              description="Tambahkan sesi praktikum agar muncul di sini dan di jadwal mingguan Beranda."
            />
          )
        }
      />

      {/* Modal tambah/ubah sesi yang meneruskan penyimpanan ke buatSesi, perbaruiSesi, atau perbaruiSeriSesi */}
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

      {/* Dialog konfirmasi sebelum menghapus sesi satuan atau seri sesi */}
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
        memproses={memprosesHapusSesi}
        onBatal={() => setHapusTargetSesi(null)}
        onKonfirmasi={konfirmasiHapusSesi}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: warna.latar },
  content: {
    flexGrow: 1,
    width: "100%",
    maxWidth: 640,
    alignSelf: "center",
    padding: 20,
    paddingBottom: 112,
  },
  separator: { height: 16 },
  header: { marginBottom: 24, gap: 10 },
  headingRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 12,
  },
  title: { color: warna.teks, fontSize: 28, lineHeight: 36, fontWeight: "800" },
  countBadge: {
    backgroundColor: warna.permukaan,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
  },
  countText: { color: warna.utama, fontSize: 12, lineHeight: 18, fontWeight: "700" },
  helperNote: { color: warna.teksRedup, fontSize: 13, lineHeight: 20 },
  primaryBtn: {
    minHeight: 48,
    paddingHorizontal: 20,
    borderRadius: 999,
    backgroundColor: warna.utama,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 6,
    alignSelf: "flex-start",
  },
  btnDisabled: { opacity: 0.5 },
  primaryText: { color: warna.utamaTeks, fontSize: 14, fontWeight: "700" },
  card: {
    backgroundColor: warna.kartuKaca,
    borderWidth: 1,
    borderColor: warna.garis,
    borderRadius: 24,
    padding: 20,
    gap: 16,
  },
  cardHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 12,
  },
  cardInfo: { flex: 1, gap: 4 },
  cardTitle: { color: warna.teks, fontSize: 18, lineHeight: 26, fontWeight: "800" },
  cardSub: { color: warna.teksRedup, fontSize: 14, lineHeight: 22 },
  cardMeta: { color: warna.teksIsi, fontSize: 13, lineHeight: 20 },
  manageBtn: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: warna.permukaan,
  },
  manageText: { color: warna.utama, fontSize: 13, fontWeight: "700" },
  cardActions: { flexDirection: "row", gap: 12 },
  editBtn: {
    flex: 1,
    minHeight: 44,
    paddingHorizontal: 12,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: warna.garis,
    backgroundColor: warna.kartu,
    alignItems: "center",
    justifyContent: "center",
  },
  editText: { color: warna.teksIsi, fontSize: 13, fontWeight: "700", textAlign: "center" },
  deleteBtn: {
    flex: 1,
    minHeight: 44,
    paddingHorizontal: 12,
    borderRadius: 999,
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
    borderRadius: 999,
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
    borderRadius: 999,
    borderWidth: 1,
    borderColor: warna.errorGaris,
    backgroundColor: warna.errorLatar,
    alignItems: "center",
    justifyContent: "center",
  },
  subDeleteText: { color: warna.error, fontSize: 12, fontWeight: "700" },
  denied: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
    gap: 10,
  },
  deniedTitle: { color: warna.teks, fontSize: 22, fontWeight: "700" },
  deniedText: {
    color: warna.teksRedup,
    fontSize: 15,
    lineHeight: 24,
    textAlign: "center",
  },
  deniedBtn: {
    marginTop: 12,
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: warna.utama,
  },
  deniedBtnText: { color: warna.utamaTeks, fontWeight: "700" },
});
