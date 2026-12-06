/*
 * Dashboard utama ruang Aslab (`/aslab`).
 * Membaca data real-time dari Firestore (`labs`, `sessions`, `fines`, `users`) untuk menampilkan status
 * keberlangsungan lab, sesi aktif, jumlah praktikan, dan ringkasan keuangan denda per filter hari/minggu/bulan.
 * Menyediakan navigasi ke profil Aslab (`/aslab/profil`) dan pengelolaan laboratorium (`/aslab/lab`).
 */
// SRS-19: Dashboard keberlangsungan laboratorium & ringkasan keuangan denda Aslab
// secara real-time dengan filter hari, minggu, dan bulan.
import { router, type Href } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import {
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { collection, onSnapshot, query } from "@react-native-firebase/firestore";
import { Empty, ErrorBanner } from "../../components/shared/StatusLayar";
import { useAuth } from "../../context/AuthContext";
import { formatRupiah } from "../../lib/denda";
import { pesanError } from "../../lib/errors";
import { db } from "../../lib/firebase";
import { radius, warna } from "../../theme";
import type { Lab, Sesi, TagihanDenda } from "../../types";
import { tanggalLengkap } from "../../utils/ringkasanSesi";
import { keDate, teksWaktuSesi, urutkanSesi } from "../../utils/waktuSesi";

type FilterWaktu = "hari" | "minggu" | "bulan";
type FilterLab = "semua" | "aktif";

const OPSI_WAKTU: { nilai: FilterWaktu; label: string; keterangan: string }[] = [
  { nilai: "hari", label: "Hari", keterangan: "hari ini" },
  { nilai: "minggu", label: "Minggu", keterangan: "7 hari terakhir" },
  { nilai: "bulan", label: "Bulan", keterangan: "30 hari terakhir" },
];

// Mengonversi timestamp Firestore/Date/string/number menjadi milidetik epoch untuk filter periode.
function ambilMillis(nilai: unknown): number {
  if (nilai == null) return 0;
  if (typeof nilai === "number" && Number.isFinite(nilai)) return nilai;
  if (typeof nilai === "string") {
    const ms = new Date(nilai).getTime();
    return Number.isFinite(ms) ? ms : 0;
  }
  if (typeof nilai === "object") {
    const obj = nilai as { toMillis?: () => number; toDate?: () => Date };
    if (typeof obj.toMillis === "function") return obj.toMillis();
    if (typeof obj.toDate === "function") return obj.toDate().getTime();
  }
  return 0;
}

// Memformat angka radius laboratorium ke string ringkas dalam satuan meter.
function formatRadiusRingkas(nilai: number | null | undefined): string {
  if (nilai == null || !Number.isFinite(nilai)) return "-";
  const bulat = Math.round(nilai * 10) / 10;
  return `${Number.isInteger(bulat) ? String(bulat) : bulat.toFixed(1).replace(".", ",")} m`;
}

// Placeholder skeleton yang tampil saat listener Firestore awal belum selesai memuat data.
function SkeletonDashboard() {
  return (
    <View style={styles.skeletonWrap} accessibilityLabel="Memuat dashboard laboratorium">
      <View style={styles.skeletonHero} />
      <View style={styles.skeletonGrid} />
      <View style={styles.skeletonCard} />
      <View style={styles.skeletonCard} />
    </View>
  );
}

// Komponen layar dashboard real-time Aslab berisi status lab, ringkasan denda, dan riwayat kegiatan.
export default function DashboardAslabScreen() {
  const insets = useSafeAreaInsets();
  const { user, role, loading: loadingAuth } = useAuth();

  const [lab, setLab] = useState<Lab[]>([]);
  const [sesi, setSesi] = useState<Sesi[]>([]);
  const [fine, setFine] = useState<TagihanDenda[]>([]);
  const [praktikan, setPraktikan] = useState(0);
  const [muatAwal, setMuatAwal] = useState({
    lab: false,
    sesi: false,
    fine: false,
    users: false,
  });
  const [error, setError] = useState<string | null>(null);

  const [filterWaktu, setFilterWaktu] = useState<FilterWaktu>("hari");
  const [filterLab, setFilterLab] = useState<FilterLab>("semua");
  const [kataKunci, setKataKunci] = useState("");
  const [labTerbukaId, setLabTerbukaId] = useState<string | null>(null);

  // Berlangganan real-time (onSnapshot) ke koleksi Firestore labs, sessions, fines, dan users untuk akun ASLAB.
  useEffect(() => {
    if (role !== "ASLAB") return;

    const tanganiError = (err: unknown) => {
      setError(pesanError(err));
      setMuatAwal({ lab: true, sesi: true, fine: true, users: true });
    };

    const stops = [
      onSnapshot(
        query(collection(db, "labs")),
        (snap) => {
          setLab(snap.docs.map((d) => ({ ...d.data(), id: d.id }) as Lab));
          setMuatAwal((prev) => ({ ...prev, lab: true }));
          setError(null);
        },
        tanganiError,
      ),
      onSnapshot(
        query(collection(db, "sessions")),
        (snap) => {
          setSesi(snap.docs.map((d) => ({ ...d.data(), id: d.id }) as Sesi));
          setMuatAwal((prev) => ({ ...prev, sesi: true }));
        },
        tanganiError,
      ),
      onSnapshot(
        query(collection(db, "fines")),
        (snap) => {
          setFine(snap.docs.map((d) => ({ ...d.data(), id: d.id }) as TagihanDenda));
          setMuatAwal((prev) => ({ ...prev, fine: true }));
        },
        tanganiError,
      ),
      onSnapshot(
        query(collection(db, "users")),
        (snap) => {
          setPraktikan(snap.docs.filter((d) => d.data().role === "PRAKTIKAN").length);
          setMuatAwal((prev) => ({ ...prev, users: true }));
        },
        tanganiError,
      ),
    ];

    return () => stops.forEach((stop) => stop());
  }, [role]);

  const sedangMemuat =
    !muatAwal.lab || !muatAwal.sesi || !muatAwal.fine || !muatAwal.users;

  const sekarang = useMemo(() => new Date(), []);
  const hariIniTeks = useMemo(() => tanggalLengkap(sekarang), [sekarang]);

  const batasWaktu = useMemo(() => {
    const batas = new Date(sekarang.getTime());
    if (filterWaktu === "hari") {
      batas.setHours(0, 0, 0, 0);
    } else if (filterWaktu === "minggu") {
      batas.setDate(batas.getDate() - 7);
    } else {
      batas.setDate(batas.getDate() - 30);
    }
    return batas.getTime();
  }, [filterWaktu, sekarang]);

  const labelPeriode =
    OPSI_WAKTU.find((item) => item.nilai === filterWaktu)?.keterangan ?? "hari ini";

  const sesiPerLab = useMemo(() => {
    const map = new Map<string, Sesi[]>();
    for (const s of sesi) {
      if (!s.labId) continue;
      const daftar = map.get(s.labId) ?? [];
      daftar.push(s);
      map.set(s.labId, daftar);
    }
    for (const [key, daftar] of map.entries()) {
      map.set(key, daftar.slice().sort((a, b) => urutkanSesi(a, b)));
    }
    return map;
  }, [sesi]);

  const sesiAktif = useMemo(
    () => sesi.filter((s) => s.status === "DIBUKA").sort((a, b) => urutkanSesi(a, b)),
    [sesi],
  );

  const namaLabAktif = useMemo(() => {
    const mapNamaLab = new Map(lab.map((item) => [item.id, item.nama]));
    const namaUnik: string[] = [];
    for (const s of sesiAktif) {
      const nama = (s.labId ? mapNamaLab.get(s.labId) : undefined) || s.ruangan || "Lab";
      if (!namaUnik.includes(nama)) namaUnik.push(nama);
    }
    return namaUnik;
  }, [lab, sesiAktif]);

  const finePeriode = useMemo(
    () =>
      fine
        .filter((item) => ambilMillis(item.dibuatPada) >= batasWaktu)
        .sort((a, b) => ambilMillis(b.dibuatPada) - ambilMillis(a.dibuatPada)),
    [fine, batasWaktu],
  );

  const totalPending = useMemo(
    () =>
      finePeriode
        .filter((f) => f.status === "pending")
        .reduce((sum, f) => sum + (Number.isFinite(f.nominal) ? f.nominal : 0), 0),
    [finePeriode],
  );

  const totalLunas = useMemo(
    () =>
      finePeriode
        .filter((f) => f.status === "success")
        .reduce((sum, f) => sum + (Number.isFinite(f.nominal) ? f.nominal : 0), 0),
    [finePeriode],
  );

  const finePerLab = useMemo(() => {
    const map = new Map<string, { pending: number; lunas: number; jumlah: number }>();
    for (const item of finePeriode) {
      if (!item.labId) continue;
      const sekarang = map.get(item.labId) ?? { pending: 0, lunas: 0, jumlah: 0 };
      sekarang.jumlah += 1;
      if (item.status === "success") sekarang.lunas += item.nominal || 0;
      else if (item.status === "pending") sekarang.pending += item.nominal || 0;
      map.set(item.labId, sekarang);
    }
    return map;
  }, [finePeriode]);

  const inisialUser = useMemo(() => {
    const bagian = (user?.nama ?? "Aslab").trim().split(/\s+/).filter(Boolean);
    if (bagian.length === 0) return "AL";
    if (bagian.length === 1) return bagian[0].slice(0, 2).toUpperCase();
    return `${bagian[0][0]}${bagian[1][0]}`.toUpperCase();
  }, [user?.nama]);

  const labTampil = useMemo(() => {
    const kueri = kataKunci.trim().toLowerCase();
    const terurut = lab.slice().sort((a, b) => {
      const aktifA = (sesiPerLab.get(a.id ?? "") ?? []).some((s) => s.status === "DIBUKA") ? 0 : 1;
      const aktifB = (sesiPerLab.get(b.id ?? "") ?? []).some((s) => s.status === "DIBUKA") ? 0 : 1;
      if (aktifA !== aktifB) return aktifA - aktifB;
      return a.nama.localeCompare(b.nama, "id");
    });

    const tersaringStatus =
      filterLab === "aktif"
        ? terurut.filter((item) =>
            (sesiPerLab.get(item.id ?? "") ?? []).some((s) => s.status === "DIBUKA"),
          )
        : terurut;

    if (!kueri) return tersaringStatus;
    return tersaringStatus.filter((item) => {
      const teks = `${item.nama} ${item.gedung ?? ""} ${item.mataKuliah ?? ""}`.toLowerCase();
      return teks.includes(kueri);
    });
  }, [filterLab, kataKunci, lab, sesiPerLab]);

  const riwayatSesiPeriode = useMemo(() => {
    const sekarangMs = sekarang.getTime();
    return sesi
      .filter((s) => {
        const ms = keDate(s.mulai)?.getTime() ?? 0;
        return s.status === "DITUTUP" && ms >= batasWaktu && ms <= sekarangMs;
      })
      .sort((a, b) => (keDate(b.mulai)?.getTime() ?? 0) - (keDate(a.mulai)?.getTime() ?? 0));
  }, [batasWaktu, sekarang, sesi]);

  if (loadingAuth) {
    return (
      <SafeAreaView style={styles.page} edges={["top"]}>
        <View style={styles.content}>
          <SkeletonDashboard />
        </View>
      </SafeAreaView>
    );
  }

  if (!user || role !== "ASLAB") {
    return (
      <SafeAreaView style={styles.page} edges={["top"]}>
        <View style={styles.emptyWrap}>
          <Empty
            title="Akses tidak tersedia"
            description="Halaman dashboard ini hanya tersedia untuk akun Aslab."
          />
        </View>
      </SafeAreaView>
    );
  }

  const ringkasanHero =
    sesiAktif.length === 0
      ? "Belum ada sesi praktikum yang sedang dibuka saat ini."
      : namaLabAktif.length === 1
        ? `${namaLabAktif[0]} sedang menjalankan sesi praktikum.`
        : `${namaLabAktif.slice(0, 2).join(", ")}${namaLabAktif.length > 2 ? ` +${namaLabAktif.length - 2} lainnya` : ""} sedang aktif.`;

  // Aksi tombol CTA pada kartu hero: saring lab aktif jika ada sesi dibuka, atau arahkan ke /aslab/lab.
  const aksiHero = () => {
    if (sesiAktif.length > 0) {
      setFilterLab("aktif");
      const labPertamaId = sesiAktif[0]?.labId;
      if (labPertamaId) setLabTerbukaId(labPertamaId);
    } else {
      router.push("/aslab/lab" as Href);
    }
  };

  return (
    <SafeAreaView style={styles.page} edges={["top"]}>
      <FlatList
        data={sedangMemuat ? [] : labTampil}
        keyExtractor={(item) => item.id ?? item.nama}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[
          styles.content,
          { paddingBottom: Math.max(insets.bottom, 16) + 116 },
        ]}
        ItemSeparatorComponent={() => <View style={styles.separator} />}
        ListHeaderComponent={
          <View style={styles.header}>
            <View style={styles.topAppBar}>
              <View style={styles.datePill}>
                <Text style={styles.datePillText} numberOfLines={1}>
                  {hariIniTeks.split(",")[0]}
                </Text>
              </View>

              <View style={styles.brandCenter}>
                <View style={styles.brandMark}>
                  <Text accessible={false} style={styles.brandMarkText}>
                    H
                  </Text>
                </View>
                <Text accessibilityRole="header" style={styles.brandTitle}>
                  HadirLab
                </Text>
              </View>

              {/* Tombol avatar profil: menavigasi ke layar profil Aslab (/aslab/profil) */}
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="Buka profil Aslab"
                activeOpacity={0.8}
                onPress={() => router.push("/aslab/profil" as Href)}
                style={styles.avatarChip}
              >
                <Text style={styles.avatarText}>{inisialUser}</Text>
              </TouchableOpacity>
            </View>

            <View style={styles.searchBarRow}>
              <View style={styles.searchInputWrap}>
                <View accessible={false} style={styles.searchIcon}>
                  <View style={styles.searchGlass} />
                  <View style={styles.searchHandle} />
                </View>
                <TextInput
                  value={kataKunci}
                  onChangeText={setKataKunci}
                  placeholder="Cari laboratorium..."
                  placeholderTextColor={warna.placeholder}
                  returnKeyType="search"
                  style={styles.searchInput}
                />
                {kataKunci.length > 0 ? (
                  <TouchableOpacity
                    accessibilityRole="button"
                    accessibilityLabel="Hapus pencarian"
                    onPress={() => setKataKunci("")}
                    style={styles.searchClearBtn}
                  >
                    <Text style={styles.searchClearText}>×</Text>
                  </TouchableOpacity>
                ) : null}
              </View>

              {/* Tombol tambah cepat (+): menavigasi ke halaman pengelolaan lab (/aslab/lab) */}
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="Kelola atau tambah laboratorium"
                activeOpacity={0.8}
                onPress={() => router.push("/aslab/lab" as Href)}
                style={styles.quickAddBtn}
              >
                <Text accessible={false} style={styles.quickAddText}>
                  +
                </Text>
              </TouchableOpacity>
            </View>

            {error ? <ErrorBanner message={error} /> : null}

            {sedangMemuat ? (
              <SkeletonDashboard />
            ) : (
              <>
                <View style={styles.promoCard}>
                  <View style={styles.promoBodyRow}>
                    <View style={styles.promoTextWrap}>
                      <Text style={styles.promoTitle}>
                        {sesiAktif.length === 0
                          ? "Lab siap digunakan"
                          : `${sesiAktif.length} sesi sedang aktif`}
                      </Text>
                      <Text style={styles.promoSubtitle}>{ringkasanHero}</Text>
                    </View>

                    <View accessible={false} style={styles.promoGraphic}>
                      <View style={styles.radarRingOuter}>
                        <View style={styles.radarRingMiddle}>
                          <View
                            style={[
                              styles.radarCore,
                              sesiAktif.length > 0 && styles.radarCoreActive,
                            ]}
                          >
                            <View style={styles.pinHead}>
                              <View style={styles.pinInnerDot} />
                            </View>
                            <View style={styles.pinTip} />
                          </View>
                        </View>
                      </View>
                      <View
                        style={[
                          styles.promoFloatTag,
                          sesiAktif.length > 0 && styles.promoFloatTagActive,
                        ]}
                      >
                        <View
                          style={[
                            styles.liveDot,
                            sesiAktif.length > 0 ? styles.liveDotActive : styles.liveDotIdle,
                          ]}
                        />
                        <Text
                          style={[
                            styles.promoFloatTagText,
                            sesiAktif.length > 0 && styles.promoFloatTagTextActive,
                          ]}
                        >
                          {sesiAktif.length > 0 ? "Aktif" : "Siaga"}
                        </Text>
                      </View>
                    </View>
                  </View>

                  <TouchableOpacity
                    accessibilityRole="button"
                    activeOpacity={0.85}
                    onPress={aksiHero}
                    style={styles.promoCta}
                  >
                    <Text style={styles.promoCtaText}>
                      {sesiAktif.length > 0 ? "Lihat sesi aktif" : "Kelola laboratorium"}
                    </Text>
                    <View accessible={false} style={styles.ctaTargetIcon}>
                      <View style={styles.ctaTargetRing} />
                      <View style={styles.ctaTargetDot} />
                      <View style={[styles.ctaTargetTick, styles.ctaTickTop]} />
                      <View style={[styles.ctaTargetTick, styles.ctaTickBottom]} />
                      <View style={[styles.ctaTargetTickH, styles.ctaTickLeft]} />
                      <View style={[styles.ctaTargetTickH, styles.ctaTickRight]} />
                    </View>
                  </TouchableOpacity>
                </View>

                <View style={styles.overviewCard}>
                  <View style={styles.overviewHeader}>
                    <Text accessibilityRole="header" style={styles.overviewTitle}>
                      Ringkasan Aslab
                    </Text>
                    <View style={styles.segmentWrap} accessibilityRole="tablist">
                      {OPSI_WAKTU.map((opsi) => {
                        const aktif = filterWaktu === opsi.nilai;
                        return (
                          <TouchableOpacity
                            key={opsi.nilai}
                            accessibilityRole="tab"
                            accessibilityState={{ selected: aktif }}
                            activeOpacity={0.8}
                            onPress={() => setFilterWaktu(opsi.nilai)}
                            style={[
                              styles.segmentPill,
                              aktif && styles.segmentPillActive,
                            ]}
                          >
                            <Text
                              style={[
                                styles.segmentText,
                                aktif && styles.segmentTextActive,
                              ]}
                            >
                              {opsi.label}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  </View>

                  <View style={styles.tileGrid}>
                    <View style={styles.tileRow}>
                      <View style={styles.metricTile}>
                        <Text style={styles.tileLabel}>Laboratorium</Text>
                        <Text style={styles.tileValue}>{lab.length}</Text>
                      </View>

                      <View style={[styles.metricTile, styles.metricTileSpotlight]}>
                        <Text style={styles.tileLabelSpotlight}>
                          Denda lunas · {labelPeriode}
                        </Text>
                        <Text
                          style={styles.tileValueSpotlight}
                          numberOfLines={1}
                          adjustsFontSizeToFit
                        >
                          {formatRupiah(totalLunas)}
                        </Text>
                      </View>
                    </View>

                    <View style={styles.tileRow}>
                      <View style={styles.metricTile}>
                        <Text style={styles.tileLabel}>Praktikan</Text>
                        <Text style={styles.tileValue}>{praktikan}</Text>
                      </View>

                      <View style={styles.metricTile}>
                        <Text style={styles.tileLabel}>
                          Denda pending · {labelPeriode}
                        </Text>
                        <Text
                          style={styles.tileValue}
                          numberOfLines={1}
                          adjustsFontSizeToFit
                        >
                          {formatRupiah(totalPending)}
                        </Text>
                      </View>
                    </View>
                  </View>
                </View>

                <View style={styles.sectionHeader}>
                  <Text accessibilityRole="header" style={styles.sectionTitle}>
                    Daftar laboratorium
                  </Text>
                  <View style={styles.segmentWrap}>
                    {(
                      [
                        { nilai: "semua", label: "Semua" },
                        { nilai: "aktif", label: "Aktif" },
                      ] as const
                    ).map((opsi) => {
                      const aktif = filterLab === opsi.nilai;
                      return (
                        <TouchableOpacity
                          key={opsi.nilai}
                          accessibilityRole="button"
                          accessibilityState={{ selected: aktif }}
                          activeOpacity={0.8}
                          onPress={() => setFilterLab(opsi.nilai)}
                          style={[
                            styles.segmentPill,
                            aktif && styles.segmentPillLightActive,
                          ]}
                        >
                          <Text
                            style={[
                              styles.segmentText,
                              aktif && styles.segmentTextLightActive,
                            ]}
                          >
                            {opsi.label}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>
              </>
            )}
          </View>
        }
        renderItem={({ item }) => {
          const labId = item.id ?? "";
          const daftarSesiLab = sesiPerLab.get(labId) ?? [];
          const sesiBerlangsung = daftarSesiLab.filter((s) => s.status === "DIBUKA");
          const sesiMendatang = daftarSesiLab
            .filter((s) => s.status === "BELUM_DIBUKA")
            .slice(0, 2);
          const sesiSelesai = daftarSesiLab
            .filter((s) => s.status === "DITUTUP")
            .slice(0, 2);
          const keuanganLab = finePerLab.get(labId) ?? {
            pending: 0,
            lunas: 0,
            jumlah: 0,
          };
          const sedangAktif = sesiBerlangsung.length > 0;
          const terbuka = labTerbukaId === labId;

          return (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: terbuka }}
              onPress={() => setLabTerbukaId(terbuka ? null : labId)}
              style={({ pressed }) => [
                styles.labCard,
                sedangAktif && styles.labCardActive,
                pressed && styles.cardPressed,
              ]}
            >
              <View style={styles.labTopRow}>
                <View style={styles.labHeadingWrap}>
                  <Text style={styles.labName} numberOfLines={1}>
                    {item.nama}
                  </Text>
                  <View style={styles.labLocationRow}>
                    <View accessible={false} style={styles.miniBuilding}>
                      <View style={styles.miniBuildingRow}>
                        <View style={styles.miniWindow} />
                        <View style={styles.miniWindow} />
                      </View>
                      <View style={styles.miniBuildingRow}>
                        <View style={styles.miniWindow} />
                        <View style={styles.miniWindow} />
                      </View>
                      <View style={styles.miniDoor} />
                    </View>
                    <Text style={styles.labLocation} numberOfLines={1}>
                      {item.gedung?.trim() || "Lokasi belum diisi"} · Radius{" "}
                      {formatRadiusRingkas(item.radiusMeter)}
                    </Text>
                  </View>
                </View>
                <View style={styles.chevronBadge}>
                  <View
                    accessible={false}
                    style={[
                      styles.chevronArrow,
                      terbuka && styles.chevronArrowOpen,
                    ]}
                  />
                </View>
              </View>

              <View style={styles.labFooterRow}>
                <View
                  style={[
                    styles.statusPill,
                    sedangAktif ? styles.statusPillActive : styles.statusPillIdle,
                  ]}
                >
                  <View
                    style={[
                      styles.statusDot,
                      sedangAktif ? styles.statusDotActive : styles.statusDotIdle,
                    ]}
                  />
                  <Text
                    style={[
                      styles.statusPillText,
                      sedangAktif ? styles.statusTextActive : styles.statusTextIdle,
                    ]}
                  >
                    {sedangAktif
                      ? `Berlangsung (${sesiBerlangsung.length})`
                      : "Tidak ada sesi aktif"}
                  </Text>
                </View>

                <View style={styles.policyRow}>
                  <View accessible={false} style={styles.miniClock}>
                    <View style={styles.miniClockHandV} />
                    <View style={styles.miniClockHandH} />
                  </View>
                  <Text style={styles.policyText}>
                    {item.gracePeriodMenit ?? 15} mnt · {formatRupiah(item.nominalDenda ?? 5000)}
                  </Text>
                </View>
              </View>

              {terbuka ? (
                <View style={styles.expandBody}>
                  {item.mataKuliah?.trim() ? (
                    <View style={styles.expandMetaRow}>
                      <Text style={styles.expandMetaLabel}>Mata kuliah</Text>
                      <Text style={styles.expandMetaValue}>{item.mataKuliah.trim()}</Text>
                    </View>
                  ) : null}

                  <View style={styles.expandMetaRow}>
                    <Text style={styles.expandMetaLabel}>Keuangan ({labelPeriode})</Text>
                    <Text style={styles.expandMetaValue}>
                      Lunas {formatRupiah(keuanganLab.lunas)} · Pending{" "}
                      {formatRupiah(keuanganLab.pending)}
                    </Text>
                  </View>

                  {sesiBerlangsung.length > 0 ? (
                    <View style={styles.expandGroup}>
                      <Text style={styles.expandGroupTitle}>Sesi sedang berlangsung</Text>
                      {sesiBerlangsung.map((s) => (
                        <View key={s.id} style={styles.sessionLine}>
                          <Text style={styles.sessionName} numberOfLines={1}>
                            {s.namaPraktikum}
                            {s.modul ? ` · ${s.modul}` : ""}
                          </Text>
                          <Text style={styles.sessionTime}>{teksWaktuSesi(s)}</Text>
                        </View>
                      ))}
                    </View>
                  ) : null}

                  {sesiMendatang.length > 0 ? (
                    <View style={styles.expandGroup}>
                      <Text style={styles.expandGroupTitle}>Jadwal akan datang</Text>
                      {sesiMendatang.map((s) => (
                        <View key={s.id} style={styles.sessionLine}>
                          <Text style={styles.sessionName} numberOfLines={1}>
                            {s.namaPraktikum}
                            {s.modul ? ` · ${s.modul}` : ""}
                          </Text>
                          <Text style={styles.sessionTime}>{teksWaktuSesi(s)}</Text>
                        </View>
                      ))}
                    </View>
                  ) : null}

                  {sesiBerlangsung.length === 0 && sesiMendatang.length === 0 ? (
                    <Text style={styles.expandEmptyText}>
                      {sesiSelesai.length > 0
                        ? `Belum ada jadwal aktif. Terakhir selesai: ${sesiSelesai[0]?.namaPraktikum ?? "-"}.`
                        : "Belum ada sesi praktikum yang terjadwal di laboratorium ini."}
                    </Text>
                  ) : null}

                  {/* Tautan cepat dari kartu lab yang diperluas menuju pengaturan lab (/aslab/lab) */}
                  <TouchableOpacity
                    accessibilityRole="link"
                    activeOpacity={0.8}
                    onPress={() => router.push("/aslab/lab" as Href)}
                    style={styles.manageLinkBtn}
                  >
                    <Text style={styles.manageLinkText}>Kelola pengaturan lab →</Text>
                  </TouchableOpacity>
                </View>
              ) : null}
            </Pressable>
          );
        }}
        ListEmptyComponent={
          sedangMemuat ? undefined : kataKunci.trim() ? (
            <View style={styles.emptyBox}>
              <Text style={styles.emptyTitle}>Laboratorium tidak ditemukan</Text>
              <Text style={styles.emptyDesc}>
                Tidak ada laboratorium yang cocok dengan “{kataKunci.trim()}”.
              </Text>
              <TouchableOpacity
                accessibilityRole="button"
                onPress={() => setKataKunci("")}
                style={styles.emptyActionBtn}
              >
                <Text style={styles.emptyActionText}>Reset pencarian</Text>
              </TouchableOpacity>
            </View>
          ) : filterLab === "aktif" ? (
            <View style={styles.emptyBox}>
              <Text style={styles.emptyTitle}>Tidak ada lab yang sedang aktif</Text>
              <Text style={styles.emptyDesc}>
                Saat ini belum ada sesi praktikum yang dibuka di laboratorium mana pun.
              </Text>
              <TouchableOpacity
                accessibilityRole="button"
                onPress={() => setFilterLab("semua")}
                style={styles.emptyActionBtn}
              >
                <Text style={styles.emptyActionText}>Tampilkan semua lab</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <Empty
              title="Belum ada laboratorium"
              description="Tambahkan laboratorium pertama melalui tab Lab atau Bulk Insert."
            />
          )
        }
        ListFooterComponent={
          !sedangMemuat && (finePeriode.length > 0 || riwayatSesiPeriode.length > 0) ? (
            <View style={styles.footerSections}>
              {finePeriode.length > 0 ? (
                <View style={styles.footerBlock}>
                  <View style={styles.footerBlockHeader}>
                    <Text accessibilityRole="header" style={styles.sectionTitle}>
                      Riwayat denda
                    </Text>
                    <Text style={styles.footerPeriodTag}>{labelPeriode}</Text>
                  </View>
                  <View style={styles.listSheet}>
                    {finePeriode.slice(0, 5).map((item, index) => {
                      const lunas = item.status === "success";
                      return (
                        <View
                          key={item.id ?? `${item.sessionId}-${index}`}
                          style={[
                            styles.sheetRow,
                            index > 0 && styles.sheetRowBorder,
                          ]}
                        >
                          <View style={styles.sheetRowMain}>
                            <Text style={styles.sheetTitle} numberOfLines={1}>
                              {item.namaPraktikan || "Praktikan"} ·{" "}
                              {item.namaPraktikum || "Praktikum"}
                            </Text>
                            <Text style={styles.sheetSub} numberOfLines={1}>
                              Terlambat {item.terlambatMenit} mnt
                            </Text>
                          </View>
                          <View style={styles.sheetRowRight}>
                            <Text style={styles.sheetAmount}>
                              {formatRupiah(item.nominal)}
                            </Text>
                            <Text
                              style={[
                                styles.sheetStatus,
                                lunas ? styles.sheetStatusSuccess : styles.sheetStatusPending,
                              ]}
                            >
                              {lunas ? "Lunas" : item.status === "failed" ? "Gagal" : "Pending"}
                            </Text>
                          </View>
                        </View>
                      );
                    })}
                  </View>
                </View>
              ) : null}

              {riwayatSesiPeriode.length > 0 ? (
                <View style={styles.footerBlock}>
                  <View style={styles.footerBlockHeader}>
                    <Text accessibilityRole="header" style={styles.sectionTitle}>
                      Kegiatan selesai
                    </Text>
                    <Text style={styles.footerPeriodTag}>{labelPeriode}</Text>
                  </View>
                  <View style={styles.listSheet}>
                    {riwayatSesiPeriode.slice(0, 4).map((s, index) => (
                      <View
                        key={s.id ?? String(index)}
                        style={[
                          styles.sheetRow,
                          index > 0 && styles.sheetRowBorder,
                        ]}
                      >
                        <View style={styles.sheetRowMain}>
                          <Text style={styles.sheetTitle} numberOfLines={1}>
                            {s.namaPraktikum}
                            {s.modul ? ` · ${s.modul}` : ""}
                          </Text>
                          <Text style={styles.sheetSub} numberOfLines={1}>
                            {s.ruangan || "Laboratorium"} · {teksWaktuSesi(s)}
                          </Text>
                        </View>
                      </View>
                    ))}
                  </View>
                </View>
              ) : null}
            </View>
          ) : undefined
        }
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
    paddingHorizontal: 20,
    paddingTop: 14,
  },
  emptyWrap: { flex: 1, justifyContent: "center", padding: 24 },
  header: { marginBottom: 14, gap: 14 },
  topAppBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  datePill: {
    minHeight: 38,
    minWidth: 38,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: warna.permukaanLembut,
    borderWidth: 1,
    borderColor: warna.garis,
    alignItems: "center",
    justifyContent: "center",
  },
  datePillText: {
    color: warna.teksRedup,
    fontSize: 12,
    fontWeight: "700",
  },
  brandCenter: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  brandMark: {
    width: 28,
    height: 28,
    borderRadius: 8,
    backgroundColor: warna.utama,
    alignItems: "center",
    justifyContent: "center",
  },
  brandMarkText: {
    color: warna.utamaTeks,
    fontSize: 15,
    fontWeight: "800",
  },
  brandTitle: {
    color: warna.teks,
    fontSize: 19,
    lineHeight: 24,
    fontWeight: "800",
    letterSpacing: -0.3,
  },
  avatarChip: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: warna.permukaan,
    borderWidth: 1,
    borderColor: warna.garisKuat,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: {
    color: warna.utama,
    fontSize: 13,
    fontWeight: "800",
  },

  searchBarRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  searchInputWrap: {
    flex: 1,
    minHeight: 46,
    borderRadius: 14,
    backgroundColor: warna.permukaanLembut,
    borderWidth: 1,
    borderColor: warna.garis,
    paddingLeft: 14,
    paddingRight: 8,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  searchIcon: {
    width: 16,
    height: 16,
    position: "relative",
  },
  searchGlass: {
    width: 12,
    height: 12,
    borderRadius: 6,
    borderWidth: 1.8,
    borderColor: warna.teksRedup,
  },
  searchHandle: {
    position: "absolute",
    right: 1,
    bottom: 1,
    width: 6,
    height: 1.8,
    borderRadius: 1,
    backgroundColor: warna.teksRedup,
    transform: [{ rotate: "45deg" }],
  },
  searchInput: {
    flex: 1,
    color: warna.teks,
    fontSize: 14,
    paddingVertical: 10,
  },
  searchClearBtn: {
    width: 28,
    height: 28,
    borderRadius: radius.pil,
    alignItems: "center",
    justifyContent: "center",
  },
  searchClearText: {
    color: warna.teksRedup,
    fontSize: 18,
    lineHeight: 20,
    fontWeight: "700",
  },
  quickAddBtn: {
    width: 46,
    height: 46,
    borderRadius: 14,
    backgroundColor: warna.kartu,
    borderWidth: 1,
    borderColor: warna.garis,
    alignItems: "center",
    justifyContent: "center",
  },
  quickAddText: {
    color: warna.utama,
    fontSize: 22,
    lineHeight: 24,
    fontWeight: "600",
  },

  promoCard: {
    backgroundColor: warna.permukaan,
    borderRadius: 24,
    padding: 20,
    gap: 18,
    overflow: "hidden",
    shadowColor: warna.utama,
    shadowOpacity: 0.08,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 3,
  },
  promoBodyRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 14,
  },
  promoTextWrap: {
    flex: 1,
    gap: 6,
  },
  promoTitle: {
    color: warna.teks,
    fontSize: 23,
    lineHeight: 28,
    fontWeight: "800",
    letterSpacing: -0.4,
    fontVariant: ["tabular-nums"],
  },
  promoSubtitle: {
    color: warna.teksIsi,
    fontSize: 13,
    lineHeight: 19,
  },
  promoGraphic: {
    width: 96,
    height: 96,
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
  },
  radarRingOuter: {
    width: 92,
    height: 92,
    borderRadius: 46,
    backgroundColor: warna.permukaanLembut,
    borderWidth: 1,
    borderColor: warna.garisKuat,
    alignItems: "center",
    justifyContent: "center",
  },
  radarRingMiddle: {
    width: 66,
    height: 66,
    borderRadius: 33,
    backgroundColor: warna.latar,
    borderWidth: 1,
    borderColor: warna.garis,
    alignItems: "center",
    justifyContent: "center",
  },
  radarCore: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: warna.utama,
    alignItems: "center",
    justifyContent: "center",
  },
  radarCoreActive: {
    backgroundColor: warna.utama,
  },
  pinHead: {
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: warna.utamaTeks,
    alignItems: "center",
    justifyContent: "center",
    marginTop: -2,
  },
  pinInnerDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: warna.utama,
  },
  pinTip: {
    width: 7,
    height: 7,
    backgroundColor: warna.utamaTeks,
    transform: [{ rotate: "45deg" }],
    marginTop: -5,
    borderRadius: 1,
  },
  promoFloatTag: {
    position: "absolute",
    bottom: 0,
    right: -2,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: radius.pil,
    backgroundColor: warna.kartu,
    borderWidth: 1,
    borderColor: warna.garis,
  },
  promoFloatTagActive: {
    backgroundColor: warna.suksesLatar,
    borderColor: warna.suksesTeks,
  },
  liveDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  liveDotActive: { backgroundColor: warna.suksesTeks },
  liveDotIdle: { backgroundColor: warna.placeholder },
  promoFloatTagText: {
    color: warna.teksRedup,
    fontSize: 10,
    fontWeight: "800",
  },
  promoFloatTagTextActive: {
    color: warna.suksesTeks,
  },
  promoCta: {
    minHeight: 48,
    borderRadius: radius.pil,
    backgroundColor: warna.utama,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    paddingHorizontal: 18,
  },
  promoCtaText: {
    color: warna.utamaTeks,
    fontSize: 14,
    fontWeight: "700",
  },
  ctaTargetIcon: {
    width: 18,
    height: 18,
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
  },
  ctaTargetRing: {
    width: 12,
    height: 12,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: warna.utamaTeks,
  },
  ctaTargetDot: {
    position: "absolute",
    width: 3,
    height: 3,
    borderRadius: 1.5,
    backgroundColor: warna.utamaTeks,
  },
  ctaTargetTick: {
    position: "absolute",
    width: 1.5,
    height: 3.5,
    backgroundColor: warna.utamaTeks,
    borderRadius: 1,
  },
  ctaTickTop: { top: 0 },
  ctaTickBottom: { bottom: 0 },
  ctaTargetTickH: {
    position: "absolute",
    width: 3.5,
    height: 1.5,
    backgroundColor: warna.utamaTeks,
    borderRadius: 1,
  },
  ctaTickLeft: { left: 0 },
  ctaTickRight: { right: 0 },

  overviewCard: {
    backgroundColor: warna.kartu,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: warna.garis,
    padding: 16,
    gap: 14,
  },
  overviewHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  overviewTitle: {
    color: warna.teks,
    fontSize: 18,
    lineHeight: 24,
    fontWeight: "800",
    letterSpacing: -0.2,
  },
  tileGrid: {
    gap: 10,
  },
  tileRow: {
    flexDirection: "row",
    gap: 10,
  },
  metricTile: {
    flex: 1,
    minHeight: 88,
    borderRadius: 16,
    backgroundColor: warna.latar,
    borderWidth: 1,
    borderColor: warna.garis,
    paddingVertical: 14,
    paddingHorizontal: 14,
    justifyContent: "space-between",
    gap: 10,
  },
  metricTileSpotlight: {
    backgroundColor: warna.utama,
    borderColor: warna.utama,
  },
  tileLabel: {
    color: warna.teksRedup,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "500",
  },
  tileLabelSpotlight: {
    color: warna.permukaan,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "500",
  },
  tileValue: {
    color: warna.teks,
    fontSize: 22,
    lineHeight: 26,
    fontWeight: "800",
    letterSpacing: -0.3,
    fontVariant: ["tabular-nums"],
  },
  tileValueSpotlight: {
    color: warna.utamaTeks,
    fontSize: 22,
    lineHeight: 26,
    fontWeight: "800",
    letterSpacing: -0.3,
    fontVariant: ["tabular-nums"],
  },

  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    marginTop: 6,
  },
  sectionTitle: {
    color: warna.teks,
    fontSize: 17,
    lineHeight: 22,
    fontWeight: "800",
    letterSpacing: -0.2,
  },
  segmentWrap: {
    flexDirection: "row",
    alignItems: "center",
    padding: 3,
    borderRadius: radius.pil,
    backgroundColor: warna.permukaanLembut,
    borderWidth: 1,
    borderColor: warna.garis,
    gap: 2,
  },
  segmentPill: {
    minHeight: 30,
    paddingHorizontal: 10,
    borderRadius: radius.pil,
    alignItems: "center",
    justifyContent: "center",
  },
  segmentPillActive: {
    backgroundColor: warna.utama,
  },
  segmentPillLightActive: {
    backgroundColor: warna.kartu,
  },
  segmentText: {
    color: warna.teksRedup,
    fontSize: 11,
    fontWeight: "700",
  },
  segmentTextActive: {
    color: warna.utamaTeks,
  },
  segmentTextLightActive: {
    color: warna.utama,
  },

  separator: { height: 10 },
  labCard: {
    borderRadius: 18,
    borderWidth: 1,
    borderColor: warna.garis,
    backgroundColor: warna.kartu,
    padding: 16,
    gap: 12,
  },
  labCardActive: {
    borderColor: warna.suksesTeks,
  },
  cardPressed: { opacity: 0.92 },
  labTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  labHeadingWrap: { flex: 1, gap: 4 },
  labName: {
    color: warna.teks,
    fontSize: 16,
    lineHeight: 22,
    fontWeight: "800",
  },
  labLocationRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  miniBuilding: {
    width: 13,
    height: 14,
    borderWidth: 1.5,
    borderColor: warna.teksRedup,
    borderTopLeftRadius: 2,
    borderTopRightRadius: 2,
    paddingTop: 2,
    alignItems: "center",
    justifyContent: "space-between",
  },
  miniBuildingRow: {
    flexDirection: "row",
    gap: 2,
  },
  miniWindow: {
    width: 2,
    height: 2,
    backgroundColor: warna.teksRedup,
  },
  miniDoor: {
    width: 3,
    height: 3,
    backgroundColor: warna.teksRedup,
    borderTopLeftRadius: 1,
    borderTopRightRadius: 1,
  },
  labLocation: {
    flex: 1,
    color: warna.teksRedup,
    fontSize: 13,
    lineHeight: 18,
  },
  chevronBadge: {
    width: 30,
    height: 30,
    borderRadius: radius.pil,
    borderWidth: 1,
    borderColor: warna.garis,
    backgroundColor: warna.latar,
    alignItems: "center",
    justifyContent: "center",
  },
  chevronArrow: {
    width: 8,
    height: 8,
    borderRightWidth: 2,
    borderBottomWidth: 2,
    borderColor: warna.utama,
    transform: [{ rotate: "45deg" }],
    marginTop: -3,
  },
  chevronArrowOpen: {
    transform: [{ rotate: "-135deg" }],
    marginTop: 3,
  },
  labFooterRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: warna.garis,
  },
  statusPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.pil,
  },
  statusPillActive: { backgroundColor: warna.suksesLatar },
  statusPillIdle: { backgroundColor: warna.permukaanLembut },
  statusDot: { width: 6, height: 6, borderRadius: 3 },
  statusDotActive: { backgroundColor: warna.suksesTeks },
  statusDotIdle: { backgroundColor: warna.placeholder },
  statusPillText: { fontSize: 12, fontWeight: "700" },
  statusTextActive: { color: warna.suksesTeks },
  statusTextIdle: { color: warna.teksRedup },
  policyRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  miniClock: {
    width: 13,
    height: 13,
    borderRadius: 6.5,
    borderWidth: 1.5,
    borderColor: warna.teksRedup,
    position: "relative",
  },
  miniClockHandV: {
    position: "absolute",
    left: 4.5,
    top: 2,
    width: 1.5,
    height: 4,
    borderRadius: 1,
    backgroundColor: warna.teksRedup,
  },
  miniClockHandH: {
    position: "absolute",
    left: 4.5,
    top: 4.5,
    width: 3.5,
    height: 1.5,
    borderRadius: 1,
    backgroundColor: warna.teksRedup,
  },
  policyText: {
    color: warna.teksRedup,
    fontSize: 12,
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
  },

  expandBody: {
    marginTop: 2,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: warna.garis,
    gap: 10,
  },
  expandMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  expandMetaLabel: { color: warna.teksRedup, fontSize: 12 },
  expandMetaValue: {
    color: warna.teks,
    fontSize: 12,
    fontWeight: "700",
    textAlign: "right",
    flexShrink: 1,
    fontVariant: ["tabular-nums"],
  },
  expandGroup: { gap: 6 },
  expandGroupTitle: {
    color: warna.teksRedup,
    fontSize: 12,
    fontWeight: "700",
  },
  sessionLine: {
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: warna.latar,
    borderWidth: 1,
    borderColor: warna.garis,
    gap: 2,
  },
  sessionName: { color: warna.teks, fontSize: 13, fontWeight: "700" },
  sessionTime: { color: warna.teksRedup, fontSize: 12 },
  expandEmptyText: {
    color: warna.teksRedup,
    fontSize: 13,
    lineHeight: 19,
  },
  manageLinkBtn: {
    alignSelf: "flex-start",
    paddingVertical: 6,
  },
  manageLinkText: {
    color: warna.utama,
    fontSize: 13,
    fontWeight: "700",
  },

  emptyBox: {
    borderRadius: 18,
    borderWidth: 1,
    borderColor: warna.garis,
    backgroundColor: warna.kartu,
    padding: 20,
    alignItems: "center",
    gap: 8,
  },
  emptyTitle: { color: warna.teks, fontSize: 15, fontWeight: "800" },
  emptyDesc: {
    color: warna.teksRedup,
    fontSize: 13,
    lineHeight: 19,
    textAlign: "center",
  },
  emptyActionBtn: {
    marginTop: 6,
    minHeight: 38,
    paddingHorizontal: 16,
    borderRadius: radius.pil,
    borderWidth: 1,
    borderColor: warna.garisKuat,
    backgroundColor: warna.latar,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyActionText: { color: warna.utama, fontSize: 13, fontWeight: "700" },

  footerSections: { marginTop: 22, gap: 20 },
  footerBlock: { gap: 10 },
  footerBlockHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  footerPeriodTag: {
    color: warna.teksRedup,
    fontSize: 12,
    fontWeight: "600",
  },
  listSheet: {
    borderRadius: 18,
    borderWidth: 1,
    borderColor: warna.garis,
    backgroundColor: warna.kartu,
    overflow: "hidden",
  },
  sheetRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  sheetRowBorder: {
    borderTopWidth: 1,
    borderTopColor: warna.garis,
  },
  sheetRowMain: { flex: 1, gap: 2 },
  sheetTitle: { color: warna.teks, fontSize: 13, fontWeight: "700" },
  sheetSub: { color: warna.teksRedup, fontSize: 12 },
  sheetRowRight: { alignItems: "flex-end", gap: 2 },
  sheetAmount: {
    color: warna.utama,
    fontSize: 13,
    fontWeight: "800",
    fontVariant: ["tabular-nums"],
  },
  sheetStatus: { fontSize: 11, fontWeight: "700" },
  sheetStatusSuccess: { color: warna.suksesTeks },
  sheetStatusPending: { color: warna.peringatanTeks },

  skeletonWrap: { gap: 14 },
  skeletonHero: {
    height: 76,
    borderRadius: 18,
    backgroundColor: warna.permukaanLembut,
  },
  skeletonGrid: {
    height: 140,
    borderRadius: 18,
    backgroundColor: warna.permukaanLembut,
  },
  skeletonCard: {
    height: 96,
    borderRadius: 18,
    backgroundColor: warna.permukaanLembut,
  },
});
