/*
 * ============================================================================
 * src/app/praktikan/presensi/[sessionId].tsx — Layar Presensi Berbasis Validasi Lokasi Praktikan
 * ============================================================================
 * Peran utama (SRS-09, SRS-10, SRS-15):
 *   Menampilkan layar validasi lokasi GPS & pencatatan kehadiran untuk satu sesi praktikum milik praktikan.
 *   Memastikan praktikan benar-benar terdaftar di kelas sesi tersebut, status sesi sedang `DIBUKA`,
 *   perangkat berada di dalam radius geofence laboratorium (`useLokasiPerangkat` + `useLabSesi` + `cekDalamRadius`),
 *   lalu membuka modal `FormPresensi` untuk mengirim presensi ke backend `POST /api/presensi/catat`.
 *
 * Alur terhubung:
 *   - Masuk dari: detail sesi `/praktikan/[sesiId]` (`src/app/praktikan/[sesiId].tsx`) atau deep-link
 *     push notification `sesi_dibuka` via `RouteGuard` (`src/app/_layout.tsx`).
 *   - Membaca data: `useJadwalPraktikan` (`classes` & `sessions`), `usePresensiPraktikan` (`attendance`),
 *     `useLabSesi` (`labs/{labId}`), dan GPS perangkat (`useLokasiPerangkat`).
 *   - Menulis data: `catatPresensiPraktikan()` -> `src/lib/presensi.ts` -> `POST /api/presensi/catat`
 *     (menulis `sessions/{sessionId}/attendance/{uid}` dan otomatis menerbitkan denda di `fines` jika terlambat).
 *   - Navigasi keluar ke:
 *       * `/` (halaman masuk / root redirect jika belum login atau bukan peran PRAKTIKAN)
 *       * `/praktikan/[sesiId]` (`src/app/praktikan/[sesiId].tsx` — detail sesi)
 *       * `/praktikan/riwayat` (`src/app/praktikan/riwayat.tsx` — riwayat kehadiran)
 *       * `/praktikan` (`src/app/praktikan/index.tsx` — beranda praktikan jika `id` kosong)
 */
import { Link, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { Linking, ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { InformasiSesi } from "../../../components/asisten/InformasiSesi";
import { StatusSesi } from "../../../components/asisten/StatusSesi";
import { FormPresensi } from "../../../components/praktikan/FormPresensi";
import { KartuStatusLokasi } from "../../../components/praktikan/KartuStatusLokasi";
import { RingkasanPresensi } from "../../../components/praktikan/RingkasanPresensi";
import { ErrorBanner, Loading } from "../../../components/shared/StatusLayar";
import { useAuth } from "../../../context/AuthContext";
import { useJadwalPraktikan } from "../../../hooks/useJadwalPraktikan";
import { useLabSesi } from "../../../hooks/useLabSesi";
import { useLokasiPerangkat } from "../../../hooks/useLokasiPerangkat";
import { catatPresensiPraktikan, usePresensiPraktikan } from "../../../hooks/usePresensiPraktikan";
import { cekDalamRadius } from "../../../lib/geo";
import { radius, warna } from "../../../theme";
import type { Sesi } from "../../../types";
import {
  ambilLabIdSesi,
  BATAS_TUNGGU_LOKASI_MS,
  evaluasiPresensiLokasi,
} from "../../../utils/presensiPraktikan";

/**
 * Komponen utama layar presensi lokasi (`/praktikan/presensi/[sessionId]`).
 * Melakukan penjagaan peran lokal (hanya `PRAKTIKAN`) dan memverifikasi bahwa `sessionId`
 * benar-benar termasuk dalam daftar kelas yang diikuti praktikan sebelum merender `BagianPresensiLokasi`.
 */
export default function PresensiLokasiScreen() {
  // Membaca parameter dinamis `sessionId` dari segmen URL `/praktikan/presensi/[sessionId]`.
  const { sessionId } = useLocalSearchParams<{ sessionId?: string | string[] }>();
  // Normalisasi parameter menjadi string terpotong spasi; abaikan jika berupa array atau kosong.
  const id = typeof sessionId === "string" ? sessionId.trim() : undefined;
  // Ambil user aktif, peran aktif, dan status loading dari `AuthContext`.
  const { user, role, loading: loadingAuth } = useAuth();
  // Hanya aktifkan query Firestore bila autentikasi selesai, peran aktif adalah PRAKTIKAN, dan `id` valid.
  const uid = !loadingAuth && role === "PRAKTIKAN" && id ? user?.uid : undefined;
  // Memuat jadwal seluruh kelas yang diikuti praktikan secara real-time untuk memastikan sesi valid & milik kelasnya.
  const { sesi: daftarSesi, mapKelas, loading, error, dariCache, cobaLagi } = useJadwalPraktikan(uid);

  // Guard 1: Selama status auth masih dimuat, tampilkan indikator loading agar tidak memunculkan pesan akses ditolak palsu.
  if (loadingAuth) {
    return (
      <SafeAreaView style={styles.page} edges={["top"]}>
        <Loading />
      </SafeAreaView>
    );
  }

  // Guard 2: Tolak akses jika belum login, peran aktif bukan `PRAKTIKAN`, atau `user.uid` tidak lengkap.
  if (!user || role !== "PRAKTIKAN" || !user.uid) {
    return (
      <SafeAreaView style={styles.page} edges={["top"]}>
        <View style={styles.content}>
          <View style={styles.card}>
            <Text accessibilityRole="header" style={styles.title}>
              {!user ? "Belum masuk" : "Akses tidak tersedia"}
            </Text>
            <Text style={styles.subtitle}>
              {!user
                ? "Silakan masuk terlebih dahulu."
                : role !== "PRAKTIKAN"
                  ? "Halaman presensi ini hanya tersedia untuk akun praktikan."
                  : "Identitas akun belum lengkap. Silakan masuk ulang."}
            </Text>
          </View>
          {/* Navigasi keluar ke `/` (`src/app/index.tsx` -> diarahkan ke `/login` atau beranda peran aktif) */}
          <Link href="/" replace asChild>
            <TouchableOpacity style={styles.secondaryButton} accessibilityRole="link">
              <Text style={styles.secondaryText}>{user ? "Kembali" : "Ke halaman masuk"}</Text>
            </TouchableOpacity>
          </Link>
        </View>
      </SafeAreaView>
    );
  }

  // Keamanan anti-IDOR: hanya mencari sesi di dalam `daftarSesi` kelas milik praktikan sendiri.
  // Tidak membaca dokumen sesi asing secara langsung meskipun `sessionId` dibuka lewat deep link.
  const sesi = daftarSesi.find((item) => item.id === id);
  const kelas = sesi ? mapKelas.get(sesi.classId) : undefined;
  const kelasLabel = kelas ? `${kelas.nama} (${kelas.kode})` : undefined;
  // Tentukan rute tombol kembali: ke detail sesi `/praktikan/[sesiId]` jika `id` ada, atau fallback ke beranda `/praktikan`.
  const tujuanKembali = id
    ? ({ pathname: "/praktikan/[sesiId]", params: { sesiId: id } } as const)
    : ("/praktikan" as const);

  return (
    <SafeAreaView style={styles.page} edges={["top"]}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.topBar}>
          {/* Tombol kembali di header -> menuju `/praktikan/[sesiId]` (`src/app/praktikan/[sesiId].tsx`) atau `/praktikan` */}
          <Link href={tujuanKembali} replace asChild>
            <TouchableOpacity
              style={styles.backCircle}
              accessibilityRole="link"
              accessibilityLabel="Kembali ke detail sesi"
            >
              <Text accessible={false} style={styles.backArrow}>‹</Text>
            </TouchableOpacity>
          </Link>
          <Text accessibilityRole="header" style={styles.topTitle}>Presensi lokasi</Text>
        </View>

        {/* Cabang 1: Galat memuat jadwal praktikan -> tampilkan ErrorBanner + tombol muat ulang (`cobaLagi`) */}
        {error ? (
          <View style={styles.feedback}>
            <ErrorBanner message={error} />
            {/* Tombol aksi: memicu ulang listener `useJadwalPraktikan` */}
            <TouchableOpacity onPress={cobaLagi} style={styles.secondaryButton} accessibilityRole="button">
              <Text style={styles.secondaryText}>Coba lagi</Text>
            </TouchableOpacity>
          </View>
        ) : loading ? (
          /* Cabang 2: Jadwal sesi praktikan masih dalam proses pemuatan */
          <Loading label="Memuat informasi sesi..." />
        ) : sesi && kelas ? (
          /* Cabang 3: Sesi valid dan praktikan terdaftar di kelasnya -> tampilkan detail sesi & modul validasi GPS */
          <>
            {/* Peringatan jika data berasal dari cache offline Firestore (presensi tetap wajib koneksi server) */}
            {dariCache ? (
              <Text style={styles.cacheNotice}>
                Menampilkan data tersimpan di perangkat. Data terbaru akan dimuat saat terhubung ke server.
              </Text>
            ) : null}

            {/* Kartu informasi ringkas sesi (modul, kelas, badge status sesi, dan jadwal/ruangan) */}
            <View style={styles.card}>
              <View style={styles.cardHeader}>
                <Text style={styles.eyebrow}>
                  {[sesi.modul, kelasLabel].filter(Boolean).join(" · ").toUpperCase()}
                </Text>
                <StatusSesi status={sesi.status} />
              </View>
              <Text accessibilityRole="header" style={styles.title}>{sesi.namaPraktikum}</Text>
              <Text style={styles.subtitle}>{sesi.modul}</Text>
              <View style={styles.infoWrap}>
                <InformasiSesi sesi={sesi} kelasLabel={kelasLabel} />
              </View>
            </View>

            {/* Modul inti validasi GPS & pengiriman presensi; `key` mereset state bila user atau sesi berganti */}
            <BagianPresensiLokasi
              key={`${uid}:${id}`}
              uid={user.uid}
              sesi={sesi}
              dariCache={dariCache}
              onCobaLagiJadwal={cobaLagi}
            />

            {/* Grup tombol navigasi sekunder di bagian bawah layar */}
            <View style={styles.linkGroup}>
              {/* Tautan menuju layar detail sesi `/praktikan/[sesiId]` (`src/app/praktikan/[sesiId].tsx`) */}
              <Link href={{ pathname: "/praktikan/[sesiId]", params: { sesiId: id! } }} replace asChild>
                <TouchableOpacity style={styles.secondaryButton} accessibilityRole="link">
                  <Text style={styles.secondaryText}>Lihat detail sesi</Text>
                </TouchableOpacity>
              </Link>
              {/* Tautan menuju layar riwayat kehadiran `/praktikan/riwayat` (`src/app/praktikan/riwayat.tsx`) */}
              <Link href="/praktikan/riwayat" asChild>
                <TouchableOpacity style={styles.secondaryButton} accessibilityRole="link">
                  <Text style={styles.secondaryText}>Lihat riwayat kehadiran</Text>
                </TouchableOpacity>
              </Link>
            </View>
          </>
        ) : (
          /* Cabang 4: Sesi tidak ada di daftar kelas praktikan (ID salah atau bukan peserta kelas) */
          <View style={styles.card}>
            <Text style={styles.eyebrow}>PRESENSI PRAKTIKUM</Text>
            <Text accessibilityRole="header" style={styles.title}>Sesi tidak tersedia</Text>
            <Text style={styles.subtitle}>
              Sesi tidak ditemukan atau kamu tidak terdaftar sebagai peserta kelasnya.
            </Text>
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

/**
 * Subkomponen inti yang mengelola seluruh alur presensi lokasi:
 *   1. Memantau apakah praktikan sudah tercatat hadir di subkoleksi `attendance` (`usePresensiPraktikan`).
 *   2. Mengambil koordinat & radius laboratorium sesi dari koleksi `labs` (`useLabSesi`).
 *   3. Mengaktifkan sensor GPS perangkat (`useLokasiPerangkat`) hanya saat sesi `DIBUKA` dan belum hadir.
 *   4. Mengevaluasi kelayakan presensi (`evaluasiPresensiLokasi` + `cekDalamRadius`) & menangani timeout GPS.
 *   5. Membuka `FormPresensi` dan mengirim payload ke `catatPresensiPraktikan()` -> `POST /api/presensi/catat`.
 */
export function BagianPresensiLokasi({
  uid,
  sesi,
  dariCache,
  onCobaLagiJadwal,
}: {
  uid: string;
  sesi: Sesi;
  dariCache: boolean;
  onCobaLagiJadwal: () => void;
}) {
  // State kontrol buka/tutup modal formulir konfirmasi presensi (`FormPresensi`).
  const [formTerbuka, setFormTerbuka] = useState(false);
  // Penghitung percobaan pencarian GPS; dinaikkan tiap kali user menekan "Minta izin" atau "Muat ulang lokasi" agar timer timeout ter-reset.
  const [percobaanLokasi, setPercobaanLokasi] = useState(0);
  // Menyimpan nomor `percobaanLokasi` yang mengalami timeout GPS agar UI menampilkan tombol muat ulang lokasi.
  const [timeoutUntukPercobaan, setTimeoutUntukPercobaan] = useState<number | null>(null);

  // Langganan real-time catatan presensi praktikan untuk sesi ini (`sessions/{sesi.id}/attendance/{uid}`).
  const hasil = usePresensiPraktikan(uid, sesi.id ? [sesi.id] : []);
  const presensi = sesi.id ? hasil.catatan.get(sesi.id) : undefined;
  // Ekstrak `labId` dari dokumen sesi, lalu dengarkan koordinat & radius lab di `labs/{labId}`.
  const labId = ambilLabIdSesi(sesi);
  const labState = useLabSesi(labId);

  // Hemat baterai & privasi: sensor GPS hanya dinyalakan bila sesi sedang `DIBUKA`, belum presensi, dan `labId` tersedia.
  const lokasiAktif = sesi.status === "DIBUKA" && !presensi && Boolean(labId);
  const lokasi = useLokasiPerangkat(lokasiAktif);
  // Flag menandakan GPS masih mencari fix awal (belum ada koordinat yang masuk).
  const sedangMencariLokasi = lokasiAktif && lokasi.status === "memuat" && !lokasi.koordinat;
  // Timeout dianggap aktif hanya untuk siklus `percobaanLokasi` yang sedang berjalan saat ini.
  const lokasiTimeout = sedangMencariLokasi && timeoutUntukPercobaan === percobaanLokasi;

  /**
   * Effect Timer Batas Tunggu Sinyal GPS:
   * Jika pencarian lokasi melebihi `BATAS_TUNGGU_LOKASI_MS` tanpa mendapat koordinat,
   * tandai percobaan ini sebagai timeout agar `KartuStatusLokasi` menampilkan opsi pemulihan ("Muat ulang lokasi").
   */
  useEffect(() => {
    if (!sedangMencariLokasi) return;
    const targetPercobaan = percobaanLokasi;
    const timer = setTimeout(() => {
      setTimeoutUntukPercobaan(targetPercobaan);
    }, BATAS_TUNGGU_LOKASI_MS);
    return () => clearTimeout(timer);
  }, [sedangMencariLokasi, percobaanLokasi]);

  /**
   * Evaluasi terpadu kelayakan presensi (`src/utils/presensiPraktikan.ts`):
   * Menggabungkan status sesi (`DIBUKA`), koneksi server (tidak offline/cache), kelengkapan data lab,
   * status izin GPS, timeout GPS, serta hasil perhitungan jarak Haversine (`cekDalamRadius`).
   */
  const evaluasi = evaluasiPresensiLokasi({
    sesi,
    presensi,
    presensiLoading: hasil.loading,
    presensiError: hasil.error,
    dariCache: dariCache || hasil.dariCache || labState.dariCache,
    lab: labState.lab,
    labLoading: labState.loading,
    labError: labState.error,
    lokasi,
    lokasiTimeout,
    cekDalamRadius,
  });

  // Aksi tombol "Izinkan lokasi": naikkan counter percobaan untuk mereset timer timeout lalu minta izin OS.
  const mintaIzinLokasi = () => {
    setPercobaanLokasi((nilai) => nilai + 1);
    lokasi.mintaIzin();
  };

  // Aksi tombol "Muat ulang lokasi": naikkan counter percobaan lalu ambil ulang pembacaan GPS terbaru perangkat.
  const muatUlangLokasi = () => {
    setPercobaanLokasi((nilai) => nilai + 1);
    lokasi.muatUlang();
  };

  // Aksi tombol "Buka pengaturan": arahkan pengguna ke layar Settings OS untuk mengaktifkan izin lokasi yang ditolak permanen.
  const bukaPengaturan = () => {
    void Linking.openSettings().catch(() => {});
  };

  // Aksi tombol "Coba lagi": muat ulang serentak seluruh sumber data Firestore (jadwal, catatan presensi, dan data lab).
  const cobaLagiData = () => {
    onCobaLagiJadwal();
    hasil.cobaLagi();
    labState.cobaLagi();
  };

  // Cabang A: Galat saat membaca status kehadiran praktikan dari Firestore -> tampilkan ErrorBanner & tombol coba lagi.
  if (hasil.error) {
    return (
      <View style={styles.card}>
        <Text accessibilityRole="header" style={styles.sectionTitle}>Kehadiran & lokasi</Text>
        <View style={styles.feedback}>
          <ErrorBanner message={hasil.error} />
          {/* Tombol muat ulang listener catatan presensi praktikan */}
          <TouchableOpacity onPress={hasil.cobaLagi} style={styles.secondaryButton} accessibilityRole="button">
            <Text style={styles.secondaryText}>Coba lagi</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  // Cabang B: Masih memeriksa apakah praktikan sudah pernah melakukan presensi pada sesi ini.
  if (hasil.loading) {
    return (
      <View style={styles.card}>
        <Text accessibilityRole="header" style={styles.sectionTitle}>Kehadiran & lokasi</Text>
        <Loading label="Memeriksa kehadiranmu..." />
      </View>
    );
  }

  // Cabang C: Praktikan SUDAH tercatat hadir -> tampilkan ringkasan presensi (waktu, status ketepatan, jarak, & info denda bila terlambat).
  if (presensi) {
    return (
      <View style={styles.card}>
        <Text accessibilityRole="header" style={styles.sectionTitle}>Status kehadiran</Text>
        <RingkasanPresensi presensi={presensi} tertunda={hasil.tertunda.has(sesi.id ?? "")} />
      </View>
    );
  }

  // Cabang D: Belum presensi -> tampilkan status validasi GPS, tombol pembuka modal, dan `FormPresensi`.
  return (
    <View style={styles.card}>
      <Text accessibilityRole="header" style={styles.sectionTitle}>Validasi lokasi & presensi</Text>
      <View style={styles.feedback}>
        {/* Kartu status validasi GPS (jarak ke lab, akurasi, dan tombol aksi pemulihan izin/GPS/data) */}
        <KartuStatusLokasi
          evaluasi={evaluasi}
          lab={labState.lab}
          onMintaIzin={mintaIzinLokasi}
          onMuatUlangLokasi={muatUlangLokasi}
          onBukaPengaturan={bukaPengaturan}
          onCobaLagiData={cobaLagiData}
        />

        {/* Tombol utama: hanya aktif bila `evaluasi.bisaPresensi === true` (di dalam radius lab, sesi DIBUKA, dan online);
            mengetuk tombol ini membuka modal `FormPresensi` untuk memasukkan catatan & kode presensi */}
        <TouchableOpacity
          onPress={() => setFormTerbuka(true)}
          disabled={!evaluasi.bisaPresensi}
          accessibilityRole="button"
          accessibilityState={{ disabled: !evaluasi.bisaPresensi }}
          style={[styles.actionButton, !evaluasi.bisaPresensi && styles.disabled]}
        >
          <Text style={styles.actionText}>Presensi sekarang</Text>
        </TouchableOpacity>
      </View>

      {/* Modal formulir konfirmasi presensi (input catatan + kode presensi 6 karakter).
          Alur pengiriman `onSubmit`:
            1. Validasi ulang ID sesi, kelayakan lokasi (`evaluasi.bisaPresensi`), koordinat GPS, dan `akurasiMeter`.
            2. Panggil `catatPresensiPraktikan()` (`src/hooks/usePresensiPraktikan.ts`) -> `catatPresensi()` (`src/lib/presensi.ts`)
               -> `POST /api/presensi/catat` via Firebase Bearer Token (`src/lib/backend.ts`).
            3. Server memverifikasi geofence + kode + grace period, menulis dokumen `attendance/{uid}`, dan listener
               real-time `usePresensiPraktikan` otomatis mengganti kartu ini menjadi `RingkasanPresensi`. */}
      <FormPresensi
        sesi={sesi}
        visible={formTerbuka}
        pesanNonaktif={evaluasi.pesanNonaktif}
        onClose={() => setFormTerbuka(false)}
        onSubmit={async (catatan, kodePresensiInput) => {
          // Guard 1: Pastikan dokumen sesi memiliki ID yang valid.
          if (!sesi.id) throw new Error("Identitas sesi tidak valid.");
          // Guard 2: Pastikan kondisi lokasi & kelayakan masih terpenuhi tepat saat tombol kirim ditekan.
          if (!evaluasi.bisaPresensi || !lokasi.koordinat) {
            throw new Error(evaluasi.pesanNonaktif ?? "Lokasi perangkat belum siap untuk presensi.");
          }
          // Guard 3: Pastikan nilai `akurasiMeter` tersedia untuk ikut diverifikasi oleh backend `/api/presensi/catat`.
          const akurasiMeter = lokasi.koordinat.akurasiMeter ?? lokasi.akurasiMeter;
          if (akurasiMeter == null) {
            throw new Error("Lokasi perangkat belum tersedia.");
          }
          // Kirim payload presensi (catatan, kode opsional, dan koordinat GPS + akurasi) ke server melalui `catatPresensiPraktikan`.
          await catatPresensiPraktikan({
            uid,
            sesiId: sesi.id,
            catatan,
            ...(kodePresensiInput ? { kodePresensi: kodePresensiInput } : {}),
            koordinat: {
              latitude: lokasi.koordinat.latitude,
              longitude: lokasi.koordinat.longitude,
              akurasiMeter,
            },
          });
        }}
      />
    </View>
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
    paddingBottom: 116,
  },
  topBar: { flexDirection: "row", alignItems: "center", gap: 14, marginBottom: 20 },
  backCircle: {
    width: 44,
    height: 44,
    borderRadius: radius.pil,
    backgroundColor: warna.kartuKaca,
    borderWidth: 1,
    borderColor: warna.garis,
    alignItems: "center",
    justifyContent: "center",
  },
  backArrow: { color: warna.utama, fontSize: 26, lineHeight: 28, marginTop: -2 },
  topTitle: { flex: 1, color: warna.teks, fontSize: 22, lineHeight: 28, fontWeight: "800" },
  card: {
    backgroundColor: warna.kartuKaca,
    borderWidth: 1,
    borderColor: warna.garis,
    borderRadius: radius.kartu,
    padding: 20,
    marginBottom: 16,
  },
  cardHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    marginBottom: 10,
  },
  eyebrow: {
    flex: 1,
    color: warna.teksRedup,
    fontSize: 12,
    lineHeight: 18,
    fontWeight: "700",
    letterSpacing: 0.6,
  },
  title: { color: warna.teks, fontSize: 24, lineHeight: 32, fontWeight: "800" },
  subtitle: { color: warna.teksIsi, fontSize: 14, lineHeight: 22, marginTop: 4 },
  infoWrap: { marginTop: 14 },
  sectionTitle: {
    color: warna.teks,
    fontSize: 18,
    lineHeight: 26,
    fontWeight: "800",
    marginBottom: 14,
  },
  cacheNotice: {
    color: warna.peringatanTeks,
    fontSize: 13,
    lineHeight: 21,
    marginBottom: 16,
  },
  feedback: { gap: 14 },
  actionButton: {
    minHeight: 52,
    padding: 14,
    borderRadius: radius.pil,
    backgroundColor: warna.utama,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 4,
  },
  actionText: { color: warna.utamaTeks, fontSize: 15, fontWeight: "700" },
  linkGroup: { gap: 10, marginTop: 4 },
  secondaryButton: {
    minHeight: 50,
    paddingHorizontal: 16,
    borderRadius: radius.pil,
    borderWidth: 1,
    borderColor: warna.garis,
    backgroundColor: warna.kartuKaca,
    alignItems: "center",
    justifyContent: "center",
  },
  secondaryText: { color: warna.utama, fontSize: 14, fontWeight: "700" },
  disabled: { opacity: 0.5 },
});
