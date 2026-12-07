/**
 * src/utils/pembayaranPraktikan.ts
 *
 * Peran utama:
 * - Kumpulan fungsi utilitas murni (pure functions, tanpa side-effect & mudah diuji unit test) untuk
 *   fitur denda keterlambatan dan riwayat pembayaran praktikan (SRS-22 & SRS-23).
 * - Mencakup: parsing & format waktu lokal Indonesia (termasuk Firestore Timestamp & format Midtrans),
 *   pemetaan status tagihan/transaksi & kode metode pembayaran Midtrans, pengurutan & penyaringan daftar,
 *   agregasi statistik ringkasan, pemendekan Order ID, serta validasi keamanan URL redirect HTTPS.
 *
 * Alur terhubung:
 * - Dipakai oleh `src/app/praktikan/denda/index.tsx`, `src/app/praktikan/denda/[fineId].tsx`,
 *   `src/app/praktikan/pembayaran.tsx`, `src/hooks/useTagihanPraktikan.ts`, dan
 *   `src/components/praktikan/KartuTagihan.tsx`.
 */
import type { StatusPembayaran, TagihanDenda, TransaksiPembayaran } from "../types";

// Singkatan nama bulan bahasa Indonesia (indeks 0..11) untuk tampilan tanggal yang ringkas
const BULAN = [
  "Jan", "Feb", "Mar", "Apr", "Mei", "Jun",
  "Jul", "Agu", "Sep", "Okt", "Nov", "Des",
] as const;

// Helper menambah nol di depan angka 1 digit (mis. 7 -> "07") untuk jam & menit
const dua = (n: number) => String(n).padStart(2, "0");

/**
 * Mengonversi beragam format waktu (Firestore `Timestamp`, objek `Date`, epoch milidetik, atau string
 * termasuk format webhook Midtrans `"YYYY-MM-DD HH:mm:ss"`) menjadi objek `Date` valid atau `null`.
 */
export function parseWaktuPembayaran(nilai: unknown): Date | null {
  // Guard nilai kosong (`null` / `undefined`)
  if (nilai == null) return null;
  // Cabang 1: sudah berupa objek `Date` JavaScript
  if (nilai instanceof Date) {
    return Number.isNaN(nilai.getTime()) ? null : nilai;
  }
  // Cabang 2: Firestore `Timestamp` yang menyediakan method `.toDate()`
  if (typeof nilai === "object" && typeof (nilai as { toDate?: unknown }).toDate === "function") {
    try {
      const d = (nilai as { toDate: () => Date }).toDate();
      return d instanceof Date && !Number.isNaN(d.getTime()) ? d : null;
    } catch {
      return null;
    }
  }
  // Cabang 3: angka timestamp epoch milidetik
  if (typeof nilai === "number" && Number.isFinite(nilai)) {
    const d = new Date(nilai);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  // Cabang 4: string tanggal (menangani format Midtrans `"YYYY-MM-DD HH:mm:ss"` secara manual agar konsisten di Hermes/mobile)
  if (typeof nilai === "string") {
    const bersih = nilai.trim();
    if (!bersih) return null;
    const cocokMidtrans = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/.exec(bersih);
    if (cocokMidtrans) {
      const d = new Date(
        Number(cocokMidtrans[1]),
        Number(cocokMidtrans[2]) - 1,
        Number(cocokMidtrans[3]),
        Number(cocokMidtrans[4]),
        Number(cocokMidtrans[5]),
        Number(cocokMidtrans[6] ?? 0),
      );
      return Number.isNaN(d.getTime()) ? null : d;
    }
    // Fallback parsing ISO string standar lainnya
    const d = new Date(bersih);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

/** Memformat tanggal dan jam pembayaran (contoh: `"27 Nov 2026, 14:30"`). Mengembalikan `fallback` jika tidak valid. */
export function formatWaktuPembayaran(nilai: unknown, fallback = "-"): string {
  const d = parseWaktuPembayaran(nilai);
  if (!d) return fallback;
  return `${d.getDate()} ${BULAN[d.getMonth()]} ${d.getFullYear()}, ${dua(d.getHours())}:${dua(d.getMinutes())}`;
}

/** Memformat tanggal tagihan tanpa jam (contoh: `"27 Nov 2026"`). */
export function formatTanggalTagihan(nilai: unknown, fallback = "-"): string {
  const d = parseWaktuPembayaran(nilai);
  if (!d) return fallback;
  return `${d.getDate()} ${BULAN[d.getMonth()]} ${d.getFullYear()}`;
}

// Nada warna semantik untuk komponen `LencanaStatusPembayaran`
export type NadaStatusPembayaran = "sukses" | "peringatan" | "error";

// Struktur metadata tampilan status untuk kartu tagihan & riwayat transaksi
export interface InfoStatusPembayaran {
  label: string;
  labelSingkat: string;
  nada: NadaStatusPembayaran;
  bisaBayar: boolean;
}

/**
 * Memetakan status tagihan denda (`fines/{fineId}`) ke label UI, warna nada, dan flag `bisaBayar`:
 * - `"success"` -> Lunas (`bisaBayar: false`, tombol bayar disembunyikan).
 * - `"failed"` -> Gagal / Kedaluwarsa (`bisaBayar: true`, boleh bayar ulang).
 * - `"pending"` -> Menunggu pembayaran (`bisaBayar: true`, boleh bayar / lanjutkan).
 */
export function infoStatusTagihan(status: StatusPembayaran): InfoStatusPembayaran {
  if (status === "success") {
    return {
      label: "Lunas",
      labelSingkat: "Lunas",
      nada: "sukses",
      bisaBayar: false,
    };
  }
  if (status === "failed") {
    return {
      label: "Gagal / Kedaluwarsa",
      labelSingkat: "Gagal",
      nada: "error",
      bisaBayar: true,
    };
  }
  return {
    label: "Menunggu pembayaran",
    labelSingkat: "Menunggu",
    nada: "peringatan",
    bisaBayar: true,
  };
}

/**
 * Memetakan status transaksi Midtrans (`payments/{orderId}`) ke label & nada lencana di layar riwayat pembayaran.
 */
export function infoStatusTransaksi(status: StatusPembayaran): InfoStatusPembayaran {
  if (status === "success") {
    return {
      label: "Berhasil",
      labelSingkat: "Berhasil",
      nada: "sukses",
      bisaBayar: false,
    };
  }
  if (status === "failed") {
    return {
      label: "Gagal / Kedaluwarsa",
      labelSingkat: "Gagal",
      nada: "error",
      bisaBayar: true,
    };
  }
  return {
    label: "Menunggu verifikasi",
    labelSingkat: "Menunggu",
    nada: "peringatan",
    bisaBayar: true,
  };
}

// Kamus penerjemah kode `payment_type` mentah dari webhook Midtrans ke nama metode yang mudah dibaca praktikan
const LABEL_METODE: Record<string, string> = {
  gopay: "GoPay",
  qris: "QRIS",
  shopeepay: "ShopeePay",
  bank_transfer: "Transfer Bank (VA)",
  echannel: "Mandiri Bill",
  permata: "Permata VA",
  bca_klikpay: "BCA KlikPay",
  cimb_clicks: "CIMB Clicks",
  credit_card: "Kartu Kredit",
  cstore: "Gerai Retail",
  akulaku: "Akulaku",
  kredivo: "Kredivo",
};

/**
 * Mengubah kode `payment_type` Midtrans (mis. `bank_transfer`, `qris`) menjadi label ramah pengguna.
 * Jika ada kode baru di luar kamus `LABEL_METODE`, otomatis diubah menjadi Title Case (mis. `dana_ewallet` -> `Dana Ewallet`).
 */
export function formatMetodePembayaran(metode: string | null | undefined): string {
  if (!metode || !metode.trim()) return "Belum dipilih";
  const kunci = metode.trim().toLowerCase();
  if (LABEL_METODE[kunci]) return LABEL_METODE[kunci];
  return metode
    .trim()
    .split(/[_\s]+/)
    .filter(Boolean)
    .map((kata) => kata.charAt(0).toUpperCase() + kata.slice(1).toLowerCase())
    .join(" ");
}

// Mengambil nilai milidetik acuan pengurutan dokumen `TagihanDenda` (prioritas `dibuatPada` -> `diperbaruiPada` -> 0)
function waktuUrutTagihan(item: TagihanDenda): number {
  return (
    parseWaktuPembayaran(item.dibuatPada)?.getTime() ??
    parseWaktuPembayaran(item.diperbaruiPada)?.getTime() ??
    0
  );
}

// Mengambil nilai milidetik acuan pengurutan dokumen `TransaksiPembayaran` (prioritas `waktuTransaksi` -> `diperbaruiPada` -> `dibuatPada` -> 0)
function waktuUrutTransaksi(item: TransaksiPembayaran): number {
  return (
    parseWaktuPembayaran(item.waktuTransaksi)?.getTime() ??
    parseWaktuPembayaran(item.diperbaruiPada)?.getTime() ??
    parseWaktuPembayaran(item.dibuatPada)?.getTime() ??
    0
  );
}

/**
 * Mengurutkan daftar tagihan denda secara imutabel (tanpa memutasi array input):
 * 1. Prioritas atas: tagihan belum lunas (`pending`/`failed`, rank 0) di atas yang sudah lunas (`success`, rank 1).
 * 2. Di dalam kelompok status yang sama: tagihan terbaru muncul lebih dulu.
 * 3. Tie-breaker deterministik memakai `id` dokumen agar urutan tidak melompat-lompat.
 */
export function urutkanTagihan(daftar: readonly TagihanDenda[]): TagihanDenda[] {
  const rank = (status: StatusPembayaran) => (status === "success" ? 1 : 0);
  return daftar.slice().sort((a, b) => {
    const ra = rank(a.status);
    const rb = rank(b.status);
    if (ra !== rb) return ra - rb;
    const selisih = waktuUrutTagihan(b) - waktuUrutTagihan(a);
    if (selisih !== 0) return selisih;
    return (a.id ?? "").localeCompare(b.id ?? "");
  });
}

/**
 * Mengurutkan riwayat transaksi pembayaran secara imutabel: transaksi terbaru paling atas,
 * dengan tie-breaker `orderId` descending bila timestamp identik.
 */
export function urutkanPembayaran(daftar: readonly TransaksiPembayaran[]): TransaksiPembayaran[] {
  return daftar.slice().sort((a, b) => {
    const selisih = waktuUrutTransaksi(b) - waktuUrutTransaksi(a);
    if (selisih !== 0) return selisih;
    return (b.orderId ?? "").localeCompare(a.orderId ?? "");
  });
}

// Tipe opsi pil filter untuk layar daftar denda (`/praktikan/denda`) dan riwayat pembayaran (`/praktikan/pembayaran`)
export type FilterTagihan = "semua" | "belum_lunas" | "lunas";
export type FilterPembayaran = "semua" | StatusPembayaran;

/** Menyaring daftar tagihan denda secara imutabel berdasarkan tab filter aktif (`semua`, `belum_lunas`, `lunas`). */
export function filterTagihan(
  daftar: readonly TagihanDenda[],
  filter: FilterTagihan,
): TagihanDenda[] {
  if (filter === "belum_lunas") {
    return daftar.filter((item) => item.status !== "success");
  }
  if (filter === "lunas") {
    return daftar.filter((item) => item.status === "success");
  }
  return [...daftar];
}

/** Menyaring daftar riwayat transaksi secara imutabel berdasarkan pil filter status pembayaran. */
export function filterPembayaran(
  daftar: readonly TransaksiPembayaran[],
  filter: FilterPembayaran,
): TransaksiPembayaran[] {
  if (filter === "semua") return [...daftar];
  return daftar.filter((item) => item.status === filter);
}

// Struktur hasil agregasi kartu statistik pada layar `/praktikan/denda`
export interface RingkasanTagihan {
  totalTagihan: number;
  jumlahBelumLunas: number;
  jumlahLunas: number;
  totalNominalBelumLunas: number;
  totalNominalLunas: number;
}

/**
 * Menghitung jumlah dan total nominal tagihan lunas vs belum lunas untuk kartu ringkasan.
 * Memvalidasi `Number.isFinite` dan `> 0` agar data nominal abnormal tidak menghasilkan `NaN`.
 */
export function ringkasTagihan(daftar: readonly TagihanDenda[]): RingkasanTagihan {
  let jumlahBelumLunas = 0;
  let jumlahLunas = 0;
  let totalNominalBelumLunas = 0;
  let totalNominalLunas = 0;

  for (const item of daftar) {
    const nominal = typeof item.nominal === "number" && Number.isFinite(item.nominal) && item.nominal > 0
      ? item.nominal
      : 0;
    if (item.status === "success") {
      jumlahLunas += 1;
      totalNominalLunas += nominal;
    } else {
      jumlahBelumLunas += 1;
      totalNominalBelumLunas += nominal;
    }
  }

  return {
    totalTagihan: daftar.length,
    jumlahBelumLunas,
    jumlahLunas,
    totalNominalBelumLunas,
    totalNominalLunas,
  };
}

// Struktur hasil agregasi kartu statistik pada layar `/praktikan/pembayaran`
export interface RingkasanPembayaran {
  totalTransaksi: number;
  jumlahBerhasil: number;
  jumlahMenunggu: number;
  jumlahGagal: number;
  totalDibayar: number;
}

/**
 * Menghitung statistik jumlah transaksi per status (`success`, `pending`, `failed`) dan total nominal
 * yang benar-benar sudah berhasil dibayar (`status === "success"`).
 */
export function ringkasPembayaran(daftar: readonly TransaksiPembayaran[]): RingkasanPembayaran {
  let jumlahBerhasil = 0;
  let jumlahMenunggu = 0;
  let jumlahGagal = 0;
  let totalDibayar = 0;

  for (const item of daftar) {
    const nominal = typeof item.nominal === "number" && Number.isFinite(item.nominal) && item.nominal > 0
      ? item.nominal
      : 0;
    if (item.status === "success") {
      jumlahBerhasil += 1;
      totalDibayar += nominal;
    } else if (item.status === "failed") {
      jumlahGagal += 1;
    } else {
      jumlahMenunggu += 1;
    }
  }

  return {
    totalTransaksi: daftar.length,
    jumlahBerhasil,
    jumlahMenunggu,
    jumlahGagal,
    totalDibayar,
  };
}

/**
 * Memendekkan tampilan Order ID Midtrans (> 16 karakter menjadi `7 awal…6 akhir`) agar muat 1 baris di kartu UI,
 * tanpa mengubah nilai `orderId` asli yang tersimpan di Firestore.
 */
export function formatOrderIdRingkas(orderId: string | null | undefined): string {
  if (typeof orderId !== "string") return "-";
  const bersih = orderId.trim();
  if (!bersih) return "-";
  if (bersih.length <= 16) return bersih;
  return `${bersih.slice(0, 7)}…${bersih.slice(-6)}`;
}

/**
 * Guard keamanan tautan pembayaran Midtrans sebelum dibuka di `expo-web-browser`:
 * Hanya mengizinkan URL valid dengan protokol `https:` untuk mencegah serangan skema berbahaya
 * (mis. `javascript:`, `http:`, atau deep-link tidak sah).
 */
export function urlPembayaranAman(url: string | null | undefined): string | null {
  if (typeof url !== "string") return null;
  const bersih = url.trim();
  if (!bersih) return null;
  try {
    const parsed = new URL(bersih);
    if (parsed.protocol !== "https:") return null;
    return parsed.toString();
  } catch {
    return null;
  }
}
