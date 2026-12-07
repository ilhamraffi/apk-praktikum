/*
 * ============================================================================
 * src/hooks/useSesi.ts — Manajemen Sesi Praktikum Real-Time, Anti-Bentrok Lab, Buka/Tutup Sesi, & Rotasi Kode
 * ============================================================================
 * Peran utama (SRS-02, SRS-03, SRS-04):
 *   1. Hook real-time `useDaftarSesi` (daftar sesi + mekanisme auto-close periodik) dan `useSesiDetail`
 *      (detail satu sesi + metadata kelasnya).
 *   2. Validasi otorisasi pengelolaan sesi (`bolehKelolaSesi`) dan validasi anti-bentrok jadwal pada
 *      laboratorium yang sama (`sesiSamaLab`, `cekJadwalLabBentrok`, `cariSesiAktifDiLabSama`).
 *   3. Aksi CRUD sesi tunggal maupun seri pertemuan mingguan (`buatSesi`, `perbaruiSesi`, `hapusSesi`,
 *      `perbaruiSeriSesi`, `hapusSeriSesi`) secara atomik menggunakan Firestore `writeBatch`.
 *   4. Siklus presensi sesi: `bukaSesi` (menyimpan `dibukaPada` sebagai acuan grace period denda,
 *      membuat kode presensi 6 karakter, opsional menutup sesi bentrok aktif, dan memicu push notification
 *      `sesi_dibuka`), `acakUlangKodePresensi`, `rotasiKodePresensiJikaKedaluwarsa`, dan `tutupSesi`.
 *
 * Alur terhubung:
 *   - Dipakai oleh layar Asisten (`src/app/asisten/*`), Aslab (`src/app/aslab/*`), dan Peta (`src/app/peta.tsx`).
 *   - Membaca/menulis koleksi Firestore `sessions`, `classes`, `users`, dan subkoleksi `sessions/{id}/attendance`.
 *   - Memicu push notification kegiatan (`sesi_dibuka`, `jadwal_berubah`) ke backend Vercel
 *     `POST /api/notifikasi/kirim` via `kirimNotifikasiKegiatan()` (`src/lib/notifikasi.ts`).
 */
import { useEffect, useMemo, useState } from "react";
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  updateDoc,
  where,
  writeBatch,
} from "@react-native-firebase/firestore";
import { auth, db } from "../lib/firebase";
import { pesanError } from "../lib/errors";
import { kirimNotifikasiKegiatan } from "../lib/notifikasi";
import type { Kelas, ProfilUser, Sesi } from "../types";
import {
  formatJamInput,
  formatTanggalPanjang,
  keDate,
  tambahMinggu,
  urutkanSesi,
} from "../utils/waktuSesi";
import { asistenPunyaAksesKelas } from "./useKelas";

/**
 * Mengecek kewenangan pengguna untuk membuat, mengubah, membuka, menutup, atau menghapus sebuah sesi.
 * Diizinkan apabila memenuhi salah satu dari 4 syarat:
 *   1. `uid` adalah asisten pemilik langsung sesi (`sesiAsistenUid === uid`).
 *   2. `uid` terdaftar sebagai asisten/penanggung jawab pada dokumen `classes/{classId}`.
 *   3. Profil `users/{uid}` memiliki peran global `ASLAB` (koordinator lab berhak mengelola semua sesi).
 *   4. Fallback kompatibilitas: sesi lama yang belum memiliki `sesiAsistenUid` maupun `classId`.
 */
async function bolehKelolaSesi(
  uid: string | undefined,
  classId: string | null | undefined,
  sesiAsistenUid?: string | null,
): Promise<boolean> {
  // Tanpa login -> langsung tolak.
  if (!uid) return false;
  // Jalur cepat 1: asisten pembuat/penanggung jawab langsung sesi ini.
  if (sesiAsistenUid && sesiAsistenUid === uid) return true;
  // Jalur 2: cek apakah `uid` tercantum sebagai asisten di dokumen kelas terkait.
  if (classId) {
    const kelasSnap = await getDoc(doc(db, "classes", classId));
    if (kelasSnap.exists() && asistenPunyaAksesKelas(kelasSnap.data() as Kelas, uid)) {
      return true;
    }
  }
  // Jalur 3: cek apakah akun memiliki peran `ASLAB` di koleksi `users`.
  const userSnap = await getDoc(doc(db, "users", uid));
  const userData = userSnap.data() as ProfilUser | undefined;
  if (userData?.role === "ASLAB") return true;
  // Jalur 4 (fallback): izinkan hanya untuk data legacy tanpa relasi asisten maupun kelas.
  return !sesiAsistenUid && !classId;
}

/**
 * Menentukan apakah dua sesi menempati laboratorium yang sama.
 * Prioritas 1: bandingkan `labId` persis bila keduanya terisi.
 * Prioritas 2 (fallback sesi lama): bandingkan nama `ruangan` secara case-insensitive.
 */
export function sesiSamaLab(
  a: { labId?: string | null; ruangan?: string | null },
  b: { labId?: string | null; ruangan?: string | null },
): boolean {
  const labIdA = typeof a.labId === "string" ? a.labId.trim() : "";
  const labIdB = typeof b.labId === "string" ? b.labId.trim() : "";
  if (labIdA && labIdB) {
    return labIdA === labIdB;
  }
  const ruangA = typeof a.ruangan === "string" ? a.ruangan.trim().toLowerCase() : "";
  const ruangB = typeof b.ruangan === "string" ? b.ruangan.trim().toLowerCase() : "";
  return Boolean(ruangA && ruangB && ruangA === ruangB);
}

/**
 * Memeriksa apakah ada kandidat jadwal baru/ubah yang waktunya bertabrakan di laboratorium yang sama
 * dengan sesi lain yang masih aktif atau terjadwal (`status !== "DITUTUP"`).
 * Mengembalikan pesan error siap tampil bila bentrok, atau `null` jika jadwal aman.
 */
export function cekJadwalLabBentrok(
  kandidatList: {
    mulai: Date;
    selesai: Date;
    labId?: string | null;
    ruangan: string;
    modul: string;
  }[],
  daftarSesiAda: readonly Sesi[],
  abaikanSesiId?: string,
): string | null {
  for (const kandidat of kandidatList) {
    const mulaiBaru = kandidat.mulai.getTime();
    const selesaiBaru = kandidat.selesai.getTime();
    if (!Number.isFinite(mulaiBaru) || !Number.isFinite(selesaiBaru)) continue;

    for (const sesiAda of daftarSesiAda) {
      // Abaikan dokumen sesi yang sedang diedit sendiri agar tidak bentrok dengan dirinya sendiri.
      if (abaikanSesiId && sesiAda.id === abaikanSesiId) continue;
      // Sesi yang sudah DITUTUP tidak lagi mengunci ruangan laboratorium.
      if (sesiAda.status === "DITUTUP") continue;
      // Hanya cek bentrok apabila kedua sesi menggunakan laboratorium yang sama.
      if (!sesiSamaLab(kandidat, sesiAda)) continue;

      const mulaiLama = keDate(sesiAda.mulai)?.getTime() ?? null;
      const selesaiLama = keDate(sesiAda.selesai)?.getTime() ?? null;
      if (mulaiLama == null || selesaiLama == null) continue;

      // Rumus irisan interval [mulaiBaru, selesaiBaru) vs [mulaiLama, selesaiLama):
      // bentrok bila `mulaiBaru < selesaiLama && selesaiBaru > mulaiLama`.
      if (mulaiBaru < selesaiLama && selesaiBaru > mulaiLama) {
        const tglLama = keDate(sesiAda.mulai)!;
        const tglSelesaiLama = keDate(sesiAda.selesai)!;
        const namaLab =
          kandidat.ruangan?.trim() || sesiAda.ruangan?.trim() || "laboratorium ini";
        const namaSesiLama =
          sesiAda.namaPraktikum?.trim() || "Praktikum lain";
        const modulLama = sesiAda.modul?.trim() ? ` (${sesiAda.modul.trim()})` : "";
        return `Jadwal bentrok di ${namaLab} dengan ${namaSesiLama}${modulLama} pada ${formatTanggalPanjang(tglLama)} pukul ${formatJamInput(tglLama)}–${formatJamInput(tglSelesaiLama)}.`;
      }
    }
  }
  return null;
}

/**
 * Hook daftar sesi real-time (opsional difilter per `kelasId`).
 *   - Jika `opsi.semua === false` (default): menyaring hanya sesi milik asisten yang login
 *     (baik melalui `asistenUid` maupun keanggotaan asisten di `classes`).
 *   - Jika `opsi.semua === true` (mis. untuk layar `src/app/peta.tsx` atau dashboard Aslab): menampilkan semua sesi.
 *   - Sekaligus menjalankan timer auto-close tiap 30 detik untuk menutup otomatis sesi `DIBUKA` yang habis waktunya.
 */
export function useDaftarSesi(kelasId?: string, opsi?: { semua?: boolean }) {
  const semua = opsi?.semua ?? false;
  const uidAktif = auth.currentUser?.uid ?? null;
  // Daftar mentah seluruh sesi hasil listener Firestore sebelum difilter kepemilikan asisten.
  const [sesiRaw, setSesiRaw] = useState<Sesi[]>([]);
  // Kumpulan ID kelas yang diajar/dikelola oleh asisten yang sedang login.
  const [milikKelasIds, setMilikKelasIds] = useState<Set<string>>(new Set());
  // Flag pemuatan awal listener `sessions`.
  const [loading, setLoading] = useState(true);
  // Pesan galat ramah apabila langganan Firestore gagal.
  const [error, setError] = useState<string | null>(null);
  // Menandakan apakah snapshot terbaru disajikan dari cache lokal offline Firestore.
  const [dariCache, setDariCache] = useState(false);

  // Effect 1: Dengarkan koleksi `classes` untuk memetakan kelas mana saja yang menjadi tanggung jawab asisten login.
  // Dilewati bila `semua === true` (mode Peta/Aslab) atau pengguna belum login.
  useEffect(() => {
    if (semua || !uidAktif) return;
    const unsubKelas = onSnapshot(
      query(collection(db, "classes")),
      (snap) => {
        const ids = new Set<string>();
        for (const d of snap.docs) {
          const data = d.data() as Kelas;
          if (asistenPunyaAksesKelas(data, uidAktif)) {
            ids.add(d.id);
          }
        }
        setMilikKelasIds(ids);
      },
      () => {},
    );
    return unsubKelas;
  }, [semua, uidAktif]);

  // Effect 2: Dengarkan koleksi `sessions` secara real-time (opsional difilter per `kelasId`),
  // sertakan `includeMetadataChanges` agar perubahan status offline/cache terdeteksi akurat.
  useEffect(() => {
    const q = kelasId
      ? query(collection(db, "sessions"), where("classId", "==", kelasId))
      : query(collection(db, "sessions"));
    const unsub = onSnapshot(
      q,
      { includeMetadataChanges: true },
      (snap) => {
        setSesiRaw(
          snap.docs
            .map((d) => ({ ...d.data(), id: d.id }) as Sesi)
            .sort(urutkanSesi),
        );
        setDariCache(snap.metadata.fromCache);
        setError(null);
        setLoading(false);
      },
      (err) => {
        setError(pesanError(err));
        setLoading(false);
      },
    );
    return unsub;
  }, [kelasId]);

  // Saring daftar sesi sesuai kepemilikan asisten aktif (kecuali mode `semua === true`).
  const sesi = useMemo(() => {
    if (semua || !uidAktif) return sesiRaw;
    return sesiRaw.filter(
      (s) =>
        s.asistenUid === uidAktif ||
        (s.classId && milikKelasIds.has(s.classId)),
    );
  }, [milikKelasIds, semua, sesiRaw, uidAktif]);

  /**
   * Effect 3 — Auto-Close Sesi Kedaluwarsa (setiap 30 detik):
   * Memeriksa sesi milik asisten yang masih berstatus `DIBUKA`. Bila waktu sekarang telah melewati
   * nilai terjauh antara jam `selesai` terjadwal dan `batasOtomatisTutup` (masa perpanjangan 15 menit
   * saat dibuka ulang), sesi otomatis diubah menjadi `DITUTUP` dan kode presensinya dihapus.
   */
  useEffect(() => {
    if (!uidAktif || sesiRaw.length === 0) return;

    const periksaAutoClose = () => {
      const sekarangMs = Date.now();
      for (const s of sesiRaw) {
        if (s.status !== "DIBUKA" || !s.id) continue;
        // Hanya asisten pemilik sesi / asisten kelas terkait yang berhak mengeksekusi auto-close.
        if (s.asistenUid && s.asistenUid !== uidAktif && !milikKelasIds.has(s.classId)) {
          continue;
        }
        const selesaiMs = keDate(s.selesai)?.getTime() ?? null;
        const perpanjanganMs = keDate(s.batasOtomatisTutup)?.getTime() ?? null;
        // Ambil batas akhir terbesar agar sesi yang baru dibuka ulang tidak langsung tertutup sebelum 15 menit.
        const batasAkhirMs =
          selesaiMs != null && perpanjanganMs != null
            ? Math.max(selesaiMs, perpanjanganMs)
            : (perpanjanganMs ?? selesaiMs);

        if (batasAkhirMs != null && sekarangMs >= batasAkhirMs) {
          void updateDoc(doc(db, "sessions", s.id), {
            status: "DITUTUP",
            kodePresensi: null,
            batasOtomatisTutup: null,
          }).catch(() => {
            // Fallback bila Firestore Security Rules hanya mengizinkan update field `status`.
            void updateDoc(doc(db, "sessions", s.id!), { status: "DITUTUP" }).catch(() => {});
          });
        }
      }
    };

    // Jalankan pemeriksaan segera saat data masuk, lalu ulangi berkala setiap 30 detik.
    periksaAutoClose();
    const timer = setInterval(periksaAutoClose, 30_000);
    return () => clearInterval(timer);
  }, [milikKelasIds, sesiRaw, uidAktif]);

  return { sesi, loading, error, dariCache };
}

/** State gabungan dokumen sesi dan dokumen kelas induknya untuk hook `useSesiDetail`. */
interface SesiDetailState {
  id: string | undefined;
  sesi: Sesi | null;
  kelas: Kelas | null;
  loaded: boolean;
  error: string | null;
}

/**
 * Hook detail satu sesi (`sessions/{sesiId}`) beserta metadata kelasnya (`classes/{classId}`) secara real-time.
 * Sekaligus menghitung `totalPraktikan` dari panjang array `kelas.pesertaUids`.
 */
export function useSesiDetail(sesiId?: string) {
  const [state, setState] = useState<SesiDetailState>({
    id: sesiId,
    sesi: null,
    kelas: null,
    loaded: false,
    error: null,
  });

  // Reset state secara sinkron saat parameter `sesiId` berganti agar data sesi sebelumnya tidak sempat berkedip.
  if (state.id !== sesiId) {
    setState({ id: sesiId, sesi: null, kelas: null, loaded: false, error: null });
  }

  // Effect 1: Dengarkan dokumen utama `sessions/{sesiId}` secara real-time.
  useEffect(() => {
    if (!sesiId) return;
    return onSnapshot(
      doc(db, "sessions", sesiId),
      (snap) =>
        setState((prev) => ({
          ...prev,
          sesi: snap.exists() ? ({ ...snap.data(), id: snap.id } as Sesi) : null,
          loaded: true,
          error: null,
        })),
      (err) =>
        setState((prev) => ({ ...prev, loaded: true, error: pesanError(err) })),
    );
  }, [sesiId]);

  // Effect 2: Setelah `classId` sesi tersedia, dengarkan dokumen `classes/{classId}` untuk total peserta & label kelas.
  useEffect(() => {
    const classId = state.sesi?.classId;
    if (!classId || classId.includes("/")) return;
    return onSnapshot(
      doc(db, "classes", classId),
      (snap) =>
        setState((prev) => ({
          ...prev,
          kelas: snap.exists() ? ({ ...snap.data(), id: snap.id } as Kelas) : null,
        })),
      () => setState((prev) => ({ ...prev, kelas: null })),
    );
  }, [state.sesi?.classId]);

  return {
    sesi: state.sesi,
    kelas: state.kelas,
    totalPraktikan: state.kelas?.pesertaUids?.length ?? 0,
    loading: Boolean(sesiId) && !state.loaded,
    error: state.error,
  };
}

/** Input form sesi. `mulai`/`selesai` berupa Date (disimpan Firestore sebagai Timestamp). */
export interface InputSesi {
  classId: string;
  namaPraktikum: string; // disalin dari nama kelas
  modul: string;
  mulai: Date;
  selesai: Date;
  ruangan: string; // keterangan tampilan (nama laboratorium)
  labId?: string; // rujukan `labs/{labId}` untuk validasi lokasi
}

/** Batas maksimum jumlah pertemuan berulang dalam satu seri (kira-kira satu semester = 20 minggu). */
export const MAKS_PERTEMUAN = 20;

/**
 * Membuat satu sesi tunggal, atau rangkaian seri mingguan (`jumlahPertemuan` > 1, maks `MAKS_PERTEMUAN`).
 * Alur eksekusi:
 *   1. Validasi login & kewenangan `bolehKelolaSesi` terhadap `input.classId`.
 *   2. Bangun daftar kandidat pertemuan 1..n (geser +7 hari tiap pertemuan lewat `tambahMinggu`).
 *   3. Validasi anti-bentrok lab (`cekJadwalLabBentrok`) terhadap seluruh sesi yang ada di Firestore.
 *   4. Tulis seluruh dokumen sesi baru secara atomik dengan `writeBatch` (berhasil semua atau gagal semua).
 */
export async function buatSesi(
  input: InputSesi,
  jumlahPertemuan = 1,
): Promise<string[]> {
  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error("Silakan masuk sebagai asisten terlebih dahulu.");
  }

  // Pastikan kelas yang dipilih memang ditugaskan kepada asisten yang sedang login (atau pengguna adalah ASLAB).
  const bolehBuat = await bolehKelolaSesi(uid, input.classId);
  if (!bolehBuat) {
    throw new Error("Anda hanya dapat membuat sesi pada kelas yang ditugaskan kepada Anda.");
  }
  const kelasSnap = await getDoc(doc(db, "classes", input.classId));
  const kelasData = kelasSnap.data() as Kelas | undefined;
  // Tentukan asisten penanggung jawab utama sesi dari metadata kelas (fallback ke pembuat).
  const penanggungJawabUid =
    kelasData?.asistenUid ?? kelasData?.asistenUids?.[0] ?? uid;

  // Batasi jumlah pertemuan pada rentang [1, MAKS_PERTEMUAN] dan bentuk kandidat jadwal tiap minggu.
  const n = Math.max(1, Math.min(MAKS_PERTEMUAN, Math.floor(jumlahPertemuan)));
  const kandidatList = Array.from({ length: n }, (_, i) => ({
    mulai: tambahMinggu(input.mulai, i),
    selesai: tambahMinggu(input.selesai, i),
    labId: input.labId ?? null,
    ruangan: input.ruangan.trim(),
    modul: n > 1 ? `Pertemuan ${i + 1}` : input.modul.trim(),
  }));

  // Validasi anti-bentrok terhadap seluruh sesi aktif/terjadwal di laboratorium yang sama.
  const semuaSesiSnap = await getDocs(collection(db, "sessions"));
  const daftarSesiAda = semuaSesiSnap.docs.map(
    (d) => ({ ...d.data(), id: d.id }) as Sesi,
  );
  const pesanBentrok = cekJadwalLabBentrok(kandidatList, daftarSesiAda);
  if (pesanBentrok) {
    throw new Error(pesanBentrok);
  }

  // Buat `seriId` bersama hanya jika jumlah pertemuan > 1 agar rangkaian bisa diedit/dihapus sekaligus.
  const seriId = n > 1 ? doc(collection(db, "sessions")).id : null;
  const batch = writeBatch(db);
  const ids: string[] = [];

  for (let i = 0; i < n; i++) {
    const ref = doc(collection(db, "sessions"));
    const kandidat = kandidatList[i]!;
    ids.push(ref.id);
    batch.set(ref, {
      classId: input.classId,
      asistenUid: penanggungJawabUid,
      namaPraktikum: input.namaPraktikum.trim(),
      modul: kandidat.modul,
      mulai: kandidat.mulai,
      selesai: kandidat.selesai,
      ruangan: kandidat.ruangan,
      labId: kandidat.labId,
      status: "BELUM_DIBUKA",
      seriId,
      pertemuanKe: n > 1 ? i + 1 : null,
    });
  }

  // Commit atomik ke koleksi Firestore `sessions`.
  await batch.commit();
  return ids;
}

/**
 * Memperbarui detail satu dokumen sesi di `sessions/{id}`:
 *   1. Validasi keberadaan dokumen & otorisasi `bolehKelolaSesi`.
 *   2. Validasi anti-bentrok jadwal lab dengan mengabaikan dokumen `id` itu sendiri.
 *   3. Simpan perubahan lewat `updateDoc`.
 *   4. Bila jam `mulai`, `selesai`, `labId`, atau `ruangan` berubah, kirim push notification
 *      `jadwal_berubah` secara best-effort ke backend `/api/notifikasi/kirim`.
 */
export async function perbaruiSesi(
  id: string,
  input: Partial<InputSesi>,
): Promise<void> {
  const uid = auth.currentUser?.uid;
  const sesiRef = doc(db, "sessions", id);
  const sesiSnap = await getDoc(sesiRef);
  if (!sesiSnap.exists()) {
    throw new Error("Sesi tidak ditemukan.");
  }
  const sesiSekarang = { ...sesiSnap.data(), id: sesiSnap.id } as Sesi;
  if (!(await bolehKelolaSesi(uid, sesiSekarang.classId, sesiSekarang.asistenUid))) {
    throw new Error("Anda hanya dapat mengubah sesi dari kelas yang Anda kelola sendiri.");
  }

  // Gabungkan nilai input baru dengan nilai eksisting untuk pengecekan bentrok ruangan/waktu.
  const mulaiBaru = input.mulai ?? keDate(sesiSekarang.mulai);
  const selesaiBaru = input.selesai ?? keDate(sesiSekarang.selesai);
  const labIdBaru = input.labId !== undefined ? input.labId : sesiSekarang.labId;
  const ruanganBaru =
    input.ruangan !== undefined ? input.ruangan.trim() : sesiSekarang.ruangan;
  const modulBaru =
    input.modul !== undefined ? input.modul.trim() : sesiSekarang.modul;

  if (mulaiBaru && selesaiBaru) {
    const semuaSesiSnap = await getDocs(collection(db, "sessions"));
    const daftarSesiAda = semuaSesiSnap.docs.map(
      (d) => ({ ...d.data(), id: d.id }) as Sesi,
    );
    const pesanBentrok = cekJadwalLabBentrok(
      [
        {
          mulai: mulaiBaru,
          selesai: selesaiBaru,
          labId: labIdBaru ?? null,
          ruangan: ruanganBaru,
          modul: modulBaru,
        },
      ],
      daftarSesiAda,
      id,
    );
    if (pesanBentrok) {
      throw new Error(pesanBentrok);
    }
  }

  await updateDoc(sesiRef, {
    ...input,
    asistenUid: sesiSekarang.asistenUid ?? uid ?? null,
  });

  // Deteksi apakah ada perubahan waktu atau lokasi lab agar notifikasi tidak terkirim bila hanya mengedit judul/modul.
  const jadwalBerubah =
    (input.mulai && input.mulai.getTime() !== keDate(sesiSekarang.mulai)?.getTime()) ||
    (input.selesai && input.selesai.getTime() !== keDate(sesiSekarang.selesai)?.getTime()) ||
    (input.labId !== undefined && input.labId !== sesiSekarang.labId) ||
    (input.ruangan !== undefined && input.ruangan.trim() !== sesiSekarang.ruangan);

  // Kirim push notification perubahan jadwal ke seluruh praktikan kelas secara non-blocking via `/api/notifikasi/kirim`.
  if (jadwalBerubah) {
    void kirimNotifikasiKegiatan({ jenis: "jadwal_berubah", sessionId: id });
  }
}

/**
 * Menghapus dokumen sesi `sessions/{id}` beserta subkoleksi `attendance`-nya.
 * Mencoba menghapus subkoleksi `attendance` terlebih dahulu via `writeBatch`; bila Firestore Security Rules
 * melarang penghapusan `attendance` dari klien, tetap melanjutkan penghapusan dokumen sesi induk.
 */
export async function hapusSesi(id: string): Promise<void> {
  const uid = auth.currentUser?.uid;
  const sesiSnap = await getDoc(doc(db, "sessions", id));
  const sesiData = sesiSnap.data() as Sesi | undefined;
  if (sesiData && !(await bolehKelolaSesi(uid, sesiData.classId, sesiData.asistenUid))) {
    throw new Error("Anda hanya dapat menghapus sesi pada kelas yang Anda kelola.");
  }
  try {
    const attSnap = await getDocs(collection(db, "sessions", id, "attendance"));
    if (!attSnap.empty) {
      const batch = writeBatch(db);
      attSnap.docs.forEach((d) => batch.delete(d.ref));
      await batch.commit();
    }
  } catch {
    // Jika Firestore Security Rules memblokir delete pada subkoleksi attendance
    // (allow update, delete: if false), tetap lanjutkan menghapus dokumen sesi induk.
  }
  await deleteDoc(doc(db, "sessions", id));
}

/** Alfabet kode presensi tanpa karakter ambigu (tanpa `0/O` dan `1/I`) agar mudah dibaca di papan tulis/proyektor. */
const KARAKTER_KODE_PRESENSI = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
/** Masa aktif tambahan (15 menit) ketika asisten membuka ulang sesi yang jam selesainya sudah terlewati. */
const DURASI_BUKA_ULANG_MS = 15 * 60 * 1000; // 15 menit masa aktif tambahan saat dibuka ulang
/** Masa berlaku satu kode presensi (15 menit) sebelum otomatis dirotasi oleh `rotasiKodePresensiJikaKedaluwarsa`. */
const DURASI_KODE_PRESENSI_MS = 15 * 60 * 1000; // masa berlaku satu kode presensi sebelum dirotasi

/** Menghasilkan kode presensi acak 6 karakter yang jelas dibaca (bebas karakter 0/O/1/I). */
export function buatKodePresensiAcak(panjang = 6): string {
  let hasil = "";
  for (let i = 0; i < panjang; i++) {
    const idx = Math.floor(Math.random() * KARAKTER_KODE_PRESENSI.length);
    hasil += KARAKTER_KODE_PRESENSI[idx];
  }
  return hasil;
}

/**
 * Mengecek apakah di laboratorium yang sama masih ada sesi lain yang sedang berstatus `DIBUKA`.
 * Dipakai sebelum `bukaSesi` agar asisten mendapat konfirmasi penutupan sesi sebelumnya bila terjadi tumpang tindih.
 */
export async function cariSesiAktifDiLabSama(
  sesiTarget: Pick<Sesi, "id" | "labId" | "ruangan">,
): Promise<Sesi[]> {
  const aktifSnap = await getDocs(
    query(collection(db, "sessions"), where("status", "==", "DIBUKA")),
  );
  const hasil: Sesi[] = [];
  for (const d of aktifSnap.docs) {
    // Abaikan sesi target sendiri.
    if (sesiTarget.id && d.id === sesiTarget.id) continue;
    const sesiAktif = { ...d.data(), id: d.id } as Sesi;
    if (sesiSamaLab(sesiTarget, sesiAktif)) {
      hasil.push(sesiAktif);
    }
  }
  return hasil;
}

/**
 * Membuka sesi presensi praktikum (`sessions/{id}` -> `status: "DIBUKA"`).
 *
 * Alur lengkap `bukaSesi`:
 *   1. Validasi keberadaan dokumen sesi dan hak akses asisten/Aslab (`bolehKelolaSesi`).
 *   2. Jika `opsi.paksaTutupSesiLain === true` (setelah konfirmasi di UI), cari dan tutup otomatis
 *      semua sesi lain yang masih `DIBUKA` di laboratorium yang sama agar satu lab tidak punya 2 sesi aktif.
 *   3. Bangkitkan kode presensi acak 6 karakter (`kodeBaru`) untuk verifikasi kehadiran di ruangan.
 *   4. Periksa apakah jam sekarang sudah melewati jam `selesai` terjadwal:
 *      - Jika sudah lewat (sesi dibuka ulang/susulan), tetapkan `batasOtomatisTutup` = sekarang + 15 menit
 *        supaya sesi tidak terbuka selamanya dan kelak ditutup otomatis oleh `useDaftarSesi`.
 *   5. Penetapan `dibukaPada` sebagai ACUAN GRACE PERIOD DENDA:
 *      - `const dibukaPada = keDate(sesiData.dibukaPada) ?? sekarang;`
 *      - Nilai ini menyimpan waktu PERTAMA KALI asisten menekan "Buka Sesi", yang kemudian dibaca
 *        oleh backend `POST /api/presensi/catat` untuk menghitung toleransi keterlambatan (grace period)
 *        dan nominal denda keterlambatan praktikan.
 *      - Sengaja menggunakan operator `??` agar nilai `dibukaPada` lama TIDAK tertimpa apabila asisten
 *        menutup lalu membuka ulang sesi untuk presensi susulan (perhitungan keterlambatan tetap adil).
 *   6. Simpan perubahan ke Firestore `sessions/{id}` (dengan fallback aman bila rules menolak field tambahan).
 *   7. Kirim push notification `sesi_dibuka` secara non-blocking lewat `kirimNotifikasiKegiatan()`
 *      -> `POST /api/notifikasi/kirim`, sehingga semua praktikan di kelas langsung menerima notifikasi
 *      dengan deep-link menuju `/praktikan/presensi/[sessionId]`.
 */
export async function bukaSesi(
  id: string,
  opsi?: { paksaTutupSesiLain?: boolean },
): Promise<string> {
  const uid = auth.currentUser?.uid;
  const sesiRef = doc(db, "sessions", id);
  const sesiSnap = await getDoc(sesiRef);
  if (!sesiSnap.exists()) {
    throw new Error("Sesi praktikum tidak ditemukan.");
  }
  const sesiData = { ...sesiSnap.data(), id: sesiSnap.id } as Sesi;
  if (!(await bolehKelolaSesi(uid, sesiData.classId, sesiData.asistenUid))) {
    throw new Error("Anda hanya dapat membuka sesi praktikum pada kelas tanggung jawab Anda.");
  }

  // Langkah 2: Jika asisten sudah menyetujui dialog konfirmasi bentrok lab, tutup semua sesi aktif lain di lab yang sama.
  if (opsi?.paksaTutupSesiLain) {
    const sesiBentrokAktif = await cariSesiAktifDiLabSama(sesiData);
    for (const sLain of sesiBentrokAktif) {
      if (!sLain.id) continue;
      try {
        await updateDoc(doc(db, "sessions", sLain.id), {
          status: "DITUTUP",
          kodePresensi: null,
          batasOtomatisTutup: null,
        });
      } catch {
        // Fallback jika rules membatasi field update.
        await updateDoc(doc(db, "sessions", sLain.id), { status: "DITUTUP" });
      }
    }
  }

  // Langkah 3 & 4: Buat kode presensi baru dan hitung batas auto-close (+15 menit bila dibuka lewat jam selesai).
  const kodeBaru = buatKodePresensiAcak(6);
  const sekarang = new Date();
  const selesaiDate = keDate(sesiData.selesai);
  const sudahLewatJamSelesai =
    selesaiDate != null && sekarang.getTime() >= selesaiDate.getTime();
  const batasOtomatisTutup = sudahLewatJamSelesai
    ? new Date(sekarang.getTime() + DURASI_BUKA_ULANG_MS)
    : null;
  // Langkah 5 (KUNCI GRACE PERIOD DENDA): Simpan waktu pertama kali asisten menekan Buka Sesi sebagai
  // titik acuan grace period keterlambatan di backend `/api/presensi/catat` (tidak menimpa nilai lama saat dibuka ulang).
  const dibukaPada = keDate(sesiData.dibukaPada) ?? sekarang;

  // Langkah 6: Tulis status `DIBUKA`, `dibukaPada`, kode presensi, waktu pembuatan kode, dan batas auto-close ke Firestore.
  try {
    await updateDoc(sesiRef, {
      status: "DIBUKA",
      dibukaPada,
      kodePresensi: kodeBaru,
      kodeDibuatPada: sekarang,
      batasOtomatisTutup,
    });
  } catch {
    // Fallback aman apabila Firestore Security Rules di server menolak field tambahan.
    await updateDoc(sesiRef, { status: "DIBUKA" });
  }
  // Langkah 7: Kirim push notification `sesi_dibuka` ke seluruh praktikan kelas via backend `POST /api/notifikasi/kirim`
  // (non-blocking / fire-and-forget agar kegagalan jaringan notif tidak menggagalkan pembukaan sesi).
  void kirimNotifikasiKegiatan({ jenis: "sesi_dibuka", sessionId: id });
  return kodeBaru;
}

/** Mengacak ulang kode presensi secara manual oleh asisten saat sesi sedang berstatus `DIBUKA`. */
export async function acakUlangKodePresensi(id: string): Promise<string> {
  const uid = auth.currentUser?.uid;
  const sesiRef = doc(db, "sessions", id);
  const sesiSnap = await getDoc(sesiRef);
  if (!sesiSnap.exists()) {
    throw new Error("Sesi praktikum tidak ditemukan.");
  }
  const sesiData = sesiSnap.data() as Sesi;
  if (!(await bolehKelolaSesi(uid, sesiData.classId, sesiData.asistenUid))) {
    throw new Error("Anda hanya dapat memperbarui kode sesi pada kelas tanggung jawab Anda.");
  }
  if (sesiData.status !== "DIBUKA") {
    throw new Error("Kode presensi hanya dapat diacak saat sesi sedang dibuka.");
  }
  const kodeBaru = buatKodePresensiAcak(6);
  await updateDoc(sesiRef, { kodePresensi: kodeBaru, kodeDibuatPada: new Date() });
  return kodeBaru;
}

/**
 * Merotasi kode presensi secara otomatis apabila umur kode telah melewati 15 menit (`DURASI_KODE_PRESENSI_MS`).
 * Dipanggil ketika asisten membuka layar detail sesi agar kode lama yang mungkin dibocorkan tidak lagi berlaku.
 * Mengembalikan `true` jika kode baru berhasil diterbitkan, atau `false` bila masih berlaku / bukan pemilik / sesi tidak dibuka.
 */
export async function rotasiKodePresensiJikaKedaluwarsa(
  id: string,
): Promise<boolean> {
  const uid = auth.currentUser?.uid;
  const sesiRef = doc(db, "sessions", id);
  const sesiSnap = await getDoc(sesiRef);
  if (!sesiSnap.exists()) return false;
  const sesiData = { ...sesiSnap.data(), id: sesiSnap.id } as Sesi;
  if (sesiData.status !== "DIBUKA") return false;
  if (!sesiData.kodePresensi) return false;
  if (!(await bolehKelolaSesi(uid, sesiData.classId, sesiData.asistenUid))) return false;

  // Periksa umur kode saat ini; bila belum mencapai 15 menit, pertahankan kode yang ada.
  const dibuat = keDate(sesiData.kodeDibuatPada)?.getTime() ?? null;
  if (dibuat != null && Date.now() - dibuat < DURASI_KODE_PRESENSI_MS) {
    return false;
  }

  const kodeBaru = buatKodePresensiAcak(6);
  try {
    await updateDoc(sesiRef, {
      kodePresensi: kodeBaru,
      kodeDibuatPada: new Date(),
    });
  } catch {
    // Fallback apabila rules hanya memperbolehkan perubahan field `kodePresensi`.
    await updateDoc(sesiRef, { kodePresensi: kodeBaru });
  }
  return true;
}

/**
 * Menutup sesi praktikum di Firestore (`sessions/{id}` -> `status: "DITUTUP"`),
 * sekaligus menghapus `kodePresensi` dan `batasOtomatisTutup` agar tidak ada lagi praktikan yang bisa presensi.
 */
export async function tutupSesi(id: string): Promise<void> {
  const uid = auth.currentUser?.uid;
  const sesiRef = doc(db, "sessions", id);
  const sesiSnap = await getDoc(sesiRef);
  const sesiData = sesiSnap.data() as Sesi | undefined;
  if (sesiData && !(await bolehKelolaSesi(uid, sesiData.classId, sesiData.asistenUid))) {
    throw new Error("Anda hanya dapat menutup sesi praktikum pada kelas tanggung jawab Anda.");
  }
  try {
    await updateDoc(sesiRef, {
      status: "DITUTUP",
      kodePresensi: null,
      batasOtomatisTutup: null,
    });
  } catch {
    // Fallback aman apabila Security Rules menolak field tambahan.
    await updateDoc(sesiRef, { status: "DITUTUP" });
  }
}

/**
 * Memperbarui seluruh sesi dalam satu seri pertemuan berulang (`seriId`) secara atomik:
 *   1. Muat semua dokumen dengan `seriId` sama lalu urutkan berdasarkan `pertemuanKe`.
 *   2. Pastikan pengguna berhak mengelola setiap sesi dalam seri tersebut.
 *   3. Geser jadwal pertemuan ke-i sebesar `idx * 7 hari` dari `input.mulai` & `input.selesai`.
 *   4. Validasi anti-bentrok lab hanya terhadap sesi DI LUAR seri ini (`sesiLuarSeri`).
 *   5. Commit seluruh pembaruan lewat `writeBatch`, lalu kirim notifikasi `jadwal_berubah` via `/api/notifikasi/kirim`.
 */
export async function perbaruiSeriSesi(
  seriId: string,
  input: InputSesi,
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error("Silakan masuk sebagai asisten terlebih dahulu.");
  }
  const seriSnap = await getDocs(
    query(collection(db, "sessions"), where("seriId", "==", seriId)),
  );
  if (seriSnap.empty) {
    throw new Error("Rangkaian sesi tidak ditemukan.");
  }
  const daftarSeri = seriSnap.docs
    .map((d) => ({ ...d.data(), id: d.id }) as Sesi)
    .sort((a, b) => (a.pertemuanKe ?? 0) - (b.pertemuanKe ?? 0));

  // Cek otorisasi di seluruh anggota seri sebelum menulis apa pun.
  for (const s of daftarSeri) {
    if (!(await bolehKelolaSesi(uid, s.classId, s.asistenUid))) {
      throw new Error("Anda hanya dapat mengubah sesi pada kelas tanggung jawab Anda.");
    }
  }

  // Susun jadwal baru untuk tiap pertemuan mingguan dalam seri.
  const kandidatList = daftarSeri.map((s, idx) => ({
    mulai: tambahMinggu(input.mulai, idx),
    selesai: tambahMinggu(input.selesai, idx),
    labId: input.labId ?? null,
    ruangan: input.ruangan.trim(),
    modul: s.modul || `Pertemuan ${idx + 1}`,
  }));

  // Kumpulkan semua sesi di luar seri ini untuk pengecekan bentrok ruangan/waktu.
  const seriIdSet = new Set(daftarSeri.map((s) => s.id));
  const semuaSesiSnap = await getDocs(collection(db, "sessions"));
  const sesiLuarSeri = semuaSesiSnap.docs
    .filter((d) => !seriIdSet.has(d.id))
    .map((d) => ({ ...d.data(), id: d.id }) as Sesi);

  const pesanBentrok = cekJadwalLabBentrok(kandidatList, sesiLuarSeri);
  if (pesanBentrok) {
    throw new Error(pesanBentrok);
  }

  // Tulis pembaruan semua dokumen seri dalam satu batch atomik.
  const batch = writeBatch(db);
  daftarSeri.forEach((s, idx) => {
    const kandidat = kandidatList[idx]!;
    batch.update(doc(db, "sessions", s.id!), {
      classId: input.classId,
      namaPraktikum: input.namaPraktikum.trim(),
      mulai: kandidat.mulai,
      selesai: kandidat.selesai,
      ruangan: kandidat.ruangan,
      labId: kandidat.labId,
      asistenUid: s.asistenUid ?? uid,
    });
  });
  await batch.commit();
  // Kirim satu notifikasi `jadwal_berubah` mewakili seri (berdasarkan ID pertemuan pertama) ke `/api/notifikasi/kirim`.
  const pertamaId = daftarSeri[0]?.id;
  if (pertamaId) {
    void kirimNotifikasiKegiatan({ jenis: "jadwal_berubah", sessionId: pertamaId });
  }
}

/**
 * Menghapus seluruh sesi (beserta subkoleksi `attendance`-nya) dalam satu rangkaian seri pertemuan (`seriId`).
 * Memastikan seluruh dokumen dalam seri berhak dihapus sebelum mulai mengeksekusi `hapusSesi` satu per satu.
 */
export async function hapusSeriSesi(seriId: string): Promise<void> {
  const uid = auth.currentUser?.uid;
  const seriSnap = await getDocs(
    query(collection(db, "sessions"), where("seriId", "==", seriId)),
  );
  if (seriSnap.empty) return;

  // Verifikasi otorisasi semua dokumen seri terlebih dahulu agar tidak terhapus setengah jalan.
  for (const d of seriSnap.docs) {
    const data = d.data() as Sesi;
    if (!(await bolehKelolaSesi(uid, data.classId, data.asistenUid))) {
      throw new Error("Anda hanya dapat menghapus sesi pada kelas tanggung jawab Anda.");
    }
  }

  // Hapus tiap sesi menggunakan helper `hapusSesi` agar subkoleksi `attendance` ikut dibersihkan.
  for (const d of seriSnap.docs) {
    await hapusSesi(d.id);
  }
}
