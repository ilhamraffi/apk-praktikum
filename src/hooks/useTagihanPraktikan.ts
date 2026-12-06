// src/hooks/useTagihanPraktikan.ts
// Peran: Hook real-time untuk memantau daftar tagihan denda keterlambatan dan riwayat transaksi pembayaran praktikan (SRS-22 & SRS-23).
// Alur: Dipakai layar denda & pembayaran praktikan (`src/app/(praktikan)/denda/*`); mendengarkan koleksi Firestore
// `fines` dan `payments` berdasarkan `uid` pengguna lalu mengurutkan serta mengelompokkannya per tagihan.
import { useCallback, useEffect, useMemo, useState } from "react";
import { collection, onSnapshot, query, where } from "@react-native-firebase/firestore";
import { pesanError } from "../lib/errors";
import { db } from "../lib/firebase";
import type { StatusPembayaran, TagihanDenda, TransaksiPembayaran } from "../types";
import { urutkanPembayaran, urutkanTagihan } from "../utils/pembayaranPraktikan";

interface DataTagihanPraktikan {
  tagihan: TagihanDenda[];
  pembayaran: TransaksiPembayaran[];
  loading: boolean;
  error: string | null;
  dariCache: boolean;
}

function dataKosong(loading = false): DataTagihanPraktikan {
  return {
    tagihan: [],
    pembayaran: [],
    loading,
    error: null,
    dariCache: false,
  };
}

/** Memastikan nilai status pembayaran selalu berupa union valid (`pending`/`success`/`failed`). */
function normalisasiStatus(nilai: unknown): StatusPembayaran {
  if (nilai === "success" || nilai === "failed" || nilai === "pending") {
    return nilai;
  }
  return "pending";
}

/** Mengubah dokumen mentah Firestore `fines/{id}` menjadi objek `TagihanDenda` yang aman dirender. */
function normalisasiTagihan(id: string, raw: Record<string, unknown>): TagihanDenda {
  return {
    id,
    uid: typeof raw.uid === "string" ? raw.uid : "",
    sessionId: typeof raw.sessionId === "string" ? raw.sessionId : "",
    classId: typeof raw.classId === "string" ? raw.classId : "",
    labId: typeof raw.labId === "string" ? raw.labId : "",
    attendancePath: typeof raw.attendancePath === "string" ? raw.attendancePath : "",
    namaPraktikan: typeof raw.namaPraktikan === "string" ? raw.namaPraktikan : "",
    nim: typeof raw.nim === "string" ? raw.nim : "",
    namaPraktikum:
      typeof raw.namaPraktikum === "string" && raw.namaPraktikum.trim()
        ? raw.namaPraktikum.trim()
        : "Praktikum",
    modul: typeof raw.modul === "string" ? raw.modul : "",
    nominal: typeof raw.nominal === "number" && Number.isFinite(raw.nominal) ? raw.nominal : 0,
    terlambatMenit:
      typeof raw.terlambatMenit === "number" && Number.isFinite(raw.terlambatMenit)
        ? raw.terlambatMenit
        : 0,
    status: normalisasiStatus(raw.status),
    orderIdTerakhir: typeof raw.orderIdTerakhir === "string" ? raw.orderIdTerakhir : null,
    dibuatPada: (raw.dibuatPada as TagihanDenda["dibuatPada"]) ?? null,
    diperbaruiPada: (raw.diperbaruiPada as TagihanDenda["diperbaruiPada"]) ?? null,
    dibayarPada: (raw.dibayarPada as TagihanDenda["dibayarPada"]) ?? null,
  };
}

/** Mengubah dokumen mentah Firestore `payments/{id}` menjadi objek `TransaksiPembayaran` yang aman dirender. */
function normalisasiPembayaran(
  id: string,
  raw: Record<string, unknown>,
): TransaksiPembayaran {
  return {
    orderId: typeof raw.orderId === "string" && raw.orderId.trim() ? raw.orderId.trim() : id,
    fineId: typeof raw.fineId === "string" ? raw.fineId : "",
    uid: typeof raw.uid === "string" ? raw.uid : "",
    sessionId: typeof raw.sessionId === "string" ? raw.sessionId : "",
    namaPraktikum:
      typeof raw.namaPraktikum === "string" && raw.namaPraktikum.trim()
        ? raw.namaPraktikum.trim()
        : "Praktikum",
    modul: typeof raw.modul === "string" ? raw.modul : "",
    nominal: typeof raw.nominal === "number" && Number.isFinite(raw.nominal) ? raw.nominal : 0,
    status: normalisasiStatus(raw.status),
    metodePembayaran: typeof raw.metodePembayaran === "string" ? raw.metodePembayaran : null,
    snapToken: typeof raw.snapToken === "string" ? raw.snapToken : null,
    redirectUrl: typeof raw.redirectUrl === "string" ? raw.redirectUrl : null,
    midtransTransactionId:
      typeof raw.midtransTransactionId === "string" ? raw.midtransTransactionId : null,
    midtransStatus: typeof raw.midtransStatus === "string" ? raw.midtransStatus : null,
    dibuatPada: (raw.dibuatPada as TransaksiPembayaran["dibuatPada"]) ?? null,
    diperbaruiPada: (raw.diperbaruiPada as TransaksiPembayaran["diperbaruiPada"]) ?? null,
    waktuTransaksi: (raw.waktuTransaksi as TransaksiPembayaran["waktuTransaksi"]) ?? null,
  };
}

/**
 * Listener real-time gabungan `fines` dan `payments` milik `uid`.
 * Query wajib dibatasi `where("uid", "==", uid)` agar sesuai Firestore Security Rules
 * dan tanpa `orderBy` agar tidak memerlukan composite index tambahan.
 */
export function langgananTagihanPraktikan(
  uid: string | undefined,
  terima: (data: DataTagihanPraktikan) => void,
): () => void {
  const uidBersih = uid?.trim();
  terima(dataKosong(Boolean(uidBersih)));
  if (!uidBersih) return () => {};

  let aktif = true;
  let muatFines = false;
  let muatPayments = false;
  let cacheFines = false;
  let cachePayments = false;
  let daftarTagihan: TagihanDenda[] = [];
  let daftarPembayaran: TransaksiPembayaran[] = [];
  const berhentiListener: (() => void)[] = [];

  const berhenti = () => {
    aktif = false;
    berhentiListener.splice(0).forEach((unsub) => unsub());
  };

  const kirim = () => {
    if (!aktif) return;
    terima({
      tagihan: daftarTagihan,
      pembayaran: daftarPembayaran,
      loading: !muatFines || !muatPayments,
      error: null,
      dariCache: cacheFines || cachePayments,
    });
  };

  const gagal = (error: unknown) => {
    if (!aktif) return;
    berhenti();
    terima({ ...dataKosong(false), error: pesanError(error) });
  };

  try {
    // Listener 1: pantau dokumen tagihan denda praktikan pada koleksi Firestore `fines`
    const unsubFines = onSnapshot(
      query(collection(db, "fines"), where("uid", "==", uidBersih)),
      { includeMetadataChanges: true },
      (snapshot) => {
        if (!aktif) return;
        daftarTagihan = urutkanTagihan(
          snapshot.docs.map((item) =>
            normalisasiTagihan(item.id, (item.data() ?? {}) as Record<string, unknown>),
          ),
        );
        muatFines = true;
        cacheFines = Boolean(snapshot.metadata?.fromCache);
        kirim();
      },
      gagal,
    );
    if (aktif) berhentiListener.push(unsubFines);
    else unsubFines();

    if (!aktif) return berhenti;

    // Listener 2: pantau riwayat transaksi Midtrans praktikan pada koleksi Firestore `payments`
    const unsubPayments = onSnapshot(
      query(collection(db, "payments"), where("uid", "==", uidBersih)),
      { includeMetadataChanges: true },
      (snapshot) => {
        if (!aktif) return;
        daftarPembayaran = urutkanPembayaran(
          snapshot.docs.map((item) =>
            normalisasiPembayaran(item.id, (item.data() ?? {}) as Record<string, unknown>),
          ),
        );
        muatPayments = true;
        cachePayments = Boolean(snapshot.metadata?.fromCache);
        kirim();
      },
      gagal,
    );
    if (aktif) berhentiListener.push(unsubPayments);
    else unsubPayments();
  } catch (error) {
    gagal(error);
  }

  return berhenti;
}

/** Hook React gabungan tagihan `fines` dan riwayat `payments` praktikan beserta indeks lookup cepat dan aksi `cobaLagi`. */
export function useTagihanPraktikan(uid: string | undefined) {
  const [percobaan, setPercobaan] = useState(0);
  const key = `${uid ?? ""}|${percobaan}`;
  const [state, setState] = useState(() => ({
    key,
    data: dataKosong(Boolean(uid?.trim())),
  }));

  // Mulai ulang langganan `fines` dan `payments` saat `uid` atau `percobaan` berubah
  useEffect(
    () =>
      langgananTagihanPraktikan(uid, (data) => {
        setState({ key, data });
      }),
    [uid, key],
  );

  const data = state.key === key ? state.data : dataKosong(Boolean(uid?.trim()));
  // Memicu langganan ulang listener Firestore saat terjadi kegagalan baca
  const cobaLagi = useCallback(() => setPercobaan((n) => n + 1), []);

  // Peta `fineId -> TagihanDenda` untuk lookup cepat di layar detail/daftar denda
  const mapTagihan = useMemo(() => {
    const map = new Map<string, TagihanDenda>();
    for (const item of data.tagihan) {
      if (item.id) map.set(item.id, item);
    }
    return map;
  }, [data.tagihan]);

  // Mengelompokkan daftar transaksi `payments` berdasarkan `fineId` untuk menampilkan riwayat pembayaran per tagihan
  const mapPembayaranPerTagihan = useMemo(() => {
    const map = new Map<string, TransaksiPembayaran[]>();
    for (const item of data.pembayaran) {
      if (!item.fineId) continue;
      const list = map.get(item.fineId) ?? [];
      list.push(item);
      map.set(item.fineId, list);
    }
    return map;
  }, [data.pembayaran]);

  return {
    ...data,
    mapTagihan,
    mapPembayaranPerTagihan,
    cobaLagi,
  };
}
