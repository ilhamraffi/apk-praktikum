// src/utils/validasiAkun.ts
// Peran: Kumpulan validator input form autentikasi & profil akun (wajib isi, email, kata sandi, NIM).
// Alur terhubung: Dipakai oleh layar masuk/daftar (`src/app/masuk.tsx`, `src/app/daftar.tsx`) dan
// form akun lainnya; mengembalikan string pesan error untuk UI atau `""` bila valid.
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Memastikan kolom teks wajib tidak kosong setelah di-trim. */
export function errWajib(nilai: string, namaKolom: string): string {
  return nilai.trim() ? "" : `${namaKolom} wajib diisi.`;
}

/** Memvalidasi kolom email tidak kosong dan sesuai pola alamat email standar. */
export function errEmail(nilai: string): string {
  if (!nilai.trim()) return "Email wajib diisi.";
  if (!EMAIL_RE.test(nilai.trim())) return "Format email tidak valid.";
  return "";
}

/** Memvalidasi kata sandi tidak kosong dan memenuhi panjang minimum bila ditentukan. */
export function errSandi(nilai: string, minimal = 0): string {
  if (!nilai) return "Kata sandi wajib diisi.";
  if (minimal > 0 && nilai.length < minimal) {
    return `Kata sandi minimal ${minimal} karakter.`;
  }
  return "";
}

/** Memvalidasi NIM tidak kosong dan hanya terdiri dari digit angka. */
export function errNim(nilai: string): string {
  if (!nilai.trim()) return "NIM wajib diisi.";
  if (!/^\d+$/.test(nilai.trim())) return "NIM hanya boleh berisi angka.";
  return "";
}