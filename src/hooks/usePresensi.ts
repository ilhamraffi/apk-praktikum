// src/hooks/usePresensi.ts
// Peran: Hook real-time untuk membaca seluruh catatan kehadiran praktikan pada satu sesi praktikum.
// Alur: Dipakai layar detail sesi & rekap kehadiran asisten (`src/app/(asisten)/sesi/[id].tsx`, rekap);
// mendengarkan subkoleksi Firestore `sessions/{sesiId}/attendance` via `onSnapshot`.
import { useEffect, useState } from "react";
import { collection, onSnapshot } from "@react-native-firebase/firestore";
import { db } from "../lib/firebase";
import { pesanError } from "../lib/errors";
import type { CatatanPresensi } from "../types";

interface PresensiState {
  id: string | undefined;
  catatan: CatatanPresensi[];
  loaded: boolean;
  error: string | null;
}

/** Presensi sebuah sesi, real-time (onSnapshot). */
export function usePresensiSesi(sesiId?: string) {
  const [state, setState] = useState<PresensiState>({
    id: sesiId,
    catatan: [],
    loaded: false,
    error: null,
  });

  // Reset saat id berganti (menyesuaikan state selama render).
  if (state.id !== sesiId) {
    setState({ id: sesiId, catatan: [], loaded: false, error: null });
  }

  // Pasang listener real-time pada subkoleksi Firestore `sessions/{sesiId}/attendance`
  useEffect(() => {
    if (!sesiId) return;
    return onSnapshot(
      collection(db, "sessions", sesiId, "attendance"),
      (snap) =>
        setState((prev) => ({
          ...prev,
          catatan: snap.docs.map(
            (d) => ({ ...d.data(), uid: d.id }) as CatatanPresensi,
          ),
          loaded: true,
          error: null,
        })),
      (err) =>
        setState((prev) => ({ ...prev, loaded: true, error: pesanError(err) })),
    );
  }, [sesiId]);

  return {
    catatan: state.catatan,
    loading: Boolean(sesiId) && !state.loaded,
    error: state.error,
  };
}
