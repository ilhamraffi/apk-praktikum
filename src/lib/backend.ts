/*
 * ============================================================================
 * src/lib/backend.ts — Klien HTTP Terautentikasi (Firebase Bearer Token) ke Backend Serverless Vercel
 * ============================================================================
 * Peran utama:
 *   Menjadi gerbang komunikasi tunggal dan aman dari aplikasi mobile React Native menuju
 *   endpoint serverless Vercel (`backend/api/*`) menggunakan autentikasi Firebase ID Token (JWT)
 *   pada header `Authorization: Bearer <idToken>`, sehingga tidak ada secret key (Midtrans/Firebase Admin)
 *   yang disimpan di sisi aplikasi klien.
 *
 * Alur terhubung:
 *   - Dipanggil oleh:
 *       * `src/lib/presensi.ts`   -> `POST /api/presensi/catat`
 *       * `src/lib/pembayaran.ts` -> `POST /api/pembayaran/buat`
 *       * `src/lib/notifikasi.ts` -> `POST /api/notifikasi/kirim`
 *   - Membaca identitas & ID Token dari `auth.currentUser` (`src/lib/firebase.ts`).
 *   - Membaca base URL server dari variabel lingkungan `EXPO_PUBLIC_BACKEND_URL`.
 */
import { auth } from "./firebase";

/** Batas waktu tunggu maksimum (20 detik) sebelum request HTTP dibatalkan via `AbortController`. */
const TIMEOUT_MS = 20_000;

/**
 * Membaca dan menormalkan URL dasar backend dari `EXPO_PUBLIC_BACKEND_URL`.
 * Menghapus tanda slash `/` di akhir URL agar penggabungan `${baseUrl}${jalur}` tidak menghasilkan double-slash.
 * Mengembalikan `null` bila variabel lingkungan belum dikonfigurasi.
 */
export function ambilUrlBackend(): string | null {
  const raw = process.env.EXPO_PUBLIC_BACKEND_URL?.trim();
  if (!raw) return null;
  return raw.replace(/\/+$/, "");
}

/**
 * Mengirim permintaan HTTP `POST` berformat JSON ke endpoint backend Vercel `${baseUrl}${jalur}`
 * dengan alur autentikasi Firebase Bearer Token:
 *   1. Pastikan `EXPO_PUBLIC_BACKEND_URL` tersedia.
 *   2. Pastikan ada pengguna yang sedang login di Firebase Auth (`auth.currentUser`).
 *   3. Ambil Firebase ID Token JWT terbaru lewat `user.getIdToken()` (SDK otomatis me-refresh bila kadaluarsa).
 *   4. Pasang `AbortController` + timeout 20 detik agar UI tidak macet saat jaringan bermasalah.
 *   5. Kirim request `POST` dengan header `Authorization: Bearer ${idToken}` agar backend Vercel dapat
 *      memverifikasi `uid` & peran pengguna secara kriptografis lewat Firebase Admin SDK (`verifyIdToken`).
 *   6. Parse respons teks menjadi JSON secara aman, lalu lempar `Error` berpesan ramah (beserta `err.code` bila ada)
 *      apabila HTTP status non-2xx atau timeout (`AbortError`).
 */
export async function panggilBackend<T>(
  jalur: string,
  payload: Record<string, unknown>,
): Promise<T> {
  // 1. Validasi konfigurasi URL backend sebelum memulai jaringan.
  const baseUrl = ambilUrlBackend();
  if (!baseUrl) {
    throw new Error(
      "Layanan server belum dikonfigurasi (EXPO_PUBLIC_BACKEND_URL kosong). Hubungi PM.",
    );
  }

  // 2. Pastikan pengguna sedang login karena seluruh endpoint backend wajib terautentikasi.
  const user = auth.currentUser;
  if (!user) {
    throw new Error("Silakan masuk terlebih dahulu.");
  }

  // 3. Ambil Firebase ID Token (JWT) pengguna aktif untuk verifikasi identitas & peran di backend Vercel.
  const idToken = await user.getIdToken();
  // 4. Siapkan AbortController agar request otomatis dibatalkan jika server tidak merespons dalam 20 detik.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

  try {
    // 5. Kirim HTTP POST JSON ke `${baseUrl}${jalur}` dengan header Authorization Bearer Firebase ID Token.
    const response = await fetch(`${baseUrl}${jalur}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    // 6. Baca respons sebagai teks mentah dulu lalu parse ke JSON secara defensif
    //    (mencegah crash bila proxy/Vercel mengembalikan halaman error HTML atau body kosong).
    const teks = await response.text();
    let json: Record<string, unknown> = {};
    if (teks) {
      try {
        json = JSON.parse(teks) as Record<string, unknown>;
      } catch {
        json = {};
      }
    }

    // 7. Jika status HTTP bukan 2xx, ekstrak pesan galat terstruktur dari backend (`json.error` / `json.message`)
    //    dan salin `json.code` agar pemanggil dapat membedakan kode error spesifik.
    if (!response.ok) {
      const pesan =
        typeof json.error === "string" && json.error.trim()
          ? json.error.trim()
          : typeof json.message === "string" && json.message.trim()
            ? json.message.trim()
            : `Permintaan server gagal (HTTP ${response.status}).`;
      const err = new Error(pesan) as Error & { code?: string };
      if (typeof json.code === "string") err.code = json.code;
      throw err;
    }

    // 8. Kembalikan payload JSON sukses sesuai tipe generik `T`.
    return json as T;
  } catch (error) {
    // Ubah error pembatalan timeout (`AbortError`) menjadi pesan yang mudah dipahami pengguna.
    if (error instanceof Error && error.name === "AbortError") {
      throw new Error("Koneksi ke server melewati batas waktu. Coba lagi.");
    }
    throw error;
  } finally {
    // Selalu bersihkan timer timeout agar tidak terjadi kebocoran timer di memori.
    clearTimeout(timer);
  }
}
