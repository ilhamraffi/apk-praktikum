// src/hooks/useLab.ts
// Peran: Hook real-time dan operasi CRUD laboratorium beserta koordinat GPS, radius, grace period, dan denda (SRS-11).
// Alur: Dipakai layar pengelolaan lab Aslab (`src/app/(aslab)/*`) serta peta & form sesi Asisten (`src/app/(asisten)/*`);
// membaca/menulis koleksi Firestore `labs` dan mengecek ketergantungan pada koleksi `sessions` sebelum penghapusan.
import { useEffect, useMemo, useState } from "react";
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from "@react-native-firebase/firestore";
import { db } from "../lib/firebase";
import { pesanError } from "../lib/errors";
import type { Lab } from "../types";

/** Batas radius laboratorium (sama dengan aturan Firestore & validasi presensi). */
export const RADIUS_MIN_METER = 1;
export const RADIUS_MAKS_METER = 250;

/** Input form laboratorium (tanpa id & timestamp). */
export interface InputLab {
  nama: string;
  gedung: string;
  mataKuliah?: string;
  latitude: number;
  longitude: number;
  radiusMeter: number;
  gracePeriodMenit?: number;
  nominalDenda?: number;
  aslabUids?: string[];
  asprakUids?: string[];
  praktikanUids?: string[];
}

/** Daftar laboratorium real-time, terurut nama. */
export function useDaftarLab() {
  // Simpan daftar lab, status loading, pesan error, dan info apakah data diambil dari cache HP
  const [lab, setLab] = useState<Lab[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [dariCache, setDariCache] = useState(false);

  // Dengarkan koleksi Firestore `labs` secara real-time terurut alfabetis berdasarkan nama lab
  useEffect(() => {
    // Ambil semua lab dari Firestore dan urutkan namanya dari A sampai Z
    const q = query(collection(db, "labs"), orderBy("nama", "asc"));
    // Pantau perubahan data lab secara langsung; ikut cek apakah data masih dari cache offline HP
    const unsub = onSnapshot(
      q,
      { includeMetadataChanges: true },
      (snap) => {
        // Gabungkan ID dokumen dengan isi datanya supaya mudah dipakai ulang saat pilih lab
        setLab(snap.docs.map((d) => ({ ...d.data(), id: d.id }) as Lab));
        setDariCache(snap.metadata.fromCache);
        setError(null);
        setLoading(false);
      },
      (err) => {
        // Kalau gagal ambil data (misalnya tidak ada internet/izin ditolak), tampilkan pesan error
        setError(pesanError(err));
        setLoading(false);
      },
    );
    // Matikan pemantauan data saat halaman ditutup biar aplikasi tidak berat
    return unsub;
  }, []);

  // Ubah daftar lab jadi kamus (Map) biar cepat dicari pakai ID lab
  const mapLab = useMemo(() => {
    const map = new Map<string, Lab>();
    for (const item of lab) if (item.id) map.set(item.id, item);
    return map;
  }, [lab]);

  return { lab, mapLab, loading, error, dariCache };
}

/** Menormalkan dan mengisi nilai bawaan input form laboratorium sebelum disimpan ke Firestore. */
function sanitasiInput(input: InputLab) {
  // Rapikan spasi di awal/akhir teks dan isi nilai bawaan kalau kolom opsional masih kosong
  return {
    nama: input.nama.trim(),
    gedung: input.gedung.trim(),
    mataKuliah: input.mataKuliah?.trim() ?? "",
    latitude: input.latitude,
    longitude: input.longitude,
    radiusMeter: input.radiusMeter,
    gracePeriodMenit: input.gracePeriodMenit ?? 15,
    nominalDenda: input.nominalDenda ?? 5000,
    aslabUids: input.aslabUids ?? [],
    asprakUids: input.asprakUids ?? [],
    praktikanUids: input.praktikanUids ?? [],
  };
}

/** Menambahkan dokumen laboratorium baru ke koleksi Firestore `labs` dan mengembalikan ID dokumennya. */
export async function buatLab(input: InputLab): Promise<string> {
  const data = sanitasiInput(input);
  // Pakai waktu server Firestore (`serverTimestamp`) biar jamnya seragam, bukan ikut jam HP
  const ref = await addDoc(collection(db, "labs"), {
    ...data,
    dibuatPada: serverTimestamp(),
    diubahPada: serverTimestamp(),
  });
  return ref.id;
}

/** Memperbarui data lokasi, radius, grace period, dan denda pada dokumen Firestore `labs/{id}`. */
export async function perbaruiLab(id: string, input: InputLab): Promise<void> {
  const data = sanitasiInput(input);
  // Update data lab saja tanpa menimpa daftar peserta/asprak yang sudah terdaftar di lab
  await updateDoc(doc(db, "labs", id), {
    nama: data.nama,
    gedung: data.gedung,
    mataKuliah: data.mataKuliah,
    latitude: data.latitude,
    longitude: data.longitude,
    radiusMeter: data.radiusMeter,
    gracePeriodMenit: data.gracePeriodMenit,
    nominalDenda: data.nominalDenda,
    diubahPada: serverTimestamp(),
  });
}

/**
 * Hapus laboratorium. Ditolak bila masih dirujuk oleh satu sesi atau lebih,
 * supaya presensi sesi tersebut tidak kehilangan sumber validasi lokasinya.
 */
export async function hapusLab(id: string): Promise<void> {
  // 1. Cek dulu di koleksi `sessions` apakah lab ini masih dipakai oleh jadwal praktikum
  const sesiSnap = await getDocs(
    query(collection(db, "sessions"), where("labId", "==", id)),
  );
  // 2. Kalau masih dipakai sesi, tolak hapus biar validasi lokasi & peta untuk sesi itu tidak rusak
  if (!sesiSnap.empty) {
    throw new Error(
      "Laboratorium ini masih dipakai oleh sesi praktikum. Pindahkan sesi ke laboratorium lain atau hapus sesinya terlebih dahulu.",
    );
  }
  // 3. Kalau sudah aman dan tidak dipakai sesi mana pun, baru hapus labnya
  await deleteDoc(doc(db, "labs", id));
}
