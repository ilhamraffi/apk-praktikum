// src/utils/pembayaranPraktikan.ts
// Peran: Utilitas murni fitur denda & pembayaran praktikan (SRS-22 & SRS-23): parsing/format waktu,
// pemetaan status & metode Midtrans, filter/pengurutan tagihan & riwayat, serta validasi URL Snap.
// Alur terhubung: Dipakai oleh layar `src/app/praktikan/denda.tsx`, `src/app/praktikan/denda/[fineId].tsx`,
// dan `src/app/praktikan/pembayaran.tsx` untuk menampilkan data koleksi Firestore `fines` & `payments`.
import type { StatusPembayaran, TagihanDenda, TransaksiPembayaran } from "../types";

const BULAN = [
  "Jan", "Feb", "Mar", "Apr", "Mei", "Jun",
  "Jul", "Agu", "Sep", "Okt", "Nov", "Des",
] as const;

const dua = (n: number) => String(n).padStart(2, "0");

/** Mengonversi Timestamp Firestore, Date, atau string tanggal (termasuk format Midtrans "YYYY-MM-DD HH:mm:ss") ke Date. */
export function parseWaktuPembayaran(nilai: unknown): Date | null {
  if (nilai == null) return null;
  if (nilai instanceof Date) {
    return Number.isNaN(nilai.getTime()) ? null : nilai;
  }
  if (typeof nilai === "object" && typeof (nilai as { toDate?: unknown }).toDate === "function") {
    try {
      const d = (nilai as { toDate: () => Date }).toDate();
      return d instanceof Date && !Number.isNaN(d.getTime()) ? d : null;
    } catch {
      return null;
    }
  }
  if (typeof nilai === "number" && Number.isFinite(nilai)) {
    const d = new Date(nilai);
    return Number.isNaN(d.getTime()) ? null : d;
  }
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
    const d = new Date(bersih);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

/** Contoh: "27 Nov 2026, 14:30". Mengembalikan fallback jika tidak valid. */
export function formatWaktuPembayaran(nilai: unknown, fallback = "-"): string {
  const d = parseWaktuPembayaran(nilai);
  if (!d) return fallback;
  return `${d.getDate()} ${BULAN[d.getMonth()]} ${d.getFullYear()}, ${dua(d.getHours())}:${dua(d.getMinutes())}`;
}

/** Contoh: "27 Nov 2026". */
export function formatTanggalTagihan(nilai: unknown, fallback = "-"): string {
  const d = parseWaktuPembayaran(nilai);
  if (!d) return fallback;
  return `${d.getDate()} ${BULAN[d.getMonth()]} ${d.getFullYear()}`;
}

export type NadaStatusPembayaran = "sukses" | "peringatan" | "error";

export interface InfoStatusPembayaran {
  label: string;
  labelSingkat: string;
  nada: NadaStatusPembayaran;
  bisaBayar: boolean;
}

/** Memetakan status tagihan denda (`fines/{fineId}`) ke label UI, warna nada, dan izin tombol bayar. */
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

/** Memetakan status transaksi Midtrans (`payments/{orderId}`) ke label UI dan nada lencana. */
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

/** Mengubah kode `payment_type` dari Midtrans (mis. `bank_transfer`, `qris`) menjadi label ramah pengguna. */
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

// Mengambil timestamp milidetik acuan pengurutan dokumen `TagihanDenda`.
function waktuUrutTagihan(item: TagihanDenda): number {
  return (
    parseWaktuPembayaran(item.dibuatPada)?.getTime() ??
    parseWaktuPembayaran(item.diperbaruiPada)?.getTime() ??
    0
  );
}

// Mengambil timestamp milidetik acuan pengurutan dokumen `TransaksiPembayaran`.
function waktuUrutTransaksi(item: TransaksiPembayaran): number {
  return (
    parseWaktuPembayaran(item.waktuTransaksi)?.getTime() ??
    parseWaktuPembayaran(item.diperbaruiPada)?.getTime() ??
    parseWaktuPembayaran(item.dibuatPada)?.getTime() ??
    0
  );
}

/** Urutkan tagihan: belum lunas (`pending`/`failed`) di atas, `success` di bawah; terbaru lebih dulu. */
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

/** Urutkan riwayat pembayaran: transaksi terbaru di paling atas. */
export function urutkanPembayaran(daftar: readonly TransaksiPembayaran[]): TransaksiPembayaran[] {
  return daftar.slice().sort((a, b) => {
    const selisih = waktuUrutTransaksi(b) - waktuUrutTransaksi(a);
    if (selisih !== 0) return selisih;
    return (b.orderId ?? "").localeCompare(a.orderId ?? "");
  });
}

export type FilterTagihan = "semua" | "belum_lunas" | "lunas";
export type FilterPembayaran = "semua" | StatusPembayaran;

/** Menyaring daftar tagihan denda berdasarkan tab filter UI (`semua`, `belum_lunas`, `lunas`). */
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

/** Menyaring daftar riwayat transaksi berdasarkan status pembayaran yang dipilih di UI. */
export function filterPembayaran(
  daftar: readonly TransaksiPembayaran[],
  filter: FilterPembayaran,
): TransaksiPembayaran[] {
  if (filter === "semua") return [...daftar];
  return daftar.filter((item) => item.status === filter);
}

export interface RingkasanTagihan {
  totalTagihan: number;
  jumlahBelumLunas: number;
  jumlahLunas: number;
  totalNominalBelumLunas: number;
  totalNominalLunas: number;
}

/** Menghitung total jumlah dan total nominal tagihan lunas vs belum lunas untuk kartu ringkasan. */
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

export interface RingkasanPembayaran {
  totalTransaksi: number;
  jumlahBerhasil: number;
  jumlahMenunggu: number;
  jumlahGagal: number;
  totalDibayar: number;
}

/** Menghitung statistik jumlah transaksi per status dan total nominal yang sudah berhasil dibayar. */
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

/** Memendekkan tampilan order ID Midtrans agar rapi 1 baris (nilai asli di Firestore tetap utuh). */
export function formatOrderIdRingkas(orderId: string | null | undefined): string {
  if (typeof orderId !== "string") return "-";
  const bersih = orderId.trim();
  if (!bersih) return "-";
  if (bersih.length <= 16) return bersih;
  return `${bersih.slice(0, 7)}…${bersih.slice(-6)}`;
}

/** Memastikan URL redirect Midtrans aman untuk dibuka di WebBrowser (hanya https). */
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
