// src/utils/ringkasanSesi.ts
// Peran: Fungsi murni untuk beranda dan daftar sesi: sapaan sesuai jam, format tanggal lengkap,
// perhitungan ringkasan sesi (hari ini/dibuka/total), dan penyaringan sesi per rentang waktu.
// Alur terhubung: Dipakai oleh layar beranda & daftar jadwal (`src/app/praktikan/index.tsx`,
// `src/app/asisten/index.tsx`, `src/app/aslab/index.tsx`, dll.) bersama helper `src/utils/waktuSesi.ts`.
import type { Sesi } from "../types";
import { keDate } from "./waktuSesi";

const HARI = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];
const BULAN = [
  "Januari", "Februari", "Maret", "April", "Mei", "Juni",
  "Juli", "Agustus", "September", "Oktober", "November", "Desember",
];

/** Pagi 04-10, siang 11-14, sore 15-17, malam 18-03. */
export function sapaanWaktu(sekarang: Date): string {
  const jam = sekarang.getHours();
  if (jam >= 4 && jam < 11) return "Selamat pagi";
  if (jam >= 11 && jam < 15) return "Selamat siang";
  if (jam >= 15 && jam < 18) return "Selamat sore";
  return "Selamat malam";
}

/** Contoh: "Kamis, 19 November 2026". */
export function tanggalLengkap(tanggal: Date): string {
  return `${HARI[tanggal.getDay()]}, ${tanggal.getDate()} ${BULAN[tanggal.getMonth()]} ${tanggal.getFullYear()}`;
}

/** Kata pertama nama, untuk sapaan. Nama kosong -> teks kosong. */
export function namaDepan(nama: string | undefined | null): string {
  return (nama ?? "").trim().split(/\s+/)[0] ?? "";
}

// Mengecek apakah dua objek Date berada pada hari kalender yang sama (tahun, bulan, tanggal).
function sama(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear()
    && a.getMonth() === b.getMonth()
    && a.getDate() === b.getDate();
}

export type RingkasanSesi = { hariIni: number; dibuka: number; total: number };

/** Jumlah sesi hari ini (menurut `mulai`), sesi yang sedang dibuka, dan seluruh sesi. */
export function ringkasSesi(
  daftar: Pick<Sesi, "mulai" | "status">[],
  sekarang: Date,
): RingkasanSesi {
  let hariIni = 0;
  let dibuka = 0;
  for (const sesi of daftar) {
    if (sesi.status === "DIBUKA") dibuka += 1;
    const mulai = keDate(sesi.mulai);
    if (mulai && sama(mulai, sekarang)) hariIni += 1;
  }
  return { hariIni, dibuka, total: daftar.length };
}

/**
 * Menyaring sesi yang dijadwalkan pada minggu berjalan (hari ini s/d 7 hari ke depan)
 * atau sesi yang sedang berstatus DIBUKA, agar halaman Beranda tetap ringkas.
 */
export function filterSesiMingguIni<T extends Pick<Sesi, "mulai" | "status">>(
  daftar: readonly T[],
  sekarang: Date,
): T[] {
  const awalHari = new Date(
    sekarang.getFullYear(),
    sekarang.getMonth(),
    sekarang.getDate(),
    0,
    0,
    0,
    0,
  );
  const batasAkhir = new Date(awalHari.getTime() + 7 * 24 * 60 * 60 * 1000 - 1);

  return daftar.filter((sesi) => {
    if (sesi.status === "DIBUKA") return true;
    const mulai = keDate(sesi.mulai);
    if (!mulai) return true; // sesi lama tanpa Timestamp tetap ditampilkan
    const ms = mulai.getTime();
    return ms >= awalHari.getTime() && ms <= batasAkhir.getTime();
  });
}

export type FilterWaktu = "semua" | "hari" | "minggu" | "bulan";

/**
 * Menyaring sesi berdasarkan rentang waktu relatif terhadap `sekarang`:
 * "hari" (hari ini), "minggu" (Senin–Minggu pekan ini), "bulan" (bulan ini),
 * atau "semua" (tanpa filter). Sesi lama tanpa `mulai` ikut ditampilkan saat "semua".
 */
export function filterSesiBerdasarkanWaktu<T extends Pick<Sesi, "mulai">>(
  daftar: readonly T[],
  filter: FilterWaktu,
  sekarang: Date,
): T[] {
  if (filter === "semua") return [...daftar];

  const awalHari = new Date(
    sekarang.getFullYear(),
    sekarang.getMonth(),
    sekarang.getDate(),
    0,
    0,
    0,
    0,
  );
  let mulaiRentang = awalHari;
  let akhirRentang = awalHari;

  if (filter === "hari") {
    akhirRentang = new Date(awalHari.getTime() + 24 * 60 * 60 * 1000 - 1);
  } else if (filter === "minggu") {
    const hari = awalHari.getDay(); // 0 = Minggu
    const selisih = hari === 0 ? 6 : hari - 1; // mundur ke Senin
    mulaiRentang = new Date(awalHari.getTime() - selisih * 24 * 60 * 60 * 1000);
    akhirRentang = new Date(
      mulaiRentang.getTime() + 7 * 24 * 60 * 60 * 1000 - 1,
    );
  } else {
    mulaiRentang = new Date(sekarang.getFullYear(), sekarang.getMonth(), 1);
    akhirRentang = new Date(
      sekarang.getFullYear(),
      sekarang.getMonth() + 1,
      0,
      23,
      59,
      59,
      999,
    );
  }

  return daftar.filter((sesi) => {
    const mulai = keDate(sesi.mulai);
    if (!mulai) return false;
    const ms = mulai.getTime();
    return ms >= mulaiRentang.getTime() && ms <= akhirRentang.getTime();
  });
}