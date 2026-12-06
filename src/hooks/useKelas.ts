// src/hooks/useKelas.ts
// Peran: Hook real-time dan operasi CRUD kelas, penugasan asprak, serta distribusi praktikan oleh Aslab.
// Alur: Dipakai layar manajemen kelas Aslab (`src/app/(aslab)/*`) serta daftar kelas/sesi Asisten (`src/app/(asisten)/*`);
// membaca dan menulis koleksi Firestore `classes`, `sessions`, subkoleksi `attendance`, serta memverifikasi peran di `users`.
import { useEffect, useMemo, useState } from "react";
import {
  addDoc,
  arrayRemove,
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  orderBy,
  query,
  updateDoc,
  where,
  writeBatch,
} from "@react-native-firebase/firestore";
import { auth, db } from "../lib/firebase";
import { pesanError } from "../lib/errors";
import type { Kelas, ProfilUser } from "../types";

/** Mengembalikan daftar UID asprak unik pada suatu kelas (mendukung `asistenUids` & `asistenUid` lama). */
export function daftarAsprakKelas(
  kelas: Pick<Kelas, "asistenUid" | "asistenUids"> | null | undefined,
): string[] {
  if (!kelas) return [];
  const hasil = new Set<string>();
  if (Array.isArray(kelas.asistenUids)) {
    for (const id of kelas.asistenUids) {
      if (typeof id === "string" && id.trim()) hasil.add(id.trim());
    }
  }
  if (typeof kelas.asistenUid === "string" && kelas.asistenUid.trim()) {
    hasil.add(kelas.asistenUid.trim());
  }
  return [...hasil];
}

/** Apakah UID asprak ditugaskan pada kelas tersebut. */
export function asistenPunyaAksesKelas(
  kelas: Pick<Kelas, "asistenUid" | "asistenUids"> | null | undefined,
  uid: string | null | undefined,
): boolean {
  if (!kelas || !uid) return false;
  return daftarAsprakKelas(kelas).includes(uid);
}

/** Memverifikasi bahwa pengguna yang sedang login memiliki peran `ASLAB` di Firestore `users/{uid}` sebelum mengubah data kelas. */
async function pastikanPenggunaAslab(): Promise<string> {
  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error("Silakan masuk sebagai Aslab terlebih dahulu.");
  }
  const snap = await getDoc(doc(db, "users", uid));
  const data = snap.data() as ProfilUser | undefined;
  if (!snap.exists() || data?.role !== "ASLAB") {
    throw new Error("Hanya Aslab yang dapat mengelola kelas dan distribusi peserta.");
  }
  return uid;
}

/**
 * Daftar kelas real-time.
 * Jika `semua === false` (default), hanya menampilkan kelas yang ditugaskan kepada asprak
 * yang sedang login (`asistenUid` atau ada di `asistenUids`).
 * Jika `semua === true` (untuk Aslab dan Peta Laboratorium), seluruh kelas dikembalikan.
 */
export function useDaftarKelas(opsi?: { semua?: boolean }) {
  const semua = opsi?.semua ?? false;
  const uidAktif = auth.currentUser?.uid ?? null;
  const [kelasRaw, setKelasRaw] = useState<Kelas[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Dengarkan seluruh dokumen koleksi Firestore `classes` terurut berdasarkan kode kelas
  useEffect(() => {
    const q = query(collection(db, "classes"), orderBy("kode", "asc"));
    const unsub = onSnapshot(
      q,
      (snap) => {
        setKelasRaw(
          snap.docs.map((d) => ({ ...d.data(), id: d.id }) as Kelas),
        );
        setError(null);
        setLoading(false);
      },
      (err) => {
        setError(pesanError(err));
        setLoading(false);
      },
    );
    return unsub;
  }, []);

  const kelas = useMemo(() => {
    if (semua || !uidAktif) return kelasRaw;
    return kelasRaw.filter((k) => asistenPunyaAksesKelas(k, uidAktif));
  }, [kelasRaw, semua, uidAktif]);

  const mapKelas = useMemo(() => {
    const map = new Map<string, Kelas>();
    for (const k of kelas) if (k.id) map.set(k.id, k);
    return map;
  }, [kelas]);

  return { kelas, mapKelas, loading, error };
}

/** Membuat dokumen kelas baru di koleksi Firestore `classes` (khusus peran Aslab). */
export async function buatKelas(input: {
  nama: string;
  kode: string;
  asistenUids?: string[];
}): Promise<string> {
  await pastikanPenggunaAslab();
  const asistenUids = [
    ...new Set((input.asistenUids ?? []).map((id) => id.trim()).filter(Boolean)),
  ];
  const ref = await addDoc(collection(db, "classes"), {
    nama: input.nama.trim(),
    kode: input.kode.trim(),
    pesertaUids: [],
    asistenUids,
    asistenUid: asistenUids[0] ?? null,
  });
  return ref.id;
}

/** Memperbarui nama/kode kelas di `classes/{id}` sekaligus menyinkronkan `namaPraktikum` pada seluruh dokumen `sessions` terkait. */
export async function perbaruiKelas(
  id: string,
  input: { nama: string; kode: string },
): Promise<void> {
  await pastikanPenggunaAslab();
  const nama = input.nama.trim();
  await updateDoc(doc(db, "classes", id), {
    nama,
    kode: input.kode.trim(),
  });
  const sesiSnap = await getDocs(
    query(collection(db, "sessions"), where("classId", "==", id)),
  );
  if (!sesiSnap.empty) {
    const batch = writeBatch(db);
    sesiSnap.docs.forEach((d) => batch.update(d.ref, { namaPraktikum: nama }));
    await batch.commit();
  }
}

/** Hapus kelas beserta semua sesinya (dan presensi sesi). Khusus Aslab. */
export async function hapusKelas(id: string): Promise<void> {
  await pastikanPenggunaAslab();
  const sesiSnap = await getDocs(
    query(collection(db, "sessions"), where("classId", "==", id)),
  );
  for (const s of sesiSnap.docs) {
    await hapusSesiDalam(s.id);
  }
  await deleteDoc(doc(db, "classes", id));
}

/** Helper internal untuk menghapus subkoleksi `sessions/{sesiId}/attendance` lalu menghapus dokumen sesinya. */
async function hapusSesiDalam(sesiId: string): Promise<void> {
  try {
    const attSnap = await getDocs(
      collection(db, "sessions", sesiId, "attendance"),
    );
    if (!attSnap.empty) {
      const batch = writeBatch(db);
      attSnap.docs.forEach((d) => batch.delete(d.ref));
      await batch.commit();
    }
  } catch {
    // Jika Firestore Security Rules memblokir delete subkoleksi attendance,
    // tetap lanjutkan menghapus dokumen sesi dan kelas.
  }
  await deleteDoc(doc(db, "sessions", sesiId));
}

/** Menambahkan akun praktikan (`role === "PRAKTIKAN"`) ke array `pesertaUids` pada dokumen `classes/{kelasId}`. Khusus Aslab. */
export async function tambahPeserta(
  kelasId: string,
  uid: string,
): Promise<void> {
  await pastikanPenggunaAslab();
  if (!uid) {
    throw new Error("Identitas praktikan tidak valid.");
  }
  const userSnap = await getDoc(doc(db, "users", uid));
  const data = userSnap.data() as ProfilUser | undefined;
  if (!userSnap.exists() || data?.role !== "PRAKTIKAN") {
    throw new Error("Hanya akun praktikan yang dapat ditambahkan sebagai peserta kelas.");
  }
  await updateDoc(doc(db, "classes", kelasId), {
    pesertaUids: arrayUnion(uid),
  });
}

/** Menghapus UID praktikan dari array `pesertaUids` pada dokumen `classes/{kelasId}`. Khusus Aslab. */
export async function hapusPeserta(
  kelasId: string,
  uid: string,
): Promise<void> {
  await pastikanPenggunaAslab();
  await updateDoc(doc(db, "classes", kelasId), {
    pesertaUids: arrayRemove(uid),
  });
}

/** Menugaskan Asprak (`ASISTEN`) ke dalam kelas. Khusus Aslab. */
export async function tambahAsprakKelas(
  kelasId: string,
  uid: string,
): Promise<void> {
  await pastikanPenggunaAslab();
  if (!uid) {
    throw new Error("Identitas asprak tidak valid.");
  }
  const [userSnap, kelasSnap] = await Promise.all([
    getDoc(doc(db, "users", uid)),
    getDoc(doc(db, "classes", kelasId)),
  ]);
  const userData = userSnap.data() as ProfilUser | undefined;
  if (!userSnap.exists() || userData?.role !== "ASISTEN") {
    throw new Error("Hanya akun Asprak (Asisten) yang dapat ditugaskan ke kelas.");
  }
  const kelasData = kelasSnap.data() as Kelas | undefined;
  const gabungan = [...new Set([...daftarAsprakKelas(kelasData), uid])];
  await updateDoc(doc(db, "classes", kelasId), {
    asistenUids: gabungan,
    asistenUid: gabungan[0] ?? null,
  });
}

/** Melepas penugasan Asprak dari kelas. Khusus Aslab. */
export async function hapusAsprakKelas(
  kelasId: string,
  uid: string,
): Promise<void> {
  await pastikanPenggunaAslab();
  const kelasSnap = await getDoc(doc(db, "classes", kelasId));
  const kelasData = kelasSnap.data() as Kelas | undefined;
  const sisa = daftarAsprakKelas(kelasData).filter((id) => id !== uid);
  await updateDoc(doc(db, "classes", kelasId), {
    asistenUids: sisa,
    asistenUid: sisa[0] ?? null,
  });
}
