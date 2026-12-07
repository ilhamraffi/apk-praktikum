/*
 * ============================================================================
 * src/utils/aktivitasLab.ts — Utilitas Peta Laboratorium (OSM), Ringkasan Aktivitas Lab, & Whitelist Rute Notifikasi
 * ============================================================================
 * Peran utama:
 *   1. Fungsi murni (pure functions) untuk mencocokkan sesi praktikum dengan laboratorium,
 *      merangkum praktikum yang sedang berlangsung (`DIBUKA`) dan praktikum berikutnya (`BELUM_DIBUKA`) (SRS-13).
 *   2. Perhitungan proyeksi peta Web Mercator (konversi lat/lng <-> piksel dunia), penyusunan grid 3x3 tile
 *      OpenStreetMap, dan proyeksi koordinat pin ke persentase kanvas (SRS-12).
 *   3. Validasi keamanan whitelist rute deep-link (`RUTE_NOTIFIKASI_VALID` + `ambilRuteNotifikasi`) agar
 *      payload `data.route` dari FCM hanya dapat mengarahkan navigasi ke layar internal yang sah (SRS-14/15).
 *
 * Alur terhubung:
 *   - Dipakai oleh layar peta laboratorium (`src/app/peta.tsx`) dan komponen kanvas peta OSM.
 *   - Dipakai oleh `RouteGuard` di `src/app/_layout.tsx` untuk memvalidasi rute dari payload push notification
 *     yang dikirim oleh backend (`backend/api/notifikasi/kirim.ts`, `catat.ts`, `webhook.ts`).
 */
import type { Kelas, Lab, Sesi } from "../types";
import { keDate, teksWaktuSesi, urutkanSesi } from "./waktuSesi";

/** Pembungkus satu dokumen sesi beserta label kelas siap tampil (mis. "Pemrograman Web (IF-A)"). */
export interface SesiDenganKelas {
  sesi: Sesi;
  kelasLabel: string;
}

/** Hasil ringkasan aktivitas satu laboratorium untuk panel informasi pada layar Peta Laboratorium. */
export interface RingkasanAktivitasLab {
  /** Daftar seluruh sesi yang saat ini berstatus `DIBUKA` di laboratorium tersebut. */
  berlangsung: SesiDenganKelas[];
  /** Satu sesi `BELUM_DIBUKA` dengan jadwal terdekat yang akan segera dimulai. */
  berikutnya: SesiDenganKelas | null;
  /** Total seluruh sesi yang terhubung ke laboratorium ini. */
  totalSesi: number;
}

/**
 * Mengecek apakah sebuah sesi praktikum terkait dengan dokumen laboratorium tertentu.
 * Prioritas pencocokan:
 *   1. Cocokkan referensi eksplisit `sesi.labId === lab.id` (data standar saat ini).
 *   2. Fallback: bila `sesi.labId` kosong (data lama), bandingkan `sesi.ruangan` vs `lab.nama` secara case-insensitive.
 */
export function sesiCocokDenganLab(sesi: Sesi, lab: Lab): boolean {
  const labIdSesi = typeof sesi.labId === "string" ? sesi.labId.trim() : "";
  const idLab = typeof lab.id === "string" ? lab.id.trim() : "";
  // Jalur utama: kedua dokumen memiliki ID lab -> bandingkan secara persis.
  if (idLab && labIdSesi) {
    return labIdSesi === idLab;
  }
  // Jalur fallback untuk sesi lawas tanpa `labId`: cocokkan nama ruangan secara case-insensitive.
  if (!labIdSesi && lab.nama?.trim() && sesi.ruangan?.trim()) {
    return sesi.ruangan.trim().toLowerCase() === lab.nama.trim().toLowerCase();
  }
  return false;
}

/**
 * Membentuk label tampilan kelas dari map dokumen Firestore `classes/{classId}`.
 * Format: `"Nama Kelas (KODE)"` jika kode kelas tersedia, atau fallback ke `fallbackNama` / `"Kelas praktikum"`.
 */
export function formatLabelKelas(
  classId: string,
  mapKelas: ReadonlyMap<string, Kelas>,
  fallbackNama?: string,
): string {
  const kelas = mapKelas.get(classId);
  if (kelas) {
    return kelas.kode ? `${kelas.nama} (${kelas.kode})` : kelas.nama;
  }
  return fallbackNama?.trim() || "Kelas praktikum";
}

/**
 * SRS-13: Merangkum aktivitas sebuah laboratorium menjadi:
 *   - `berlangsung`: semua sesi berstatus `DIBUKA` di lab tersebut.
 *   - `berikutnya`: satu sesi berstatus `BELUM_DIBUKA` terdekat yang belum melewati waktu selesai.
 */
export function ringkasAktivitasLab(
  lab: Lab | null | undefined,
  daftarSesi: readonly Sesi[],
  mapKelas: ReadonlyMap<string, Kelas>,
  sekarang: Date = new Date(),
): RingkasanAktivitasLab {
  // Jika belum ada lab terpilih, kembalikan ringkasan kosong.
  if (!lab) {
    return { berlangsung: [], berikutnya: null, totalSesi: 0 };
  }

  const waktuSekarang = sekarang.getTime();
  // Filter hanya sesi milik lab ini, lalu urutkan secara kronologis menggunakan `urutkanSesi`.
  const sesiLab = daftarSesi
    .filter((item) => sesiCocokDenganLab(item, lab))
    .slice()
    .sort((a, b) => urutkanSesi(a, b, waktuSekarang));

  // Helper pembungkus sesi + label kelas agar tidak berulang.
  const bungkus = (sesi: Sesi): SesiDenganKelas => ({
    sesi,
    kelasLabel: formatLabelKelas(sesi.classId, mapKelas, sesi.namaPraktikum),
  });

  // Ambil semua sesi yang sedang aktif dibuka presensinya.
  const berlangsung = sesiLab
    .filter((item) => item.status === "DIBUKA")
    .map(bungkus);

  // Kumpulkan semua kandidat sesi terjadwal yang belum dibuka.
  const calonBerikutnya = sesiLab.filter((item) => item.status === "BELUM_DIBUKA");

  // Prioritaskan sesi BELUM_DIBUKA yang waktunya >= sekarang (atau sesi terdekat jika sudah lewat/tanpa timestamp).
  const akanDatang = calonBerikutnya.filter((item) => {
    const selesai = keDate(item.selesai) ?? keDate(item.mulai);
    return !selesai || selesai.getTime() >= waktuSekarang;
  });

  // Pilih sesi terdekat yang akan datang; jika semua sudah terlewat, fallback ke kandidat pertama.
  const terpilih = (akanDatang[0] ?? calonBerikutnya[0]) || null;

  return {
    berlangsung,
    berikutnya: terpilih ? bungkus(terpilih) : null,
    totalSesi: sesiLab.length,
  };
}

/** Memformat item sesi terbungkus kelas menjadi objek tampilan ringkas untuk kartu aktivitas laboratorium di `src/app/peta.tsx`. */
export function formatRingkasanSesiLab(item: SesiDenganKelas): {
  namaPraktikum: string;
  modul: string;
  kelasLabel: string;
  waktu: string;
  status: Sesi["status"];
} {
  return {
    namaPraktikum: item.sesi.namaPraktikum?.trim() || "Praktikum",
    modul: item.sesi.modul?.trim() || "-",
    kelasLabel: item.kelasLabel,
    waktu: teksWaktuSesi(item.sesi),
    status: item.sesi.status,
  };
}

/**
 * Daftar WHITELIST pola regex rute Expo Router internal yang diizinkan sebagai target deep-link
 * dari payload FCM (`data.route`).
 * Mencegah serangan open-redirect, injeksi URL eksternal, maupun path traversal ke rute tak terduga.
 * Setiap segmen ID dinamis dibatasi ketat hanya karakter `[A-Za-z0-9_-]+`.
 */
const RUTE_NOTIFIKASI_VALID = [
  // Grup rute PRAKTIKAN: detail sesi, presensi lokasi, detail/daftar denda, pembayaran, izin, riwayat, & beranda.
  /^\/praktikan\/[A-Za-z0-9_-]+$/,
  /^\/praktikan\/presensi\/[A-Za-z0-9_-]+$/,
  /^\/praktikan\/denda\/[A-Za-z0-9_-]+$/,
  /^\/praktikan\/denda$/,
  /^\/praktikan\/pembayaran$/,
  /^\/praktikan\/izin$/,
  /^\/praktikan\/riwayat$/,
  /^\/praktikan$/,
  // Grup rute ASISTEN: detail sesi, detail/daftar izin, kelola lab, kelola kelas, & beranda asisten.
  /^\/asisten\/[A-Za-z0-9_-]+$/,
  /^\/asisten\/izin\/[A-Za-z0-9_-]+$/,
  /^\/asisten\/izin$/,
  /^\/asisten\/lab$/,
  /^\/asisten\/kelas$/,
  /^\/asisten$/,
  // Grup rute ASLAB: detail atau beranda koordinator laboratorium.
  /^\/aslab\/[A-Za-z0-9_-]+$/,
  /^\/aslab$/,
  // Rute bersama: Peta Laboratorium.
  /^\/peta$/,
];

/** Posisi pin pada kanvas peta dalam persentase (0..100%) dari kiri dan atas. */
export interface ProyeksiTitikPeta {
  xPersen: number;
  yPersen: number;
}

/** Metadata satu kepingan (tile) gambar OpenStreetMap 256x256 px beserta posisi piksel absolutnya pada kanvas. */
export interface TileOsmInfo {
  key: string;
  url: string;
  leftPx: number;
  topPx: number;
  sizePx: number;
}

/** Ukuran baku satu tile PNG OpenStreetMap (256 x 256 piksel). */
const UKURAN_TILE_PX = 256;
/** Subdomain mirror OpenStreetMap untuk distribusi beban permintaan tile (`a`, `b`, `c`). */
const SUBDOMAIN_OSM = ["a", "b", "c"] as const;

/** Memetakan lebar cakupan area (meter) ke tingkat zoom OpenStreetMap yang paling proporsional (14..18). */
export function spanMeterKeZoomOsm(spanMeter: number): number {
  if (spanMeter <= 130) return 18;
  if (spanMeter <= 300) return 17;
  if (spanMeter <= 650) return 16;
  if (spanMeter <= 1500) return 15;
  return 14;
}

/**
 * Mengonversi koordinat geografis `(lat, lng)` menjadi koordinat piksel dunia proyeksi Web Mercator
 * pada level `zoom` tertentu. Latitude di-clamp ke ±85.0511° sesuai batas matematika proyeksi Mercator.
 */
export function latLngKePikselDunia(
  lat: number,
  lng: number,
  zoom: number,
): { x: number; y: number } {
  const n = Math.pow(2, zoom);
  const latAman = Math.max(-85.0511, Math.min(85.0511, lat));
  const latRad = (latAman * Math.PI) / 180;
  const x = ((lng + 180) / 360) * n * UKURAN_TILE_PX;
  const y =
    ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) *
    n *
    UKURAN_TILE_PX;
  return { x, y };
}

/** Kebalikan dari `latLngKePikselDunia`: mengonversi piksel dunia Web Mercator `(x, y)` kembali ke `{ latitude, longitude }`. */
export function pikselDuniaKeLatLng(
  x: number,
  y: number,
  zoom: number,
): { latitude: number; longitude: number } {
  const n = Math.pow(2, zoom);
  const lng = (x / (n * UKURAN_TILE_PX)) * 360 - 180;
  const latRad = Math.atan(
    Math.sinh(Math.PI * (1 - (2 * y) / (n * UKURAN_TILE_PX))),
  );
  const latitude = (latRad * 180) / Math.PI;
  return { latitude, longitude: lng };
}

/**
 * Menghitung daftar 9 tile peta jalanan OpenStreetMap (grid 3x3 di sekitar tile pusat)
 * agar tepat berpusat pada koordinat `pusat` di dalam kanvas berukuran `lebarKanvas x tinggiKanvas`.
 * Sekaligus mengembalikan skala `meterPerPiksel` (berguna untuk menggambar lingkaran radius geofence).
 */
export function hitungTileOsmKanvas(
  pusat: { latitude: number; longitude: number },
  spanMeter: number,
  lebarKanvas = 360,
  tinggiKanvas = 310,
): { tiles: TileOsmInfo[]; meterPerPiksel: number; zoom: number } {
  const zoom = spanMeterKeZoomOsm(spanMeter);
  const n = Math.pow(2, zoom);
  // Ubah koordinat pusat menjadi piksel dunia dan tentukan indeks tile tengahnya.
  const pusatDunia = latLngKePikselDunia(pusat.latitude, pusat.longitude, zoom);
  const tilePusatX = Math.floor(pusatDunia.x / UKURAN_TILE_PX);
  const tilePusatY = Math.floor(pusatDunia.y / UKURAN_TILE_PX);

  const tiles: TileOsmInfo[] = [];
  // Susun grid 3x3 tile (dx, dy dari -1 hingga +1) agar seluruh kanvas selalu tertutup rapi saat geser/zoom.
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const tx = tilePusatX + dx;
      const ty = tilePusatY + dy;
      // Lewati indeks vertikal di luar batas kutub [0, n-1].
      if (ty < 0 || ty >= n) continue;
      // Normalisasi indeks horizontal secara melingkar (wrap around meridian 180°).
      const txNorm = ((tx % n) + n) % n;
      // Pilih subdomain mirror secara deterministik (`a`, `b`, atau `c`).
      const sub = SUBDOMAIN_OSM[Math.abs(txNorm + ty) % SUBDOMAIN_OSM.length];
      // Hitung offset posisi pojok kiri-atas tile relatif terhadap tengah kanvas.
      const leftPx = Math.round(
        lebarKanvas / 2 + (tx * UKURAN_TILE_PX - pusatDunia.x),
      );
      const topPx = Math.round(
        tinggiKanvas / 2 + (ty * UKURAN_TILE_PX - pusatDunia.y),
      );
      // Susun URL tile PNG dari server OpenStreetMap dan posisi relatifnya terhadap pusat kanvas.
      tiles.push({
        key: `${zoom}-${txNorm}-${ty}`,
        url: `https://${sub}.tile.openstreetmap.org/${zoom}/${txNorm}/${ty}.png`,
        leftPx,
        topPx,
        sizePx: UKURAN_TILE_PX,
      });
    }
  }

  // Hitung resolusi permukaan bumi (meter per piksel) pada garis lintang `pusat.latitude` dan level `zoom`.
  const radLat = (pusat.latitude * Math.PI) / 180;
  const meterPerPiksel =
    (156543.03392 * Math.cos(radLat)) / Math.pow(2, zoom);

  return { tiles, meterPerPiksel, zoom };
}

/**
 * SRS-12: Memproyeksikan koordinat `(latitude, longitude)` sebuah pin (lokasi lab atau posisi GPS user)
 * ke posisi persentase kanvas `(xPersen, yPersen)` yang selaras dengan grid tile Web Mercator OSM.
 * Nilai akhir di-clamp ke rentang aman (8..92% X dan 10..90% Y) agar marker tidak terpotong tepi layar.
 */
export function proyeksikanTitikKeKanvas(
  titik: { latitude: number; longitude: number },
  pusat: { latitude: number; longitude: number },
  spanMeter: number,
  lebarKanvas = 360,
  tinggiKanvas = 310,
): ProyeksiTitikPeta {
  const zoom = spanMeterKeZoomOsm(spanMeter);
  const pusatDunia = latLngKePikselDunia(pusat.latitude, pusat.longitude, zoom);
  const titikDunia = latLngKePikselDunia(titik.latitude, titik.longitude, zoom);

  // Selisih jarak dalam piksel dunia relatif terhadap titik pusat kanvas.
  const dxPx = titikDunia.x - pusatDunia.x;
  const dyPx = titikDunia.y - pusatDunia.y;

  // Konversi selisih piksel menjadi persentase relatif dari tengah kanvas (50%, 50%).
  const xRaw = 50 + (dxPx / Math.max(120, lebarKanvas)) * 100;
  const yRaw = 50 + (dyPx / Math.max(120, tinggiKanvas)) * 100;

  return {
    xPersen: Math.max(8, Math.min(92, Math.round(xRaw * 100) / 100)),
    yPersen: Math.max(10, Math.min(90, Math.round(yRaw * 100) / 100)),
  };
}

/**
 * SRS-14: Mengekstrak dan memvalidasi rute tujuan dari payload `data.route` push notification FCM
 * yang dikirim oleh backend (`backend/api/notifikasi/kirim.ts`, `catat.ts`, `webhook.ts`).
 *
 * Tahapan validasi keamanan berlapis:
 *   1. Pastikan `pesan` adalah objek valid yang memiliki properti `data` berupa objek.
 *   2. Pastikan `data.route` bertipe string lalu rapikan spasi ujung (`trim`).
 *   3. Tolak bila tidak diawali `/` (blokir skema eksternal seperti `https://`, `javascript:`)
 *      atau mengandung `..` (blokir path traversal).
 *   4. Cocokkan terhadap whitelist regex `RUTE_NOTIFIKASI_VALID`; hanya kembalikan rute jika cocok,
 *      selain itu kembalikan `null` sehingga `RouteGuard` tidak melakukan navigasi berbahaya.
 */
export function ambilRuteNotifikasi(pesan: unknown): string | null {
  // 1. Cek payload root adalah objek yang valid.
  if (!pesan || typeof pesan !== "object") return null;
  // 2. Cek properti `data` (tempat FCM menyimpan custom key-value payload).
  const data = (pesan as { data?: Record<string, unknown> }).data;
  if (!data || typeof data !== "object") return null;
  // 3. Pastikan `data.route` bertipe string.
  const rawRoute = data.route;
  if (typeof rawRoute !== "string") return null;
  const bersih = rawRoute.trim();
  // 4. Tolak URL eksternal atau upaya path traversal (`..`).
  if (!bersih.startsWith("/") || bersih.includes("..")) return null;
  // 5. Hanya luluskan rute yang cocok persis dengan salah satu pola di whitelist `RUTE_NOTIFIKASI_VALID`.
  const cocok = RUTE_NOTIFIKASI_VALID.some((pola) => pola.test(bersih));
  return cocok ? bersih : null;
}
