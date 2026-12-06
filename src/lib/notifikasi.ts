// src/lib/notifikasi.ts
// Peran: Manajemen push notification Firebase Cloud Messaging (FCM): izin perangkat, simpan/hapus token, listener pesan, dan pemicu notifikasi kegiatan.
// Alur: Dipakai oleh `AuthContext` (pendaftaran & cleanup token saat login/logout), root layout (listener notifikasi dibuka/diterima),
// dan `useSesi.ts` (pemicu kegiatan); menulis subkoleksi Firestore `users/{uid}/fcmTokens/{token}` serta memanggil endpoint `/api/notifikasi/kirim`.
import {
  AuthorizationStatus,
  deleteToken,
  getInitialNotification,
  getMessaging,
  getToken,
  onMessage,
  onNotificationOpenedApp,
  onTokenRefresh,
  requestPermission,
} from "@react-native-firebase/messaging";
import { PermissionsAndroid, Platform } from "react-native";
import {
  deleteDoc,
  doc,
  serverTimestamp,
  setDoc,
} from "@react-native-firebase/firestore";
import { ambilUrlBackend, panggilBackend } from "./backend";
import { auth, db } from "./firebase";

const messaging = getMessaging();

export type StatusIzinNotifikasi =
  | "diizinkan"
  | "ditolak"
  | "gagal";

export interface HasilDaftarNotifikasi {
  token: string | null;
  status: StatusIzinNotifikasi;
  pesanError?: string;
}

/** Meminta izin notifikasi runtime Android 13+ (`POST_NOTIFICATIONS`) dan izin Firebase Messaging perangkat. */
async function mintaIzinNotifikasiPerangkat(): Promise<boolean> {
  if (Platform.OS === "android" && typeof Platform.Version === "number" && Platform.Version >= 33) {
    try {
      const hasilAndroid = await PermissionsAndroid.request(
        PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS,
      );
      if (hasilAndroid !== PermissionsAndroid.RESULTS.GRANTED) {
        return false;
      }
    } catch {
      // Lanjutkan ke requestPermission bawaan Firebase Messaging bila PermissionsAndroid gagal
    }
  }
  const izin = await requestPermission(messaging);
  return (
    izin === AuthorizationStatus.AUTHORIZED ||
    izin === AuthorizationStatus.PROVISIONAL
  );
}

/** Menyimpan atau memperbarui token FCM perangkat ke dokumen Firestore `users/{uid}/fcmTokens/{token}`. */
export async function simpanTokenNotifikasi(uid: string, token: string): Promise<void> {
  if (!uid || auth.currentUser?.uid !== uid) {
    throw new Error("Sesi akun tidak valid untuk menyimpan token notifikasi.");
  }
  if (!token || token.includes("/")) {
    throw new Error("Token notifikasi tidak valid.");
  }
  await setDoc(doc(db, "users", uid, "fcmTokens", token), {
    platform: Platform.OS === "ios" ? "ios" : "android",
    diperbaruiPada: serverTimestamp(),
  });
}

/** Meminta izin notifikasi, mengambil token FCM perangkat, lalu menyimpannya ke Firestore; mengembalikan null bila izin ditolak. */
export async function daftarkanNotifikasi(uid: string): Promise<string | null> {
  if (!uid || auth.currentUser?.uid !== uid) {
    throw new Error("Sesi akun tidak valid untuk mendaftarkan notifikasi.");
  }
  const diizinkan = await mintaIzinNotifikasiPerangkat();
  if (!diizinkan) {
    return null;
  }
  const token = await getToken(messaging);
  if (!token || token.includes("/")) {
    throw new Error("Token notifikasi tidak valid.");
  }
  await simpanTokenNotifikasi(uid, token);
  return token;
}

/** Memantau rotasi token FCM dari sistem lalu otomatis menyimpan token terbaru ke Firestore `users/{uid}/fcmTokens`. */
export function pantauRefreshTokenNotifikasi(
  uid: string,
  onTokenBaru?: (token: string) => void,
): () => void {
  if (!uid) return () => {};
  return onTokenRefresh(messaging, (tokenBaru) => {
    if (!tokenBaru || tokenBaru.includes("/") || auth.currentUser?.uid !== uid) return;
    void simpanTokenNotifikasi(uid, tokenBaru)
      .then(() => onTokenBaru?.(tokenBaru))
      .catch(() => {});
  });
}

/** Membaca payload notifikasi awal apabila aplikasi diluncurkan dari kondisi tertutup (quit state) lewat ketukan notifikasi. */
export async function ambilNotifikasiAwal() {
  return getInitialNotification(messaging);
}

/** Menghapus dokumen token dari Firestore `users/{uid}/fcmTokens/{token}` dan mencabut token FCM lokal (dipakai saat logout). */
export async function hapusNotifikasi(uid: string, token: string): Promise<void> {
  if (!uid || auth.currentUser?.uid !== uid || !token || token.includes("/")) {
    throw new Error("Identitas token notifikasi tidak valid.");
  }
  await deleteDoc(doc(db, "users", uid, "fcmTokens", token));
  await deleteToken(messaging);
}

/** Memasang listener notifikasi saat aplikasi di foreground (`onMessage`) dan saat dibuka dari background (`onNotificationOpenedApp`). */
export function dengarkanNotifikasi(
  saatTerima: Parameters<typeof onMessage>[1],
  saatDibuka: Parameters<typeof onNotificationOpenedApp>[1],
): () => void {
  const berhentiTerima = onMessage(messaging, saatTerima);
  const berhentiBuka = onNotificationOpenedApp(messaging, saatDibuka);
  return () => {
    berhentiTerima();
    berhentiBuka();
  };
}

export type PayloadNotifikasiKegiatan =
  | { jenis: "sesi_dibuka"; sessionId: string }
  | { jenis: "jadwal_berubah"; sessionId: string }
  | { jenis: "izin_diputuskan"; izinId: string };

/**
 * Memicu pengiriman push notification kegiatan lewat backend Vercel (`/api/notifikasi/kirim`).
 * Bersifat best-effort (tidak menggagalkan operasi Firestore bila backend belum dikonfigurasi/offline).
 */
export async function kirimNotifikasiKegiatan(
  payload: PayloadNotifikasiKegiatan,
): Promise<void> {
  if (!ambilUrlBackend()) return;
  try {
    await panggilBackend("/api/notifikasi/kirim", payload);
  } catch {
    // Abaikan kegagalan jaringan notifikasi agar alur utama asisten tetap sukses
  }
}
