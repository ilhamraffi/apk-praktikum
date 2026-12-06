// src/hooks/usePeserta.ts
// Peran: Hook real-time untuk membaca daftar akun pengguna (praktikan & asprak) berdasarkan peran.
// Alur: Dipakai layar manajemen kelas & bulk insert Aslab (`src/app/(aslab)/*`) serta rekap kehadiran Asisten;
// mendengarkan koleksi Firestore `users` dengan filter `role`.
import { useEffect, useState } from "react";
import {
  collection,
  onSnapshot,
  orderBy,
  query,
  where,
} from "@react-native-firebase/firestore";
import { db } from "../lib/firebase";
import { pesanError } from "../lib/errors";
import type { ProfilUser, Role } from "../types";

/** Daftar semua praktikan (users dengan role PRAKTIKAN), real-time. */
export function useDaftarPraktikan() {
  const [pengguna, setPengguna] = useState<ProfilUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Dengarkan daftar pengguna `users` berperan PRAKTIKAN secara real-time terurut NIM
  useEffect(() => {
    const q = query(
      collection(db, "users"),
      where("role", "==", "PRAKTIKAN"),
      orderBy("nim", "asc"),
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        setPengguna(
          snap.docs.map((d) => ({ ...d.data(), uid: d.id }) as ProfilUser),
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

  return { pengguna, loading, error };
}

/** Daftar semua pengguna berdasarkan peran tertentu secara real-time (tanpa butuh composite index). */
export function useDaftarPenggunaPeran(peran: Role) {
  const [pengguna, setPengguna] = useState<ProfilUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Dengarkan daftar pengguna `users` berdasarkan `peran` lalu urutkan NIM & nama di sisi client
  useEffect(() => {
    const q = query(collection(db, "users"), where("role", "==", peran));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const hasil = snap.docs
          .map((d) => ({ ...d.data(), uid: d.id }) as ProfilUser)
          .sort(
            (a, b) =>
              (a.nim ?? "").localeCompare(b.nim ?? "") ||
              (a.nama ?? "").localeCompare(b.nama ?? ""),
          );
        setPengguna(hasil);
        setError(null);
        setLoading(false);
      },
      (err) => {
        setError(pesanError(err));
        setLoading(false);
      },
    );
    return unsub;
  }, [peran]);

  return { pengguna, loading, error };
}

/** Daftar semua asprak (users dengan role ASISTEN), real-time tanpa butuh composite index. */
export function useDaftarAsprak() {
  return useDaftarPenggunaPeran("ASISTEN");
}
