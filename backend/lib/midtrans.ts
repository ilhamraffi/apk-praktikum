// backend/lib/midtrans.ts
// Peran: Modul klien HTTP & utilitas keamanan integrasi Midtrans Snap (Sandbox/Production), pembatalan transaksi Core API v2,
// verifikasi signature SHA-512 webhook, pemetaan status pembayaran, penentuan URL finish publik, dan renderer HTML halaman finish.
// Alur terhubung:
// - Diimpor oleh: `backend/api/pembayaran/buat.ts` (inisiasi Snap & cancel order lama), `backend/api/pembayaran/selesai.ts` (render HTML finish),
//   dan `backend/api/midtrans/webhook.ts` (verifikasi signature, pemetaan status, dan cancel order ganda).
// - Keamanan rahasia: `MIDTRANS_SERVER_KEY` dan `MIDTRANS_SIGNATURE_SECRET_KEY` HANYA dibaca dari environment variable server Vercel (tidak pernah bocor ke APK klien).
import crypto from "node:crypto";

// Status pembayaran terstandar milik aplikasi HadirLab yang disimpan di koleksi Firestore `payments` dan `fines`.
export type StatusPembayaran = "pending" | "success" | "failed";

// Bentuk payload mentah HTTP Notification Webhook yang dikirim server Midtrans ke `POST /api/midtrans/webhook`.
export interface PayloadWebhookMidtrans {
  order_id?: unknown;
  status_code?: unknown;
  gross_amount?: unknown;
  signature_key?: unknown;
  transaction_status?: unknown;
  fraud_status?: unknown;
  payment_type?: unknown;
  transaction_id?: unknown;
  transaction_time?: unknown;
}

// Input terstruktur untuk memanggil `buatTransaksiSnapMidtrans` dari `backend/api/pembayaran/buat.ts`.
export interface PermintaanSnapMidtrans {
  orderId: string;
  grossAmount: number;
  namaItem: string;
  customer: {
    nama: string;
    email?: string;
  };
  finishUrl?: string;
}

// Output dari Midtrans Snap API yang dikembalikan ke klien untuk membuka halaman checkout WebBrowser.
export interface HasilSnapMidtrans {
  token: string;
  redirectUrl: string;
}

// Subset header HTTP request Vercel yang dipakai mendeteksi host publik secara dinamis untuk `callbacks.finish`.
export interface HeaderPermintaanHttp {
  host?: string | string[];
  "x-forwarded-host"?: string | string[];
  "x-forwarded-proto"?: string | string[];
}

// Opsi tampilan halaman HTML konfirmasi pada `GET /api/pembayaran/selesai`.
export interface OpsiHalamanSelesaiPembayaran {
  orderId?: unknown;
  transactionStatus?: unknown;
  fraudStatus?: unknown;
  appScheme?: string;
}

/**
 * Membaca `MIDTRANS_SERVER_KEY` dari environment variable server untuk autentikasi HTTP Basic Auth
 * ke Midtrans Snap API (`/snap/v1/transactions`) dan Midtrans Core API (`/v2/{order_id}/cancel`).
 */
export function ambilServerKeyMidtrans(): string {
  const key = process.env.MIDTRANS_SERVER_KEY?.trim();
  // Validasi konfigurasi: jika env belum diisi di Vercel, lempar Error eksplisit agar mudah didiagnosis.
  if (!key) {
    throw new Error("MIDTRANS_SERVER_KEY belum dikonfigurasi di server.");
  }
  return key;
}

/**
 * Mengambil daftar kunci rahasia untuk memverifikasi `signature_key` pada `backend/api/midtrans/webhook.ts`.
 * Mendukung skema Multiple Server Keys Midtrans terbaru (`MIDTRANS_SIGNATURE_SECRET_KEY`),
 * masa transisi rotasi kunci tanpa downtime (`MIDTRANS_SIGNATURE_SECRET_KEY_LAMA`), serta fallback akun lama (`MIDTRANS_SERVER_KEY`).
 */
export function ambilDaftarKunciSignatureMidtrans(): string[] {
  // Kumpulkan semua kandidat env kunci dalam urutan prioritas.
  const kandidat = [
    process.env.MIDTRANS_SIGNATURE_SECRET_KEY?.trim(),
    process.env.MIDTRANS_SIGNATURE_SECRET_KEY_LAMA?.trim(),
    process.env.MIDTRANS_SERVER_KEY?.trim(),
  ];
  // Deduplikasi agar setiap kunci unik hanya diuji satu kali saat verifikasi SHA-512.
  const unik: string[] = [];
  for (const nilai of kandidat) {
    if (nilai && !unik.includes(nilai)) {
      unik.push(nilai);
    }
  }
  // Validasi konfigurasi: minimal harus ada 1 kunci valid agar webhook bisa diverifikasi.
  if (unik.length === 0) {
    throw new Error(
      "MIDTRANS_SIGNATURE_SECRET_KEY atau MIDTRANS_SERVER_KEY belum dikonfigurasi di server.",
    );
  }
  return unik;
}

/** Mengembalikan URL endpoint Midtrans Snap API (`Production` jika `MIDTRANS_IS_PRODUCTION === "true"`, selain itu `Sandbox`). */
export function ambilUrlSnapMidtrans(): string {
  const isProd = process.env.MIDTRANS_IS_PRODUCTION === "true";
  return isProd
    ? "https://app.midtrans.com/snap/v1/transactions"
    : "https://app.sandbox.midtrans.com/snap/v1/transactions";
}

/** Mengembalikan base URL Midtrans Core API v2 (`Production` vs `Sandbox`) untuk endpoint pembatalan `/v2/{order_id}/cancel`. */
export function ambilUrlApiMidtrans(): string {
  const isProd = process.env.MIDTRANS_IS_PRODUCTION === "true";
  return isProd
    ? "https://api.midtrans.com"
    : "https://api.sandbox.midtrans.com";
}

// Helper internal: mengambil nilai pertama dari header HTTP (menangani header proxy multi-nilai yang dipisahkan koma atau array).
function ambilHeaderPertama(nilai: string | string[] | undefined): string {
  if (typeof nilai === "string") return nilai.split(",")[0]?.trim() ?? "";
  if (Array.isArray(nilai) && typeof nilai[0] === "string") {
    return nilai[0].split(",")[0]?.trim() ?? "";
  }
  return "";
}

// Helper internal: memvalidasi agar URL `callbacks.finish` benar-benar HTTPS publik, panjang <= 255 karakter (batas Midtrans),
// dan bukan `localhost`/`127.0.0.1` agar tidak ditolak oleh Midtrans Snap API.
function validasiUrlHttpsAman(url: string | undefined): string | undefined {
  if (!url) return undefined;
  const bersih = url.trim();
  if (!bersih || bersih.length > 255) return undefined;
  try {
    const parsed = new URL(bersih);
    // Wajib HTTPS agar aman dan memenuhi syarat redirect callback Midtrans.
    if (parsed.protocol !== "https:") return undefined;
    // Tolak host lokal karena tidak dapat diakses dari halaman redirect publik Midtrans.
    if (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1") {
      return undefined;
    }
    return parsed.toString();
  } catch {
    return undefined;
  }
}

/**
 * Menentukan URL publik `callbacks.finish` untuk Midtrans Snap agar tombol
 * "Return to merchant's page" diarahkan ke `GET /api/pembayaran/selesai` (`backend/api/pembayaran/selesai.ts`), bukan halaman default example.com.
 * Menerapkan 4 tingkat fallback (env eksplisit -> env backend -> header host request -> domain produksi Vercel).
 */
export function ambilUrlFinishPembayaran(
  headers?: HeaderPermintaanHttp,
): string | undefined {
  // Prioritas 1: URL finish eksplisit dari env `MIDTRANS_FINISH_URL`.
  const dariEnvFinish = validasiUrlHttpsAman(process.env.MIDTRANS_FINISH_URL);
  if (dariEnvFinish) return dariEnvFinish;

  // Prioritas 2: Ambil origin dari `BACKEND_PUBLIC_URL` lalu gabungkan dengan path `/api/pembayaran/selesai`.
  const dariEnvBackend = validasiUrlHttpsAman(process.env.BACKEND_PUBLIC_URL);
  if (dariEnvBackend) {
    const origin = new URL(dariEnvBackend).origin;
    return validasiUrlHttpsAman(`${origin}/api/pembayaran/selesai`);
  }

  // Prioritas 3: Deteksi otomatis dari header `x-forwarded-host` atau `host` (hanya terima karakter hostname/port aman).
  const hostHeader =
    ambilHeaderPertama(headers?.["x-forwarded-host"]) ||
    ambilHeaderPertama(headers?.host);
  if (hostHeader && /^[a-zA-Z0-9.-]+(?::\d+)?$/.test(hostHeader)) {
    const kandidat = validasiUrlHttpsAman(`https://${hostHeader}/api/pembayaran/selesai`);
    if (kandidat) return kandidat;
  }

  // Prioritas 4: Fallback ke env bawaan Vercel `VERCEL_PROJECT_PRODUCTION_URL`.
  const prodHost = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  if (prodHost && /^[a-zA-Z0-9.-]+(?::\d+)?$/.test(prodHost)) {
    return validasiUrlHttpsAman(`https://${prodHost}/api/pembayaran/selesai`);
  }

  return undefined;
}

/**
 * Verifikasi signature resmi Midtrans untuk `backend/api/midtrans/webhook.ts`:
 * Rumus resmi: `SHA512(order_id + status_code + gross_amount + SecretKey)`.
 * Mendukung 1 kunci maupun daftar kunci (Signature Secret Key baru, kunci lama rotasi, + fallback Server Key).
 */
export function verifikasiSignatureMidtrans(
  payload: PayloadWebhookMidtrans,
  kunciAtauDaftar: string | readonly string[],
): boolean {
  // Langkah 1: Pastikan keempat field wajib pembentuk signature hadir dan bertipe string; jika kurang satu saja, langsung tolak (`false`).
  if (
    typeof payload.order_id !== "string" ||
    typeof payload.status_code !== "string" ||
    typeof payload.gross_amount !== "string" ||
    typeof payload.signature_key !== "string"
  ) {
    return false;
  }

  // Langkah 2: Normalkan input kunci menjadi array string non-kosong; jika tidak ada kunci yang bisa diuji, kembalikan `false`.
  const daftarKunci = (
    typeof kunciAtauDaftar === "string" ? [kunciAtauDaftar] : kunciAtauDaftar
  )
    .map((item) => item.trim())
    .filter(Boolean);
  if (daftarKunci.length === 0) return false;

  // Langkah 3: Ubah `signature_key` masuk ke huruf kecil dan konversi menjadi Buffer UTF-8 (`bufB`) untuk perbandingan konstan.
  const signatureMasuk = payload.signature_key.trim().toLowerCase();
  const bufB = Buffer.from(signatureMasuk, "utf8");

  // Langkah 4: Uji setiap kunci; hitung hash SHA-512 hex (`bufA`) dan bandingkan dengan `crypto.timingSafeEqual` untuk mencegah timing attack.
  return daftarKunci.some((kunci) => {
    const diharapkan = crypto
      .createHash("sha512")
      .update(
        `${payload.order_id}${payload.status_code}${payload.gross_amount}${kunci}`,
      )
      .digest("hex");
    const bufA = Buffer.from(diharapkan, "utf8");
    // `timingSafeEqual` mewajibkan panjang kedua Buffer sama persis; jika berbeda panjang, langsung `false`.
    if (bufA.length !== bufB.length) return false;
    return crypto.timingSafeEqual(bufA, bufB);
  });
}

/**
 * Memetakan `transaction_status` (dan `fraud_status`) dari Midtrans ke 3 status seragam aplikasi:
 * `"pending"` | `"success"` | `"failed"`. Dipakai oleh `webhook.ts` dan `renderHalamanSelesaiPembayaran`.
 */
export function petakanStatusMidtrans(
  transactionStatus: unknown,
  fraudStatus?: unknown,
): StatusPembayaran {
  // Jika status bukan string (hilang/korup), fallback aman ke `"pending"`.
  if (typeof transactionStatus !== "string") return "pending";
  switch (transactionStatus.toLowerCase()) {
    // `settlement`: dana sudah benar-benar masuk/lunas.
    case "settlement":
      return "success";
    // `capture` (kartu kredit): lunas jika lolos FDS, tetapi tetap `"pending"` bila `fraud_status === "challenge"`.
    case "capture":
      return typeof fraudStatus === "string" && fraudStatus.toLowerCase() === "challenge"
        ? "pending"
        : "success";
    // `pending`: pembayaran masih menunggu penyelesaian oleh praktikan.
    case "pending":
      return "pending";
    // Seluruh status gagal/batal/kedaluwarsa dipetakan ke `"failed"` agar praktikan bisa membayar ulang.
    case "deny":
    case "cancel":
    case "expire":
    case "failure":
      return "failed";
    default:
      return "pending";
  }
}

/**
 * Membuat `order_id` unik yang aman untuk Midtrans (`HL-<fineIdBersih>-<timestampMs>`).
 * Hanya menyisakan karakter alfanumerik, strip, dan garis bawah serta dipotong maksimal 50 karakter sesuai spesifikasi Midtrans.
 */
export function buatOrderIdMidtrans(fineId: string, nowMs = Date.now()): string {
  const bersih = fineId.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 24) || "FINE";
  return `HL-${bersih}-${nowMs}`.slice(0, 50);
}

/**
 * Mengirim permintaan HTTP `POST /snap/v1/transactions` ke Midtrans Snap API untuk membuat sesi checkout baru
 * dan mengembalikan `{ token, redirectUrl }` yang akan dibuka praktikan di Expo WebBrowser (dipanggil oleh `backend/api/pembayaran/buat.ts`).
 */
export async function buatTransaksiSnapMidtrans(
  input: PermintaanSnapMidtrans,
): Promise<HasilSnapMidtrans> {
  // Langkah 1: Ambil `MIDTRANS_SERVER_KEY` dan bentuk header Basic Auth (`base64("<serverKey>:")` tanpa password sesuai dokumentasi Midtrans).
  const serverKey = ambilServerKeyMidtrans();
  const authHeader = `Basic ${Buffer.from(`${serverKey}:`).toString("base64")}`;

  // Langkah 2: Validasi `finishUrl` agar pasti HTTPS publik dan susun payload JSON transaksi Snap.
  const finishUrl = validasiUrlHttpsAman(input.finishUrl);

  const body = {
    transaction_details: {
      order_id: input.orderId,
      gross_amount: Math.round(input.grossAmount),
    },
    item_details: [
      {
        id: input.orderId,
        price: Math.round(input.grossAmount),
        quantity: 1,
        name: input.namaItem.slice(0, 50),
      },
    ],
    customer_details: {
      first_name: input.customer.nama.slice(0, 50),
      ...(input.customer.email ? { email: input.customer.email } : {}),
    },
    ...(finishUrl ? { callbacks: { finish: finishUrl } } : {}),
  };

  // Langkah 3: Kirim request `POST` ke Midtrans Snap API (Sandbox atau Production dari `ambilUrlSnapMidtrans()`).
  const response = await fetch(ambilUrlSnapMidtrans(), {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      Authorization: authHeader,
    },
    body: JSON.stringify(body),
  });

  // Langkah 4: Parse respons JSON secara defensif dan pastikan status HTTP OK serta `token` & `redirect_url` berupa string.
  const data = (await response.json().catch(() => ({}))) as {
    token?: unknown;
    redirect_url?: unknown;
    error_messages?: unknown;
  };

  // Jika Midtrans menolak transaksi (mis. server key salah / order_id duplikat), gabungkan `error_messages` dan lempar Error.
  if (!response.ok || typeof data.token !== "string" || typeof data.redirect_url !== "string") {
    const detail = Array.isArray(data.error_messages)
      ? data.error_messages.join("; ")
      : `HTTP ${response.status}`;
    throw new Error(`Midtrans gagal membuat transaksi: ${detail}`);
  }

  // Langkah 5: Kembalikan pasangan `{ token, redirectUrl }` ke handler `backend/api/pembayaran/buat.ts`.
  return { token: data.token, redirectUrl: data.redirect_url };
}

/**
 * Membatalkan transaksi pending lama di sisi server Midtrans secara best-effort (`POST /v2/{order_id}/cancel`).
 * Dipakai oleh `backend/api/pembayaran/buat.ts` (saat buat order baru) dan `backend/api/midtrans/webhook.ts` (saat tagihan sudah lunas).
 * Tidak pernah melempar error agar tidak mengganggu alur utama; memakai timeout 3 detik agar latency tetap rendah.
 */
export async function batalkanTransaksiMidtrans(orderId: string): Promise<boolean> {
  // Validasi keamanan `orderId`: tolak string kosong atau mengandung `/` agar URL endpoint tidak termanipulasi.
  const id = orderId.trim();
  if (!id || id.includes("/")) return false;
  try {
    const serverKey = ambilServerKeyMidtrans();
    const authHeader = `Basic ${Buffer.from(`${serverKey}:`).toString("base64")}`;
    // Kirim `POST` ke Midtrans Core API v2 untuk membatalkan `order_id` yang masih berstatus `pending`.
    const url = `${ambilUrlApiMidtrans()}/v2/${encodeURIComponent(id)}/cancel`;
    const response = await fetch(url, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        Authorization: authHeader,
      },
      // Batasi waktu tunggu maksimal 3 detik jika runtime Node mendukung `AbortSignal.timeout`.
      ...(typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function"
        ? { signal: AbortSignal.timeout(3000) }
        : {}),
    });
    return response.ok;
  } catch {
    return false;
  }
}

// Helper keamanan: melakukan HTML-escaping terhadap seluruh teks dinamis untuk mencegah serangan Cross-Site Scripting (XSS).
function escapeHtml(teks: string): string {
  return teks
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// Helper keamanan: memvalidasi `order_id` dari query string agar hanya berisi alfanumerik/strip/garis bawah (maks 64 karakter).
function sanitasiOrderId(nilai: unknown): string | null {
  if (typeof nilai !== "string") return null;
  const bersih = nilai.trim();
  return /^[A-Za-z0-9_-]{1,64}$/.test(bersih) ? bersih : null;
}

// Helper keamanan: memvalidasi custom URL scheme aplikasi sesuai RFC (huruf awal, maks 32 karakter); fallback default `"myapp"`.
function sanitasiSchemeAplikasi(nilai: string | undefined): string {
  const bersih = nilai?.trim().toLowerCase() ?? "";
  return /^[a-z][a-z0-9+.-]{0,31}$/.test(bersih) ? bersih : "myapp";
}

/**
 * Merender halaman konfirmasi HTML mandiri (tanpa JS/CSS eksternal) untuk `callbacks.finish` Midtrans Snap
 * yang disajikan oleh `backend/api/pembayaran/selesai.ts`.
 * Tidak mengubah database (status final hanya diperbarui lewat webhook bertanda tangan di `backend/api/midtrans/webhook.ts`).
 */
export function renderHalamanSelesaiPembayaran(
  opsi: OpsiHalamanSelesaiPembayaran = {},
): string {
  // Langkah 1: Sanitasi parameter query (`orderId`, `scheme`) dan petakan `transactionStatus` + `fraudStatus` lewat `petakanStatusMidtrans`.
  const orderId = sanitasiOrderId(opsi.orderId);
  const scheme = sanitasiSchemeAplikasi(opsi.appScheme);
  const punyaStatus =
    typeof opsi.transactionStatus === "string" && opsi.transactionStatus.trim().length > 0;
  const status = punyaStatus
    ? petakanStatusMidtrans(opsi.transactionStatus, opsi.fraudStatus)
    : null;

  // Langkah 2: Siapkan teks default (jika query status tidak dikirim Midtrans), lalu sesuaikan judul, deskripsi, dan tema warna lencana/ikon per status.
  let judul = "Kembali ke Aplikasi HadirLab";
  let deskripsi =
    "Proses pada halaman pembayaran telah selesai. Kembali ke aplikasi HadirLab untuk memeriksa status terbaru tagihan dan riwayat pembayaranmu.";
  let labelStatus = "Selesai";
  let warnaLencana = "#102C57";
  let latarLencana = "#E8EEF7";
  let ikon = "✓";

  if (status === "success") {
    judul = "Pembayaran Diterima";
    deskripsi =
      "Pembayaran dendamu sudah diproses oleh Midtrans. Status tagihan dan riwayat pembayaran di aplikasi HadirLab diperbarui otomatis setelah verifikasi server.";
    labelStatus = "Berhasil";
    warnaLencana = "#0F766E";
    latarLencana = "#CCFBF1";
    ikon = "✓";
  } else if (status === "pending") {
    judul = "Menunggu Konfirmasi Pembayaran";
    deskripsi =
      "Transaksi sedang menunggu penyelesaian atau konfirmasi dari Midtrans. Kamu dapat kembali ke aplikasi HadirLab untuk memantau statusnya secara berkala.";
    labelStatus = "Menunggu";
    warnaLencana = "#B45309";
    latarLencana = "#FEF3C7";
    ikon = "…";
  } else if (status === "failed") {
    judul = "Pembayaran Belum Berhasil";
    deskripsi =
      "Transaksi tidak selesai atau kedaluwarsa. Kembali ke aplikasi HadirLab untuk mencoba pembayaran ulang.";
    labelStatus = "Gagal";
    warnaLencana = "#B91C1C";
    latarLencana = "#FEE2E2";
    ikon = "!";
  }

  // Langkah 3: Susun deep-link aplikasi `<scheme>://praktikan/pembayaran` yang membuka layar riwayat pembayaran (`src/app/praktikan/pembayaran.tsx`),
  // serta potongan HTML ID transaksi (jika valid) yang telah di-escape lewat `escapeHtml`.
  const deepLink = `${scheme}://praktikan/pembayaran`;
  const blokOrder = orderId
    ? `<div class="meta"><span>ID Transaksi</span><strong>${escapeHtml(orderId)}</strong></div>`
    : "";

  // Langkah 4: Kembalikan string dokumen HTML responsif lengkap dengan tombol tautan balik ke HadirLab.
  return `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(judul)} — HadirLab</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 20px;
      background: #F4F6FA;
      color: #111827;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    }
    .card {
      width: 100%;
      max-width: 420px;
      background: #FFFFFF;
      border: 1px solid #E2E8F0;
      border-radius: 20px;
      padding: 28px 24px;
      text-align: center;
      box-shadow: 0 12px 32px rgba(16, 44, 87, 0.08);
    }
    .icon {
      width: 60px;
      height: 60px;
      margin: 0 auto 16px;
      border-radius: 999px;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 28px;
      font-weight: 800;
      color: ${warnaLencana};
      background: ${latarLencana};
    }
    .badge {
      display: inline-block;
      padding: 4px 12px;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 700;
      color: ${warnaLencana};
      background: ${latarLencana};
      margin-bottom: 10px;
    }
    h1 {
      margin: 0 0 10px;
      font-size: 21px;
      line-height: 1.3;
      color: #102C57;
    }
    p {
      margin: 0 0 18px;
      font-size: 14px;
      line-height: 1.55;
      color: #475569;
    }
    .meta {
      display: flex;
      flex-direction: column;
      gap: 4px;
      padding: 12px 14px;
      margin-bottom: 20px;
      border-radius: 12px;
      background: #F8FAFC;
      border: 1px solid #E2E8F0;
      font-size: 12px;
      color: #64748B;
      word-break: break-all;
    }
    .meta strong {
      font-size: 13px;
      color: #0F172A;
    }
    .btn {
      display: block;
      width: 100%;
      padding: 14px 18px;
      border-radius: 999px;
      background: #102C57;
      color: #FFFFFF;
      text-decoration: none;
      font-size: 15px;
      font-weight: 700;
    }
    .hint {
      margin-top: 14px;
      margin-bottom: 0;
      font-size: 12px;
      color: #64748B;
    }
  </style>
</head>
<body>
  <main class="card">
    <div class="icon" aria-hidden="true">${ikon}</div>
    <div class="badge">${escapeHtml(labelStatus)}</div>
    <h1>${escapeHtml(judul)}</h1>
    <p>${escapeHtml(deskripsi)}</p>
    ${blokOrder}
    <a class="btn" href="${escapeHtml(deepLink)}">Kembali ke HadirLab</a>
    <p class="hint">Jika aplikasi tidak terbuka otomatis, tekan tombol <strong>&times;</strong> di pojok kiri atas layar.</p>
  </main>
</body>
</html>`;
}
