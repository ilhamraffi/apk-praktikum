/**
 * src/hooks/useTagihanPraktikan.ts
 *
 * Peran utama:
 * - Hook real-time gabungan untuk memantau koleksi Firestore `fines` (tagihan denda keterlambatan, SRS-22)
 *   dan `payments` (riwayat transaksi Midtrans, SRS-23) milik satu akun praktikan.
 * - Melakukan normalisasi defensif dokumen Firestore, pengurutan di sisi client, deteksi data cache offline,
 *   serta pembuatan indeks `Map` lookup cepat (`mapTagihan` & `mapPembayaranPerTagihan`).
 *
 * Alur terhubung:
 * - Dipakai oleh `src/app/praktikan/denda/index.tsx`, `src/app/praktikan/denda/[fineId].tsx`,
 *   dan `src/app/praktikan/pembayaran.tsx`.
 * - Query dibatasi `where("uid", "==", uid)` sesuai Firestore Security Rules agar praktikan hanya
 *   dapat membaca tagihan & riwayat miliknya sendiri.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { collection, onSnapshot, query, where } from "@react-native-firebase/firestore";
import { pesanError } from "../lib/errors";
import { db } from "../lib/firebase";
import type { StatusPembayaran, TagihanDenda, TransaksiPembayaran } from "../types";
import { urutkanPembayaran, urutkanTagihan } from "../utils/pembayaranPraktikan";

// Struktur data gabungan yang dikirim oleh listener `fines` + `payments` ke state React
interface DataTagihanPraktikan {
  tagihan: TagihanDenda[];
  pembayaran: TransaksiPembayaran[];
  loading: boolean;
  error: string | null;
  dariCache: boolean;
}

// Helper pembuat state awal/kosong dengan flag `loading` sesuai apakah `uid` tersedia
function dataKosong(loading = false): DataTagihanPraktikan {
  return {
    tagihan: [],
    pembayaran: [],
    loading,
    error: null,
    dariCache: false,
  };
}

/**
 * Normalisasi defensif status pembayaran dari Firestore:
 * Memastikan nilai selalu berada dalam union valid (`"pending" | "success" | "failed"`),
 * dengan fallback aman `"pending"` apabila field di database kosong atau tidak dikenali.
 */
function normalisasiStatus(nilai: unknown): StatusPembayaran {
  if (nilai === "success" || nilai === "failed" || nilai === "pending") {
    return nilai;
  }
  return "pending";
}

/**
 * Mengubah dokumen mentah Firestore `fines/{id}` menjadi objek `TagihanDenda` bertipe aman.
 * Guard tipe (`typeof`, `Number.isFinite`) mencegah crash UI apabila ada field yang hilang/korup.
 */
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

/**
 * Mengubah dokumen mentah Firestore `payments/{id}` menjadi objek `TransaksiPembayaran` bertipe aman.
 * Jika field `orderId` kosong, otomatis jatuh ke `id` dokumen Firestore agar key React selalu unik.
 */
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
 * Listener real-time gabungan koleksi Firestore `fines` dan `payments` milik `uid`.
 *
 * Catatan arsitektur:
 * - Query wajib dibatasi `where("uid", "==", uid)` agar lolos Firestore Security Rules dan mengisolasi data per praktikan.
 * - Sengaja tanpa `orderBy` Firestore agar tidak membutuhkan composite index tambahan; pengurutan dilakukan di client
 *   menggunakan `urutkanTagihan()` & `urutkanPembayaran()`.
 * - Mengaktifkan `{ includeMetadataChanges: true }` agar UI tahu jika data berasal dari cache lokal (`fromCache`).
 */
export function langgananTagihanPraktikan(
  uid: string | undefined,
  terima: (data: DataTagihanPraktikan) => void,
): () => void {
  const uidBersih = uid?.trim();
  // Kirim state awal: `loading = true` bila `uid` ada, atau `loading = false` bila belum login/bukan praktikan
  terima(dataKosong(Boolean(uidBersih)));
  // Guard: jika `uid` kosong, jangan pasang listener Firestore apa pun dan kembalikan cleanup no-op
  if (!uidBersih) return () => {};

  // Flag lokal untuk mencegah callback snapshot lama mengirim data setelah listener dihentikan
  let aktif = true;
  // Penanda apakah snapshot pertama dari masing-masing koleksi sudah diterima (agar `loading` akurat)
  let muatFines = false;
  let muatPayments = false;
  // Penanda apakah snapshot terakhir tiap koleksi berasal dari cache perangkat (offline)
  let cacheFines = false;
  let cachePayments = false;
  // Penampung sementara hasil normalisasi & pengurutan dari kedua listener
  let daftarTagihan: TagihanDenda[] = [];
  let daftarPembayaran: TransaksiPembayaran[] = [];
  // Daftar fungsi unsubscribe Firestore yang harus dipanggil saat berhenti/unmount
  const berhentiListener: (() => void)[] = [];

  // Mematikan flag `aktif` dan melepaskan seluruh listener Firestore yang terdaftar
  const berhenti = () => {
    aktif = false;
    berhentiListener.splice(0).forEach((unsub) => unsub());
  };

  // Menggabungkan hasil kedua koleksi lalu mengirimkannya ke state React melalui callback `terima`
  const kirim = () => {
    if (!aktif) return;
    terima({
      tagihan: daftarTagihan,
      pembayaran: daftarPembayaran,
      // Tetap `loading = true` sampai KEDUA koleksi (`fines` & `payments`) selesai memuat snapshot pertama
      loading: !muatFines || !muatPayments,
      error: null,
      // Tandai `dariCache = true` jika salah satu koleksi masih membaca dari cache lokal
      dariCache: cacheFines || cachePayments,
    });
  };

  // Handler error: hentikan semua listener aktif dan kirim pesan galat ramah pengguna
  const gagal = (error: unknown) => {
    if (!aktif) return;
    berhenti();
    terima({ ...dataKosong(false), error: pesanError(error) });
  };

  try {
    // Listener 1: memantau perubahan real-time dokumen tagihan denda pada koleksi Firestore `fines`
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
    // Jika error terjadi sinkron saat pendaftaran, langsung lepas listener agar tidak bocor
    if (aktif) berhentiListener.push(unsubFines);
    else unsubFines();

    if (!aktif) return berhenti;

    // Listener 2: memantau perubahan real-time riwayat transaksi Midtrans pada koleksi Firestore `payments`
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

/**
 * Hook React gabungan tagihan `fines` & riwayat `payments` milik praktikan.
 * Mengembalikan array terurut, indeks lookup cepat (`mapTagihan`, `mapPembayaranPerTagihan`),
 * status `loading`/`error`/`dariCache`, serta aksi `cobaLagi()` untuk menyambung ulang listener.
 */
export function useTagihanPraktikan(uid: string | undefined) {
  // State penghitung retry: dinaikkan saat tombol "Coba lagi" diklik untuk memicu ulang `useEffect`
  const [percobaan, setPercobaan] = useState(0);
  // Kunci unik gabungan `uid|percobaan` untuk memastikan data akun lama tidak pernah bocor/tampil sesaat
  const key = `${uid ?? ""}|${percobaan}`;
  // State penyimpanan hasil snapshot terbaru yang diikat pada `key` yang sesuai
  const [state, setState] = useState(() => ({
    key,
    data: dataKosong(Boolean(uid?.trim())),
  }));

  // Effect langganan real-time: mendaftarkan listener `fines` + `payments` dan otomatis melepasnya saat unmount/`key` berubah
  useEffect(
    () =>
      langgananTagihanPraktikan(uid, (data) => {
        setState({ key, data });
      }),
    [uid, key],
  );

  // Guard anti-stale: jika `uid` atau `percobaan` baru saja berubah sebelum callback berjalan, pakai data kosong sinkron
  const data = state.key === key ? state.data : dataKosong(Boolean(uid?.trim()));
  // Callback stabil untuk tombol "Coba lagi" di layar denda & pembayaran agar listener Firestore dimulai ulang
  const cobaLagi = useCallback(() => setPercobaan((n) => n + 1), []);

  // Memo indeks `Map<fineId, TagihanDenda>` untuk lookup O(1) di `/praktikan/denda/[fineId]` & `/praktikan/pembayaran`
  const mapTagihan = useMemo(() => {
    const map = new Map<string, TagihanDenda>();
    for (const item of data.tagihan) {
      if (item.id) map.set(item.id, item);
    }
    return map;
  }, [data.tagihan]);

  // Memo indeks `Map<fineId, TransaksiPembayaran[]>` mengelompokkan seluruh transaksi `payments` per tagihan
  // Dipakai untuk mencari tautan pending terakhir & merender riwayat transaksi di layar detail tagihan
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
