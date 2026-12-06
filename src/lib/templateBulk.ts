// src/lib/templateBulk.ts
// Peran: Generator template CSV unduhan, parser CSV toleran, validator baris, dan pencocok akun untuk 3 fitur bulk insert Aslab (SRS-18).
// Alur: Dipakai layar bulk insert Aslab (`src/app/(aslab)/*`) untuk memproses impor laboratorium per matkul, praktikan ke kelas,
// dan asprak ke kelas sebelum ditampilkan pada pratinjau interaktif (accept/deny/edit) dan disimpan ke Firestore.
import type { JenisBulkInsert, ProfilUser } from "../types";
import {
  GRACE_PERIOD_DEFAULT_MENIT,
  GRACE_PERIOD_MAKS_MENIT,
  NOMINAL_DENDA_DEFAULT,
  NOMINAL_DENDA_MAKS,
} from "./denda";

export interface TemplateCsvInfo {
  jenis: JenisBulkInsert;
  namaFile: string;
  header: readonly string[];
  konten: string;
}

export interface DataBarisLabBulk {
  nama: string;
  gedung: string;
  latitude: string;
  longitude: string;
  radiusMeter: string;
  gracePeriodMenit: string;
  nominalDenda: string;
}

export interface DataBarisPenggunaBulk {
  nim: string;
  nama: string;
  email?: string;
}

export type DataBarisBulk = DataBarisLabBulk | DataBarisPenggunaBulk;

export interface BarisBulkItem<T extends DataBarisBulk = DataBarisBulk> {
  id: string;
  nomorBaris: number;
  data: T;
  diterima: boolean;
  masalah: string[];
}

const DEFINISI_TEMPLATE: Record<
  JenisBulkInsert,
  { namaFile: string; header: readonly string[]; contoh: readonly string[][] }
> = {
  lab: {
    namaFile: "template-bulk-lab.csv",
    header: [
      "nama",
      "gedung",
      "latitude",
      "longitude",
      "radiusMeter",
      "gracePeriodMenit",
      "nominalDenda",
    ],
    contoh: [
      ["Lab Komputasi Dasar E301", "Gedung E FSM UNDIP", "-7.048688", "110.441063", "100", "15", "5000"],
      ["Lab Jaringan E302", "Gedung E FSM UNDIP", "-7.048720", "110.441100", "100", "15", "5000"],
    ],
  },
  praktikan: {
    namaFile: "template-bulk-praktikan.csv",
    header: ["nim", "nama"],
    contoh: [
      ["24060124140001", "Budi Santoso"],
      ["24060124140002", "Siti Aminah"],
    ],
  },
  asprak: {
    namaFile: "template-bulk-asprak.csv",
    header: ["nim", "nama"],
    contoh: [
      ["24060122120001", "Andi Pratama"],
      ["24060122120002", "Dewi Lestari"],
    ],
  },
};

/** Membungkus nilai sel CSV dengan tanda kutip ganda bila mengandung koma, kutip, atau baris baru. */
function escapeCsvCell(nilai: string): string {
  if (/[",\r\n]/.test(nilai)) {
    return `"${nilai.replace(/"/g, '""')}"`;
  }
  return nilai;
}

/** Menghasilkan isi & nama file template CSV untuk masing-masing bulk insert terpisah. */
export function buatTemplateCsv(jenis: JenisBulkInsert): TemplateCsvInfo {
  const def = DEFINISI_TEMPLATE[jenis];
  const baris = [
    def.header.join(","),
    ...def.contoh.map((row) => row.map(escapeCsvCell).join(",")),
  ];
  return {
    jenis,
    namaFile: def.namaFile,
    header: def.header,
    konten: `${baris.join("\n")}\n`,
  };
}

/** Mendeteksi pemisah kolom CSV (`,` atau `;`) dari 25 baris awal agar kompatibel dengan ekspor Excel Indonesia maupun standar. */
function deteksiPemisah(teks: string): "," | ";" {
  const contoh = teks.split(/\r?\n/).slice(0, 25).join("\n");
  let koma = 0;
  let titikKoma = 0;
  let dalamKutip = false;
  for (const ch of contoh) {
    if (ch === '"') dalamKutip = !dalamKutip;
    else if (!dalamKutip && ch === ",") koma += 1;
    else if (!dalamKutip && ch === ";") titikKoma += 1;
  }
  return titikKoma > koma ? ";" : ",";
}

/** Memecah string CSV mentah menjadi matriks baris-kolom dengan mendukung sel berkutip, kutip ganda, dan CRLF/LF. */
function pecahBarisCsv(teks: string, pemisah: "," | ";"): string[][] {
  const hasil: string[][] = [];
  let baris: string[] = [];
  let sel = "";
  let dalamKutip = false;

  const bersih = teks.replace(/^\uFEFF/, "");
  for (let i = 0; i < bersih.length; i += 1) {
    const ch = bersih[i];
    const berikut = bersih[i + 1];

    if (dalamKutip) {
      if (ch === '"' && berikut === '"') {
        sel += '"';
        i += 1;
      } else if (ch === '"') {
        dalamKutip = false;
      } else {
        sel += ch;
      }
      continue;
    }

    if (ch === '"') {
      dalamKutip = true;
    } else if (ch === pemisah) {
      baris.push(sel.trim());
      sel = "";
    } else if (ch === "\r" && berikut === "\n") {
      baris.push(sel.trim());
      hasil.push(baris);
      baris = [];
      sel = "";
      i += 1;
    } else if (ch === "\n" || ch === "\r") {
      baris.push(sel.trim());
      hasil.push(baris);
      baris = [];
      sel = "";
    } else {
      sel += ch;
    }
  }

  if (sel.length > 0 || baris.length > 0) {
    baris.push(sel.trim());
    hasil.push(baris);
  }

  return hasil.filter((row) => row.some((nilai) => nilai.length > 0));
}

/** Mengonversi teks angka (termasuk pemisah desimal koma) menjadi number valid atau null. */
function parseAngka(teks: string): number | null {
  const bersih = teks.trim().replace(",", ".");
  if (!bersih || !/^-?\d+(\.\d+)?$/.test(bersih)) return null;
  const angka = Number(bersih);
  return Number.isFinite(angka) ? angka : null;
}

/** Memvalidasi satu baris bulk setelah di-parse atau diedit Aslab di ScrollView. */
export function validasiBarisBulk(
  jenis: JenisBulkInsert,
  data: DataBarisBulk,
): string[] {
  const masalah: string[] = [];

  if (jenis === "lab") {
    const d = data as DataBarisLabBulk;
    if (!d.nama.trim()) masalah.push("Nama lab masih kosong.");
    if (!d.gedung.trim()) masalah.push("Gedung / lokasi masih kosong.");
    const lat = parseAngka(d.latitude);
    const lng = parseAngka(d.longitude);
    const radius = parseAngka(d.radiusMeter);
    const grace = parseAngka(d.gracePeriodMenit || String(GRACE_PERIOD_DEFAULT_MENIT));
    const denda = parseAngka(d.nominalDenda || String(NOMINAL_DENDA_DEFAULT));

    if (lat == null || lat < -90 || lat > 90) masalah.push("Latitude harus antara -90 dan 90.");
    if (lng == null || lng < -180 || lng > 180) masalah.push("Longitude harus antara -180 dan 180.");
    if (radius == null || radius < 1 || radius > 250) {
      masalah.push("Radius presensi harus antara 1–250 meter.");
    }
    if (grace == null || grace < 0 || grace > GRACE_PERIOD_MAKS_MENIT) {
      masalah.push(`Batas keterlambatan harus 0–${GRACE_PERIOD_MAKS_MENIT} menit.`);
    }
    if (denda == null || denda < 0 || denda > NOMINAL_DENDA_MAKS) {
      masalah.push("Nominal denda tidak valid.");
    }
    return masalah;
  }

  const u = data as DataBarisPenggunaBulk;
  if (!u.nim.trim()) masalah.push("NIM masih kosong.");
  if (!u.nama.trim()) masalah.push("Nama masih kosong.");
  const email = (u.email ?? "").trim();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    masalah.push("Format email tidak valid.");
  }
  return masalah;
}

/** Menormalkan teks header kolom menjadi huruf kecil dengan spasi tunggal untuk pencocokan fleksibel. */
function normalisasiHeader(sel: string): string {
  return sel.trim().toLowerCase().replace(/\s+/g, " ");
}

/** Mencari indeks kolom header yang cocok persis dengan salah satu kandidat nama kolom. */
function cariIndeksHeaderKolom(
  headerNorm: readonly string[],
  kandidat: readonly string[],
): number {
  for (const target of kandidat) {
    const persis = headerNorm.indexOf(target);
    if (persis >= 0) return persis;
  }
  return -1;
}

/**
 * Mem-parse isi file CSV menjadi list item siap tampil di ScrollView preview Aslab.
 * Otomatis mencari baris header tabel (mengabaikan baris kop/judul di atas tabel,
 * seperti ekspor spreadsheet Laboratorium Informatika) dan hanya mengambil kolom
 * `nim` dan `nama` (+ `email` opsional bila memang ada di header).
 */
export function parseCsvBulk(
  jenis: JenisBulkInsert,
  teksCsv: string,
): BarisBulkItem[] {
  const trimmed = teksCsv.replace(/^\uFEFF/, "").trim();
  if (!trimmed) return [];

  const pemisah = deteksiPemisah(trimmed);
  const semuaBaris = pecahBarisCsv(trimmed, pemisah);
  if (semuaBaris.length === 0) return [];

  const KANDIDAT_NIM = ["nim", "nim mahasiswa", "nim praktikan", "nim asprak"];
  const KANDIDAT_NAMA = [
    "nama",
    "nama lengkap",
    "nama mahasiswa",
    "nama praktikan",
    "nama asprak",
  ];
  const KANDIDAT_EMAIL = ["email", "e-mail", "alamat email"];

  let indeksHeader = -1;
  for (let r = 0; r < semuaBaris.length; r += 1) {
    const norm = semuaBaris[r].map(normalisasiHeader);
    if (jenis === "lab") {
      const punyaNama = norm.includes("nama");
      const punyaGeo = norm.includes("latitude") || norm.includes("gedung");
      if (punyaNama && punyaGeo) {
        indeksHeader = r;
        break;
      }
    } else {
      const idxNim = cariIndeksHeaderKolom(norm, KANDIDAT_NIM);
      const idxNama = cariIndeksHeaderKolom(norm, KANDIDAT_NAMA);
      if (idxNim >= 0 && idxNama >= 0) {
        indeksHeader = r;
        break;
      }
      if (r === 0 && (idxNim >= 0 || cariIndeksHeaderKolom(norm, KANDIDAT_EMAIL) >= 0)) {
        indeksHeader = r;
        break;
      }
    }
  }

  const punyaHeader = indeksHeader >= 0;
  const headerNorm = punyaHeader
    ? semuaBaris[indeksHeader].map(normalisasiHeader)
    : [];

  const indeksKolom = (namaKolom: string, fallbackIdx: number): number => {
    if (!punyaHeader) return fallbackIdx;
    const idx = headerNorm.indexOf(namaKolom.toLowerCase());
    return idx >= 0 ? idx : fallbackIdx;
  };

  const idxNim = punyaHeader ? cariIndeksHeaderKolom(headerNorm, KANDIDAT_NIM) : 0;
  const idxNama = punyaHeader ? cariIndeksHeaderKolom(headerNorm, KANDIDAT_NAMA) : 1;
  const idxEmail = punyaHeader ? cariIndeksHeaderKolom(headerNorm, KANDIDAT_EMAIL) : -1;

  const mulaiBaris = punyaHeader ? indeksHeader + 1 : 0;
  const hasil: BarisBulkItem[] = [];

  for (let i = mulaiBaris; i < semuaBaris.length; i += 1) {
    const row = semuaBaris[i];

    if (jenis === "lab") {
      const data: DataBarisLabBulk = {
        nama: row[indeksKolom("nama", 0)] ?? "",
        gedung: row[indeksKolom("gedung", 1)] ?? "",
        latitude: row[indeksKolom("latitude", 2)] ?? "",
        longitude: row[indeksKolom("longitude", 3)] ?? "",
        radiusMeter: row[indeksKolom("radiusMeter", 4)] ?? "",
        gracePeriodMenit:
          row[indeksKolom("gracePeriodMenit", 5)] || String(GRACE_PERIOD_DEFAULT_MENIT),
        nominalDenda:
          row[indeksKolom("nominalDenda", 6)] || String(NOMINAL_DENDA_DEFAULT),
      };
      if (!data.nama.trim() && !data.gedung.trim() && !data.latitude.trim()) {
        continue;
      }
      const nomorBaris = hasil.length + 1;
      const masalah = validasiBarisBulk("lab", data);
      hasil.push({
        id: `lab-${nomorBaris}`,
        nomorBaris,
        data,
        diterima: masalah.length === 0,
        masalah,
      });
    } else {
      const nimNilai = (idxNim >= 0 ? row[idxNim] : row[0]) ?? "";
      const namaNilai = (idxNama >= 0 ? row[idxNama] : row[1]) ?? "";
      const emailNilai =
        idxEmail >= 0
          ? (row[idxEmail] ?? "")
          : !punyaHeader && row[2]
            ? row[2]
            : "";

      // Abaikan baris kosong / pemisah yang tidak memiliki NIM maupun Nama
      if (!nimNilai.trim() && !namaNilai.trim() && !emailNilai.trim()) {
        continue;
      }

      const data: DataBarisPenggunaBulk = {
        nim: nimNilai,
        nama: namaNilai,
        ...(idxEmail >= 0 || emailNilai ? { email: emailNilai } : {}),
      };
      const nomorBaris = hasil.length + 1;
      const masalah = validasiBarisBulk(jenis, data);
      hasil.push({
        id: `${jenis}-${nomorBaris}`,
        nomorBaris,
        data,
        diterima: masalah.length === 0,
        masalah,
      });
    }
  }

  return hasil;
}

/**
 * Mencocokkan 1 baris CSV (`nim`, `nama`, opsional `email`) ke daftar akun Firestore:
 * prioritas 1: NIM cocok persis; prioritas 2: Email cocok (bila diisi);
 * prioritas 3: Nama lengkap cocok (case-insensitive).
 */
export function cocokkanPenggunaBulk(
  baris: DataBarisPenggunaBulk,
  daftarPengguna: readonly ProfilUser[],
): ProfilUser | null {
  const nimTarget = baris.nim.trim();
  const namaTarget = baris.nama.trim().toLowerCase();
  const emailTarget = (baris.email ?? "").trim().toLowerCase();

  if (nimTarget) {
    const cocokNim = daftarPengguna.find((u) => (u.nim ?? "").trim() === nimTarget);
    if (cocokNim) return cocokNim;
  }
  if (emailTarget) {
    const cocokEmail = daftarPengguna.find(
      (u) => (u.email ?? "").trim().toLowerCase() === emailTarget,
    );
    if (cocokEmail) return cocokEmail;
  }
  if (namaTarget) {
    const cocokNama = daftarPengguna.find(
      (u) => (u.nama ?? "").trim().toLowerCase() === namaTarget,
    );
    if (cocokNama) return cocokNama;
  }
  return null;
}
