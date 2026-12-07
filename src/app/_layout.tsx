/*
 * ============================================================================
 * src/app/_layout.tsx — Root Layout, Penjaga Rute Global (RouteGuard), & Handler Push Notification
 * ============================================================================
 * Peran utama:
 *   1. Membungkus seluruh pohon navigasi Expo Router dengan `AuthProvider` (`src/context/AuthContext.tsx`).
 *   2. Menjalankan `RouteGuard` yang menyinkronkan status login Firebase Auth dan peran aktif
 *      (`ASLAB`, `ASISTEN`, `PRAKTIKAN`) agar pengguna hanya dapat mengakses rute yang sesuai haknya:
 *      `/login`, `/register`, `/pilih-peran`, `/peta`, `/aslab/*`, `/asisten/*`, dan `/praktikan/*`.
 *   3. Menangani seluruh 3 siklus hidup Push Notification FCM (`src/lib/notifikasi.ts`, SRS-14):
 *      - Foreground: menampilkan banner melayang (floating alert) yang dapat diketuk untuk navigasi.
 *      - Background: menangkap ketukan notifikasi dari panel notifikasi sistem dan mengarahkan ke rute target.
 *      - Quit (cold start): membaca notifikasi pembuka aplikasi via `ambilNotifikasiAwal()` dan menavigasi
 *        setelah sesi autentikasi siap.
 *
 * Alur terhubung:
 *   - Membaca status user & peran aktif dari `useAuth()` (`src/context/AuthContext.tsx`).
 *   - Menerima payload notifikasi FCM dari `src/lib/notifikasi.ts` dan memvalidasi keamanan rutenya
 *     melalui whitelist regex `ambilRuteNotifikasi()` di `src/utils/aktivitasLab.ts`.
 *   - Menavigasi ke layar tujuan menggunakan Expo Router (`router.replace` / `router.push`).
 */
import { Stack, usePathname, useRouter, type Href } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AuthProvider, useAuth } from "../context/AuthContext";
import { ambilNotifikasiAwal, dengarkanNotifikasi } from "../lib/notifikasi";
import { radius, warna } from "../theme";
import { ambilRuteNotifikasi } from "../utils/aktivitasLab";

/** Struktur data banner notifikasi melayang yang ditampilkan saat push masuk dalam kondisi foreground. */
interface BannerNotifikasi {
  judul: string;
  isi: string;
  /** Rute internal Expo Router yang sudah lolos validasi whitelist, atau `null` jika tidak memiliki tujuan navigasi. */
  rute: string | null;
}

/**
 * Penjaga rute global (RouteGuard) yang menjaga isolasi akses antar-peran
 * (`ASLAB`, `ASISTEN`, `PRAKTIKAN`) serta menghubungkan deep-link dari push notification FCM.
 */
function RouteGuard() {
  // Ambil profil user tersinkron, peran aktif saat ini, status pemuatan auth, dan aksi ganti peran aktif.
  const { user, role, loading, pilihPeran } = useAuth();
  // Pathname aktif di Expo Router (mis. "/login", "/praktikan/presensi/abc", "/asisten").
  const pathname = usePathname();
  const router = useRouter();
  // Inset safe-area (notch / status bar) agar banner notifikasi tidak tertutup bagian atas layar.
  const insets = useSafeAreaInsets();
  // State banner foreground; bernilai `null` saat tersembunyi dan berisi data notif saat ditampilkan.
  const [banner, setBanner] = useState<BannerNotifikasi | null>(null);
  // Ref penyimpan sementara rute deep-link notifikasi apabila notif diketuk sebelum proses auth/peran selesai dimuat.
  const ruteNotifTertundaRef = useRef<string | null>(null);
  // Ref penjaga agar `ambilNotifikasiAwal()` (kondisi quit/cold start) hanya diproses tepat satu kali per siklus hidup aplikasi.
  const initialHandledRef = useRef(false);

  // Pengelompokan rute publik/bersama untuk memudahkan evaluasi guard akses di bawah.
  const isAuthRoute = pathname === "/login" || pathname === "/register";
  const isRoleRoute = pathname === "/pilih-peran";
  const isSharedRoute = pathname.startsWith("/peta");

  /**
   * Membuka rute tujuan dari push notification setelah memverifikasi hak peran pengguna.
   * - Jika target mengarah ke `/aslab/*`: hanya diizinkan untuk akun dengan `user.role === "ASLAB"`.
   * - Jika target mengarah ke `/asisten/*`: hanya diizinkan untuk akun dengan `user.role === "ASISTEN"`.
   * - Jika target mengarah ke `/praktikan/*`: diizinkan untuk `PRAKTIKAN` maupun `ASISTEN` yang sedang
   *   mengikuti kelas sebagai praktikan (ditolak untuk `ASLAB`), lalu peran aktif otomatis dialihkan
   *   via `pilihPeran(...)` sebelum memanggil `router.push(target)`.
   */
  const bukaRuteNotifikasi = useCallback(
    (target: string) => {
      if (target.startsWith("/aslab")) {
        // Blokir jika akun bukan ASLAB; jika ASLAB tapi sedang tidak di mode ASLAB, aktifkan peran ASLAB dulu.
        if (user?.role !== "ASLAB") return;
        if (role !== "ASLAB") pilihPeran("ASLAB");
      } else if (target.startsWith("/asisten")) {
        // Blokir jika akun bukan ASISTEN; pastikan mode peran aktif disetel ke ASISTEN sebelum berpindah layar.
        if (user?.role !== "ASISTEN") return;
        if (role !== "ASISTEN") pilihPeran("ASISTEN");
      } else if (target.startsWith("/praktikan")) {
        // Akun ASLAB tidak memiliki layar praktikan; akun PRAKTIKAN/ASISTEN otomatis beralih ke mode PRAKTIKAN.
        if (user?.role === "ASLAB") return;
        if (role !== "PRAKTIKAN") pilihPeran("PRAKTIKAN");
      }
      // Arahkan ke layar tujuan (mis. `/praktikan/presensi/[sessionId]`, `/praktikan/denda`, atau `/asisten/izin/[id]`).
      router.push(target as Href);
    },
    [pilihPeran, role, router, user?.role],
  );

  /**
   * Effect 1 — Guard Autentikasi & Isolasi Peran Global:
   * Dijalankan setiap kali status `loading`, `user`, `role`, atau `pathname` berubah.
   * Memastikan pengguna selalu berada di zona rute yang sah dan memproses antrean deep-link tertunda.
   */
  useEffect(() => {
    // 1. Tahan seluruh keputusan redirect selama status Firebase Auth & profil Firestore masih dimuat.
    if (loading) return;

    // 2. Guard belum login: pengguna anonim yang mencoba masuk rute privat langsung dipaksa ke `/login` (`src/app/login.tsx`).
    if (!user && !isAuthRoute) {
      router.replace("/login");
      return;
    }

    // 3. Guard pasca-login di layar auth (`/login` atau `/register`):
    //    Jika ada deep-link notifikasi yang menunggu, langsung buka targetnya;
    //    jika tidak ada, arahkan ke `/pilih-peran` (`src/app/pilih-peran.tsx`).
    if (user && role && isAuthRoute) {
      const target = ruteNotifTertundaRef.current;
      if (target) {
        ruteNotifTertundaRef.current = null;
        bukaRuteNotifikasi(target);
        return;
      }
      router.replace("/pilih-peran");
      return;
    }

    // 4. Proses rute notifikasi tertunda (mis. dari kondisi quit/cold start) begitu `user` dan `role` sudah tersedia.
    if (user && role && ruteNotifTertundaRef.current) {
      const target = ruteNotifTertundaRef.current;
      ruteNotifTertundaRef.current = null;
      bukaRuteNotifikasi(target);
      return;
    }

    // 5. Rute bersama (`/pilih-peran` dan `/peta/*`) boleh diakses oleh semua peran yang sudah login.
    if (isRoleRoute || isSharedRoute) return;

    // 6. Guard peran ASLAB: cegah akses ke layar `/asisten/*` atau `/praktikan/*`, paksa kembali ke `/aslab` (`src/app/aslab/index.tsx`).
    if (user && role === "ASLAB" && (pathname.startsWith("/asisten") || pathname.startsWith("/praktikan"))) {
      router.replace("/aslab" as Href);
      return;
    }

    // 7. Guard peran ASISTEN: cegah akses ke layar `/aslab/*` atau `/praktikan/*`, paksa kembali ke `/asisten` (`src/app/asisten/index.tsx`).
    if (user && role === "ASISTEN" && (pathname.startsWith("/aslab") || pathname.startsWith("/praktikan"))) {
      router.replace("/asisten");
      return;
    }

    // 8. Guard peran PRAKTIKAN: cegah akses ke layar `/aslab/*` atau `/asisten/*`, paksa kembali ke `/praktikan` (`src/app/praktikan/index.tsx`).
    if (user && role === "PRAKTIKAN" && (pathname.startsWith("/aslab") || pathname.startsWith("/asisten"))) {
      router.replace("/praktikan");
    }
  }, [
    bukaRuteNotifikasi,
    isAuthRoute,
    isRoleRoute,
    isSharedRoute,
    loading,
    pathname,
    role,
    router,
    user,
  ]);

  /**
   * Effect 2 — Listener Push Notification FCM untuk 3 Kondisi Aplikasi (SRS-14):
   * Hanya aktif setelah pengguna login (`user?.uid` tersedia).
   *   1. Foreground (`onMessage`): aplikasi sedang terbuka -> tampilkan floating banner di bagian atas layar.
   *   2. Background (`onNotificationOpenedApp`): pengguna mengetuk notif dari background -> navigasi langsung atau tunda.
   *   3. Quit / Cold Start (`getInitialNotification`): aplikasi dibuka dari kondisi mati total lewat notif -> proses sekali.
   */
  useEffect(() => {
    // Jangan pasang listener notifikasi sebelum pengguna terautentikasi.
    if (!user?.uid) return;

    // Helper penjadwalan navigasi: langsung buka jika sesi auth & peran sudah siap di luar layar login,
    // atau simpan ke `ruteNotifTertundaRef` agar dieksekusi oleh Effect 1 sesaat setelah auth selesai.
    const jadwalkanNavigasiNotifikasi = (rute: string | null) => {
      if (!rute) return;
      if (!loading && role && !isAuthRoute) {
        bukaRuteNotifikasi(rute);
      } else {
        ruteNotifTertundaRef.current = rute;
      }
    };

    // Pasang listener FCM foreground & background melalui `src/lib/notifikasi.ts`.
    const berhenti = dengarkanNotifikasi(
      // [KONDISI 1: FOREGROUND] Push tiba saat pengguna sedang aktif membuka aplikasi -> tampilkan banner in-app.
      (pesan) => {
        const judul = pesan.notification?.title?.trim() || "Pemberitahuan HadirLab";
        const isi = pesan.notification?.body?.trim() || "Ada pembaruan kegiatan praktikum.";
        // Validasi rute dari `pesan.data.route` terhadap whitelist di `src/utils/aktivitasLab.ts`.
        const rute = ambilRuteNotifikasi(pesan);
        setBanner({ judul, isi, rute });
      },
      // [KONDISI 2: BACKGROUND] Aplikasi berada di latar belakang lalu dibuka via ketukan notifikasi -> jadwalkan deep-link.
      (pesan) => {
        const rute = ambilRuteNotifikasi(pesan);
        jadwalkanNavigasiNotifikasi(rute);
      },
    );

    // [KONDISI 3: QUIT / COLD START] Cek apakah aplikasi diluncurkan dari keadaan tertutup penuh oleh ketukan notifikasi.
    // Dibatasi `initialHandledRef` agar hanya dieksekusi sekali dan tidak terpicu ulang saat re-render.
    if (!initialHandledRef.current) {
      initialHandledRef.current = true;
      void ambilNotifikasiAwal()
        .then((pesanAwal) => {
          const rute = ambilRuteNotifikasi(pesanAwal);
          if (rute) jadwalkanNavigasiNotifikasi(rute);
        })
        .catch(() => {});
    }

    // Bersihkan listener FCM saat efek di-unmount atau dependensi berubah.
    return berhenti;
  }, [bukaRuteNotifikasi, isAuthRoute, loading, role, user?.uid]);

  // Tahan render pohon layar sementara auth memuat atau redirect sedang berjalan untuk mencegah kedipan (flash) layar ilegal.
  if (loading || (!user && !isAuthRoute) || (user && role && isAuthRoute)) {
    return null;
  }

  return (
    <View style={styles.root}>
      {/* Navigator utama Expo Router yang merender seluruh rute di bawah `src/app/` tanpa header native default */}
      <Stack
        screenOptions={{ headerShown: false, contentStyle: { backgroundColor: warna.latar } }}
      />
      {/* Overlay banner notifikasi foreground: mengetuk kartu akan menutup banner lalu menavigasi ke `banner.rute` via `bukaRuteNotifikasi` */}
      {banner ? (
        <View
          accessibilityRole="alert"
          style={[styles.bannerWrap, { top: Math.max(insets.top, 12) + 8 }]}
        >
          {/* Area ketuk utama banner: navigasi ke layar target notifikasi (mis. `/praktikan/presensi/[sessionId]` atau `/praktikan/denda`) */}
          <Pressable
            style={styles.bannerCard}
            onPress={() => {
              const target = banner.rute;
              setBanner(null);
              if (target) bukaRuteNotifikasi(target);
            }}
          >
            <View style={styles.bannerTextWrap}>
              <Text style={styles.bannerTitle}>{banner.judul}</Text>
              <Text style={styles.bannerBody} numberOfLines={2}>
                {banner.isi}
              </Text>
              {banner.rute ? (
                <Text style={styles.bannerHint}>Ketuk untuk membuka</Text>
              ) : null}
            </View>
            {/* Tombol tutup (✕): menyembunyikan banner notifikasi tanpa berpindah layar */}
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Tutup pemberitahuan"
              onPress={() => setBanner(null)}
              style={styles.bannerClose}
            >
              <Text style={styles.bannerCloseText}>✕</Text>
            </TouchableOpacity>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

/**
 * Komponen root aplikasi Expo Router (`src/app/_layout.tsx`).
 * Menyediakan `AuthContext` (`AuthProvider`) di tingkat paling atas agar `RouteGuard`
 * dan seluruh layar di bawahnya dapat mengakses state login, profil Firestore, dan peran aktif.
 */
export default function RootLayout() {
  return (
    <AuthProvider>
      <RouteGuard />
    </AuthProvider>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  bannerWrap: {
    position: "absolute",
    left: 16,
    right: 16,
    zIndex: 100,
    alignItems: "center",
  },
  bannerCard: {
    width: "100%",
    maxWidth: 600,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: warna.utama,
    borderRadius: radius.kecil,
    paddingVertical: 14,
    paddingHorizontal: 16,
    shadowColor: warna.utama,
    shadowOpacity: 0.25,
    shadowRadius: 12,
    elevation: 6,
  },
  bannerTextWrap: { flex: 1, gap: 2 },
  bannerTitle: { color: warna.utamaTeks, fontSize: 14, fontWeight: "800" },
  bannerBody: { color: warna.permukaan, fontSize: 13, lineHeight: 18 },
  bannerHint: { color: warna.aksen, fontSize: 11, fontWeight: "700", marginTop: 2 },
  bannerClose: {
    width: 32,
    height: 32,
    borderRadius: radius.pil,
    alignItems: "center",
    justifyContent: "center",
  },
  bannerCloseText: { color: warna.utamaTeks, fontSize: 14, fontWeight: "700" },
});