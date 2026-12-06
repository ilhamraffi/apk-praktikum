// backend/lib/midtrans.ts
// Peran: Modul klien & utilitas integrasi Midtrans Snap Sandbox/Production, pembatalan transaksi pending,
// verifikasi signature SHA-512 webhook, pemetaan status, dan renderer HTML halaman finish pembayaran.
// Alur terhubung: Diimpor oleh endpoint `backend/api/pembayaran/buat.ts`, `backend/api/pembayaran/selesai.ts`,
// dan `backend/api/midtrans/webhook.ts`. `MIDTRANS_SERVER_KEY` hanya dibaca dari environment variable server.
import crypto from "node:crypto";

export type StatusPembayaran = "pending" | "success" | "failed";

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

export interface HasilSnapMidtrans {
  token: string;
  redirectUrl: string;
}

export interface HeaderPermintaanHttp {
  host?: string | string[];
  "x-forwarded-host"?: string | string[];
  "x-forwarded-proto"?: string | string[];
}

export interface OpsiHalamanSelesaiPembayaran {
  orderId?: unknown;
  transactionStatus?: unknown;
  fraudStatus?: unknown;
  appScheme?: string;
}

/** Membaca `MIDTRANS_SERVER_KEY` dari env server untuk Basic Auth ke API Snap & Core Midtrans. */
export function ambilServerKeyMidtrans(): string {
  const key = process.env.MIDTRANS_SERVER_KEY?.trim();
  if (!key) {
    throw new Error("MIDTRANS_SERVER_KEY belum dikonfigurasi di server.");
  }
  return key;
}

/**
 * Mengambil daftar kunci rahasia untuk memverifikasi `signature_key` webhook Midtrans.
 * Mendukung sistem Multiple Server Keys terbaru (`MIDTRANS_SIGNATURE_SECRET_KEY`),
 * rotasi kunci (`MIDTRANS_SIGNATURE_SECRET_KEY_LAMA`), serta fallback akun lama (`MIDTRANS_SERVER_KEY`).
 */
export function ambilDaftarKunciSignatureMidtrans(): string[] {
  const kandidat = [
    process.env.MIDTRANS_SIGNATURE_SECRET_KEY?.trim(),
    process.env.MIDTRANS_SIGNATURE_SECRET_KEY_LAMA?.trim(),
    process.env.MIDTRANS_SERVER_KEY?.trim(),
  ];
  const unik: string[] = [];
  for (const nilai of kandidat) {
    if (nilai && !unik.includes(nilai)) {
      unik.push(nilai);
    }
  }
  if (unik.length === 0) {
    throw new Error(
      "MIDTRANS_SIGNATURE_SECRET_KEY atau MIDTRANS_SERVER_KEY belum dikonfigurasi di server.",
    );
  }
  return unik;
}

/** Mengembalikan endpoint URL Midtrans Snap (Production vs Sandbox sesuai `MIDTRANS_IS_PRODUCTION`). */
export function ambilUrlSnapMidtrans(): string {
  const isProd = process.env.MIDTRANS_IS_PRODUCTION === "true";
  return isProd
    ? "https://app.midtrans.com/snap/v1/transactions"
    : "https://app.sandbox.midtrans.com/snap/v1/transactions";
}

/** Mengembalikan base URL Midtrans Core API v2 untuk operasi pembatalan transaksi (`/v2/{order_id}/cancel`). */
export function ambilUrlApiMidtrans(): string {
  const isProd = process.env.MIDTRANS_IS_PRODUCTION === "true";
  return isProd
    ? "https://api.midtrans.com"
    : "https://api.sandbox.midtrans.com";
}

// Mengambil nilai pertama dari header HTTP (menangani header multi-nilai dipisahkan koma atau array).
function ambilHeaderPertama(nilai: string | string[] | undefined): string {
  if (typeof nilai === "string") return nilai.split(",")[0]?.trim() ?? "";
  if (Array.isArray(nilai) && typeof nilai[0] === "string") {
    return nilai[0].split(",")[0]?.trim() ?? "";
  }
  return "";
}

// Memastikan URL callback HTTPS publik valid (bukan localhost/127.0.0.1) dan panjangnya <= 255 karakter.
function validasiUrlHttpsAman(url: string | undefined): string | undefined {
  if (!url) return undefined;
  const bersih = url.trim();
  if (!bersih || bersih.length > 255) return undefined;
  try {
    const parsed = new URL(bersih);
    if (parsed.protocol !== "https:") return undefined;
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
 * "Return to merchant's page" diarahkan ke halaman konfirmasi HadirLab (bukan example.com).
 */
export function ambilUrlFinishPembayaran(
  headers?: HeaderPermintaanHttp,
): string | undefined {
  const dariEnvFinish = validasiUrlHttpsAman(process.env.MIDTRANS_FINISH_URL);
  if (dariEnvFinish) return dariEnvFinish;

  const dariEnvBackend = validasiUrlHttpsAman(process.env.BACKEND_PUBLIC_URL);
  if (dariEnvBackend) {
    const origin = new URL(dariEnvBackend).origin;
    return validasiUrlHttpsAman(`${origin}/api/pembayaran/selesai`);
  }

  const hostHeader =
    ambilHeaderPertama(headers?.["x-forwarded-host"]) ||
    ambilHeaderPertama(headers?.host);
  if (hostHeader && /^[a-zA-Z0-9.-]+(?::\d+)?$/.test(hostHeader)) {
    const kandidat = validasiUrlHttpsAman(`https://${hostHeader}/api/pembayaran/selesai`);
    if (kandidat) return kandidat;
  }

  const prodHost = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  if (prodHost && /^[a-zA-Z0-9.-]+(?::\d+)?$/.test(prodHost)) {
    return validasiUrlHttpsAman(`https://${prodHost}/api/pembayaran/selesai`);
  }

  return undefined;
}

/**
 * Verifikasi signature resmi Midtrans:
 * SHA512(order_id + status_code + gross_amount + SecretKey)
 * Mendukung 1 kunci maupun daftar kunci (Signature Secret Key + fallback Server Key).
 */
export function verifikasiSignatureMidtrans(
  payload: PayloadWebhookMidtrans,
  kunciAtauDaftar: string | readonly string[],
): boolean {
  if (
    typeof payload.order_id !== "string" ||
    typeof payload.status_code !== "string" ||
    typeof payload.gross_amount !== "string" ||
    typeof payload.signature_key !== "string"
  ) {
    return false;
  }

  const daftarKunci = (
    typeof kunciAtauDaftar === "string" ? [kunciAtauDaftar] : kunciAtauDaftar
  )
    .map((item) => item.trim())
    .filter(Boolean);
  if (daftarKunci.length === 0) return false;

  const signatureMasuk = payload.signature_key.trim().toLowerCase();
  const bufB = Buffer.from(signatureMasuk, "utf8");

  return daftarKunci.some((kunci) => {
    const diharapkan = crypto
      .createHash("sha512")
      .update(
        `${payload.order_id}${payload.status_code}${payload.gross_amount}${kunci}`,
      )
      .digest("hex");
    const bufA = Buffer.from(diharapkan, "utf8");
    if (bufA.length !== bufB.length) return false;
    return crypto.timingSafeEqual(bufA, bufB);
  });
}

/** Memetakan status transaksi Midtrans ke status aplikasi: pending / success / failed. */
export function petakanStatusMidtrans(
  transactionStatus: unknown,
  fraudStatus?: unknown,
): StatusPembayaran {
  if (typeof transactionStatus !== "string") return "pending";
  switch (transactionStatus.toLowerCase()) {
    case "settlement":
      return "success";
    case "capture":
      return typeof fraudStatus === "string" && fraudStatus.toLowerCase() === "challenge"
        ? "pending"
        : "success";
    case "pending":
      return "pending";
    case "deny":
    case "cancel":
    case "expire":
    case "failure":
      return "failed";
    default:
      return "pending";
  }
}

/** Membuat order_id aman (maks 50 karakter alfanumerik/strip/garis bawah sesuai Midtrans). */
export function buatOrderIdMidtrans(fineId: string, nowMs = Date.now()): string {
  const bersih = fineId.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 24) || "FINE";
  return `HL-${bersih}-${nowMs}`.slice(0, 50);
}

/**
 * Mengirim permintaan `POST /snap/v1/transactions` ke Midtrans untuk membuat sesi pembayaran Snap
 * dan mengembalikan `{ token, redirectUrl }` yang akan dibuka praktikan di WebBrowser aplikasi.
 */
export async function buatTransaksiSnapMidtrans(
  input: PermintaanSnapMidtrans,
): Promise<HasilSnapMidtrans> {
  const serverKey = ambilServerKeyMidtrans();
  const authHeader = `Basic ${Buffer.from(`${serverKey}:`).toString("base64")}`;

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

  const response = await fetch(ambilUrlSnapMidtrans(), {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      Authorization: authHeader,
    },
    body: JSON.stringify(body),
  });

  const data = (await response.json().catch(() => ({}))) as {
    token?: unknown;
    redirect_url?: unknown;
    error_messages?: unknown;
  };

  if (!response.ok || typeof data.token !== "string" || typeof data.redirect_url !== "string") {
    const detail = Array.isArray(data.error_messages)
      ? data.error_messages.join("; ")
      : `HTTP ${response.status}`;
    throw new Error(`Midtrans gagal membuat transaksi: ${detail}`);
  }

  return { token: data.token, redirectUrl: data.redirect_url };
}

/**
 * Membatalkan transaksi pending lama di Midtrans secara best-effort (POST /v2/{order_id}/cancel).
 * Tidak pernah melempar error agar tidak mengganggu pembuatan transaksi baru atau respons webhook.
 */
export async function batalkanTransaksiMidtrans(orderId: string): Promise<boolean> {
  const id = orderId.trim();
  if (!id || id.includes("/")) return false;
  try {
    const serverKey = ambilServerKeyMidtrans();
    const authHeader = `Basic ${Buffer.from(`${serverKey}:`).toString("base64")}`;
    const url = `${ambilUrlApiMidtrans()}/v2/${encodeURIComponent(id)}/cancel`;
    const response = await fetch(url, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        Authorization: authHeader,
      },
      ...(typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function"
        ? { signal: AbortSignal.timeout(3000) }
        : {}),
    });
    return response.ok;
  } catch {
    return false;
  }
}

// Melakukan HTML-escaping terhadap teks dinamis untuk mencegah injeksi XSS pada halaman finish HTML.
function escapeHtml(teks: string): string {
  return teks
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// Memvalidasi `order_id` dari query string agar hanya berisi karakter alfanumerik/strip/garis bawah (maks 64).
function sanitasiOrderId(nilai: unknown): string | null {
  if (typeof nilai !== "string") return null;
  const bersih = nilai.trim();
  return /^[A-Za-z0-9_-]{1,64}$/.test(bersih) ? bersih : null;
}

// Memvalidasi custom URL scheme aplikasi untuk deep-link balik ke HadirLab (default `myapp`).
function sanitasiSchemeAplikasi(nilai: string | undefined): string {
  const bersih = nilai?.trim().toLowerCase() ?? "";
  return /^[a-z][a-z0-9+.-]{0,31}$/.test(bersih) ? bersih : "myapp";
}

/**
 * Merender halaman konfirmasi HTML ringan untuk `callbacks.finish` Midtrans Snap.
 * Tidak mengubah database (status final hanya diperbarui lewat webhook bertanda tangan).
 */
export function renderHalamanSelesaiPembayaran(
  opsi: OpsiHalamanSelesaiPembayaran = {},
): string {
  const orderId = sanitasiOrderId(opsi.orderId);
  const scheme = sanitasiSchemeAplikasi(opsi.appScheme);
  const punyaStatus =
    typeof opsi.transactionStatus === "string" && opsi.transactionStatus.trim().length > 0;
  const status = punyaStatus
    ? petakanStatusMidtrans(opsi.transactionStatus, opsi.fraudStatus)
    : null;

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

  // Susun deep-link aplikasi yang mengarahkan praktikan langsung ke layar riwayat pembayaran (`/praktikan/pembayaran`).
  const deepLink = `${scheme}://praktikan/pembayaran`;
  const blokOrder = orderId
    ? `<div class="meta"><span>ID Transaksi</span><strong>${escapeHtml(orderId)}</strong></div>`
    : "";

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
