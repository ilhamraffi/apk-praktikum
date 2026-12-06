// src/lib/ai.ts
// Peran: Modul klasifikasi kategori alasan izin praktikan secara lokal di perangkat (`sakit`, `keluarga`, `keperluan`) tanpa panggilan HTTP.
// Alur: Dipanggil oleh `analisisUlangIzinPraktikan` di `src/hooks/useIzinPraktikan.ts` saat praktikan mengajukan atau menganalisis ulang izin;
// memuat bobot JSON & classifier dari `src/ai/kategori/*` dan mengembalikan label untuk disimpan ke `permissions/{id}.kategoriAI`.
import model from "../ai/kategori/model-kategori.json";
import { createKategoriClassifier } from "../ai/kategori/classifier";

/** Error khusus ketika teks alasan izin tidak memiliki kata yang dikenali kosakata model lokal. */
export class TeksTidakDikenaliKategori extends Error {
  constructor() {
    super("Teks belum dapat dikategorikan oleh model lokal. Pengajuan tetap dapat diperiksa asisten.");
    this.name = "TeksTidakDikenaliKategori";
  }
}

const LABEL_KATEGORI = new Set(["sakit", "keluarga", "keperluan"]);

let classify: ReturnType<typeof createKategoriClassifier> | undefined;

/** Mengklasifikasikan teks alasan izin menjadi salah satu label (`sakit`/`keluarga`/`keperluan`) menggunakan model lokal. */
export async function klasifikasikanAlasan(alasan: string): Promise<string> {
  // Lazy singleton: model disiapkan sekali, tidak pada setiap render/pengajuan.
  classify ??= createKategoriClassifier(model);
  const prediction = classify(alasan);
  if (prediction.label === null || prediction.status !== "predicted") {
    throw new TeksTidakDikenaliKategori();
  }
  if (!LABEL_KATEGORI.has(prediction.label)) {
    throw new Error("Label model kategori tidak valid.");
  }
  return prediction.label;
}

/** @deprecated Nama lama sebelum model kategori; dipertahankan agar import lama tetap jalan. */
export const TeksTidakDikenaliEDOM = TeksTidakDikenaliKategori;
