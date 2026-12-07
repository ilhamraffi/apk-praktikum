// backend/api/presensi/catat.ts
// Peran: Endpoint serverless Vercel `POST /api/presensi/catat` untuk mencatat kehadiran praktikan secara terverifikasi di server (SRS-10, SRS-21, SRS-23).
// Alur terhubung:
// - Dipanggil dari: layar presensi praktikan (`src/app/praktikan/presensi/[sessionId].tsx`) melalui helper klien `src/lib/presensi.ts`.
// - Helper backend yang dipakai: `verifikasiBearerToken`, `ambilDb`, `kirimNotifikasiKeUids` (dari `backend/lib/firebaseAdmin.ts`)
//   serta `hitungJarakMeter`, `hitungKeterlambatanServer`, `buatFineId`, `formatRupiah`, `isNumber` (dari `backend/lib/keterlambatan.ts`).
// - Koleksi Firestore yang dibaca: `permissions`, `sessions/{sessionId}`, `users/{uid}`, `classes/{classId}`, `labs/{labId}`,
//   `sessions/{sessionId}/attendance/{uid}`, dan `fines/{sessionId}_{uid}`.
// - Koleksi Firestore yang ditulis: `sessions/{sessionId}/attendance/{uid}` dan (jika terlambat & nominal > 0) 1 dokumen `fines/{sessionId}_{uid}`.
// - Notifikasi/Redirect: jika tagihan baru terbuat, mengirim push notification FCM dengan `data.route = "/praktikan/denda"`
//   yang ditangani `RouteGuard` di `src/app/_layout.tsx` untuk membuka layar denda (`src/app/praktikan/denda/index.tsx`).
import type { VercelRequest, VercelResponse } from "@vercel/node";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import {
  ambilDb,
  kirimNotifikasiKeUids,
  verifikasiBearerToken,
} from "../../lib/firebaseAdmin";
import {
  BATAS_AKURASI_METER,
  buatFineId,
  formatRupiah,
  GRACE_PERIOD_DEFAULT_MENIT,
  hitungJarakMeter,
  hitungKeterlambatanServer,
  isNumber,
  NOMINAL_DENDA_DEFAULT,
} from "../../lib/keterlambatan";

// Bentuk payload mentah JSON yang dikirim dari `src/lib/presensi.ts`; semua field bertipe `unknown` agar wajib divalidasi runtime.
interface RequestBody {
  sessionId?: unknown;
  catatan?: unknown;
  kodePresensi?: unknown;
  koordinat?: {
    latitude?: unknown;
    longitude?: unknown;
    akurasiMeter?: unknown;
  };
}

// Kelas error HTTP terstruktur untuk memetakan kegagalan validasi bisnis ke status HTTP & kode error standar klien (`src/lib/errors.ts`).
class ApiError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

// Handler utama `POST /api/presensi/catat`:
// Langkah 0: Validasi method HTTP -> Langkah 1: Autentikasi token & validasi input GPS -> Langkah 2: Siapkan referensi Firestore ->
// Langkah 3: Cek izin disetujui (SRS-21) -> Langkah 4: Transaksi atomik (validasi sesi/kelas/geofence, hitung terlambat, tulis attendance & fine) ->
// Langkah 5: Kirim push notification FCM tagihan denda -> Langkah 6: Kembalikan respons JSON 200.
export default async function handler(req: VercelRequest, res: VercelResponse) {
  // Langkah 0: Tangani preflight CORS (`OPTIONS` -> 204 tanpa body) dan tolak semua method selain `POST` (405 Method Not Allowed).
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method tidak diizinkan." });
  }

  try {
    // Langkah 1: Verifikasi Firebase ID Token praktikan (dari `backend/lib/firebaseAdmin.ts`) untuk mendapatkan `uid` terpercaya dari server.
    const decoded = await verifikasiBearerToken(req);
    const uid = decoded.uid;
    // Ekstrak payload JSON body dan normalkan kode presensi (trim spasi + kapitalisasi agar pencocokan case-insensitive).
    const body = (req.body ?? {}) as RequestBody;

    const sessionId = body.sessionId;
    const catatan = body.catatan;
    const koordinat = body.koordinat;
    const kodeInput =
      typeof body.kodePresensi === "string"
        ? body.kodePresensi.trim().toUpperCase()
        : "";

    // Validasi kelengkapan & tipe payload: tolak `sessionId` kosong atau mengandung `/` (cegah path traversal Firestore),
    // tolak `catatan` kosong, serta pastikan koordinat GPS berupa angka valid lewat `isNumber` (dari `backend/lib/keterlambatan.ts`).
    // Jika gagal: lempar HTTP 400 (`invalid-argument`).
    if (
      typeof sessionId !== "string" ||
      !sessionId.trim() ||
      sessionId.includes("/") ||
      typeof catatan !== "string" ||
      !catatan.trim() ||
      !koordinat ||
      !isNumber(koordinat.latitude) ||
      !isNumber(koordinat.longitude) ||
      !isNumber(koordinat.akurasiMeter)
    ) {
      throw new ApiError(400, "invalid-argument", "Data presensi atau lokasi tidak valid.");
    }

    // Validasi rentang geografis wajar: lintang [-90..90], bujur [-180..180], dan akurasi GPS [0..100.000 meter].
    // Mencegah koordinat korup atau spoof di luar batas bumi. Jika gagal: lempar HTTP 400 (`invalid-argument`).
    if (
      koordinat.latitude < -90 ||
      koordinat.latitude > 90 ||
      koordinat.longitude < -180 ||
      koordinat.longitude > 180 ||
      koordinat.akurasiMeter < 0 ||
      koordinat.akurasiMeter > 100_000
    ) {
      throw new ApiError(400, "invalid-argument", "Koordinat atau akurasi lokasi tidak valid.");
    }

    // Validasi ambang akurasi GPS terhadap `BATAS_AKURASI_METER` (250 m, dari `backend/lib/keterlambatan.ts`).
    // Akurasi yang terlalu lebar membuat perhitungan geofence tidak dapat dipercaya. Jika gagal: lempar HTTP 400 (`failed-precondition`).
    if (koordinat.akurasiMeter > BATAS_AKURASI_METER) {
      throw new ApiError(
        400,
        "failed-precondition",
        "Akurasi lokasi belum cukup. Tunggu GPS lebih stabil lalu coba lagi.",
      );
    }

    // Langkah 2: Ambil instance Firestore Admin (`ambilDb` dari `backend/lib/firebaseAdmin.ts`) dan siapkan referensi dokumen yang terlibat.
    // `fineId` dibentuk secara deterministik (`${sessionId}_${uid}` via `buatFineId` dari `backend/lib/keterlambatan.ts`) agar maksimal 1 tagihan per praktikan per sesi.
    const db = ambilDb();
    const sessionRef = db.doc(`sessions/${sessionId}`);
    const userRef = db.doc(`users/${uid}`);
    const attendanceRef = db.doc(`sessions/${sessionId}/attendance/${uid}`);
    const fineId = buatFineId(sessionId, uid);
    const fineRef = db.doc(`fines/${fineId}`);

    // Langkah 3 (SRS-21): Periksa koleksi `permissions` apakah praktikan sudah memiliki izin berstatus `"approved"` untuk sesi ini.
    // Praktikan dengan izin disetujui dicatat sebagai *excused absence*, bebas denda, dan kehadirannya tidak boleh ditimpa menjadi "Hadir".
    const izinDisetujuiSnap = await db
      .collection("permissions")
      .where("uid", "==", uid)
      .where("sessionId", "==", sessionId)
      .where("status", "==", "approved")
      .limit(1)
      .get();

    // Jika ditemukan izin disetujui: tolak pencatatan presensi dengan HTTP 409 (`failed-precondition`).
    if (!izinDisetujuiSnap.empty) {
      throw new ApiError(
        409,
        "failed-precondition",
        "Izin untuk sesi ini sudah disetujui (tidak hadir dengan izin). Kehadiran tidak diubah menjadi Hadir dan kamu dibebaskan dari denda.",
      );
    }

    // Langkah 4: Catat waktu server (`sekarangMs`) agar penentuan keterlambatan anti-manipulasi jam perangkat klien,
    // lalu jalankan transaksi Firestore atomik (`db.runTransaction`) untuk membaca, memvalidasi, dan menulis kehadiran + denda sekaligus.
    const sekarangMs = Date.now();
    const hasil = await db.runTransaction(async (tx) => {
      // Langkah 4a: Baca paralel 4 dokumen kunci via `tx.get` (`sessions`, `users`, `attendance`, `fines`) dalam satu lock transaksi untuk mencegah race condition.
      const [sessionSnap, userSnap, attendanceSnap, fineSnap] = await Promise.all([
        tx.get(sessionRef),
        tx.get(userRef),
        tx.get(attendanceRef),
        tx.get(fineRef),
      ]);

      // Validasi eksistensi sesi: bila dokumen sesi tidak ditemukan -> lempar HTTP 404 (`not-found`).
      if (!sessionSnap.exists) {
        throw new ApiError(404, "not-found", "Sesi praktikum tidak ditemukan.");
      }
      // Validasi anti-presensi ganda: bila dokumen `sessions/{sessionId}/attendance/{uid}` sudah ada -> lempar HTTP 409 (`already-exists`).
      if (attendanceSnap.exists) {
        throw new ApiError(409, "already-exists", "Presensi untuk sesi ini sudah tercatat.");
      }

      const session = sessionSnap.data() ?? {};
      const user = userSnap.data() ?? {};
      // Validasi peran akun: hanya pengguna terdaftar dengan `role === "PRAKTIKAN"` yang boleh mencatat presensi -> gagal lempar HTTP 403 (`permission-denied`).
      if (!userSnap.exists || user.role !== "PRAKTIKAN") {
        throw new ApiError(403, "permission-denied", "Presensi hanya untuk praktikan.");
      }
      // Validasi status sesi: presensi hanya dibuka saat asisten sudah menekan Buka Sesi (`status === "DIBUKA"`) dan `classId` valid -> gagal lempar HTTP 400 (`failed-precondition`).
      if (session.status !== "DIBUKA" || typeof session.classId !== "string") {
        throw new ApiError(400, "failed-precondition", "Sesi belum dibuka.");
      }
      // Validasi keterikatan laboratorium: sesi wajib terhubung ke `labId` untuk validasi radius & aturan denda -> gagal lempar HTTP 400 (`failed-precondition`).
      if (typeof session.labId !== "string" || !session.labId) {
        throw new ApiError(400, "failed-precondition", "Sesi belum memiliki laboratorium.");
      }

      // Langkah 4b: Validasi kode presensi dinamis yang dibagikan asisten saat membuka sesi (jika sesi memiliki `kodePresensi`).
      const kodeSesi =
        typeof session.kodePresensi === "string"
          ? session.kodePresensi.trim().toUpperCase()
          : "";
      // Jika kode sesi aktif dan tidak cocok dengan `kodeInput`: lempar HTTP 400 (`failed-precondition`) dengan pesan khusus kosong vs salah.
      if (kodeSesi && kodeInput !== kodeSesi) {
        throw new ApiError(
          400,
          "failed-precondition",
          kodeInput
            ? "Kode presensi tidak cocok. Periksa kode yang dibagikan asisten."
            : "Masukkan kode presensi dari asisten untuk mencatat kehadiran.",
        );
      }

      // Langkah 4c: Baca dokumen kelas `classes/{classId}` via `tx.get` dan pastikan `uid` terdaftar di array `pesertaUids`.
      const classSnap = await tx.get(db.doc(`classes/${session.classId}`));
      const kelas = classSnap.data() ?? {};
      // Jika kelas tidak ditemukan atau praktikan bukan anggota kelas: tolak dengan HTTP 403 (`permission-denied`).
      if (
        !classSnap.exists ||
        !Array.isArray(kelas.pesertaUids) ||
        !kelas.pesertaUids.includes(uid)
      ) {
        throw new ApiError(403, "permission-denied", "Kamu bukan peserta kelas ini.");
      }

      // Langkah 4d: Baca dokumen laboratorium `labs/{labId}` via `tx.get` untuk memperoleh koordinat titik pusat, radius geofence, grace period, dan nominal denda.
      const labSnap = await tx.get(db.doc(`labs/${session.labId}`));
      const lab = labSnap.data() ?? {};
      // Validasi integritas data lab: koordinat harus angka valid dan `radiusMeter` wajib berada di rentang (0..250 m). Jika gagal: lempar HTTP 400 (`failed-precondition`).
      if (
        !labSnap.exists ||
        !isNumber(lab.latitude) ||
        !isNumber(lab.longitude) ||
        !isNumber(lab.radiusMeter) ||
        lab.radiusMeter <= 0 ||
        lab.radiusMeter > 250
      ) {
        throw new ApiError(400, "failed-precondition", "Data laboratorium tidak valid.");
      }

      // Langkah 4e: Hitung jarak permukaan bumi (Haversine) antara GPS praktikan dan titik koordinat lab memakai `hitungJarakMeter` (dari `backend/lib/keterlambatan.ts`), dibulatkan 2 angka desimal.
      const jarakMeter =
        Math.round(
          hitungJarakMeter(
            koordinat.latitude as number,
            koordinat.longitude as number,
            lab.latitude,
            lab.longitude,
          ) * 100,
        ) / 100;

      // Validasi geofence: jika posisi praktikan melampaui `lab.radiusMeter`, tolak presensi dengan HTTP 400 (`failed-precondition`) beserta detail jarak.
      if (jarakMeter > lab.radiusMeter) {
        throw new ApiError(
          400,
          "failed-precondition",
          `Di luar radius laboratorium (${jarakMeter} m dari batas ${lab.radiusMeter} m).`,
        );
      }

      // Langkah 4f: Tentukan acuan waktu mulai (`acuanMulaiMs`) dan parameter denda lab, lalu hitung keterlambatan di server.
      // Acuan keterlambatan memakai jam saat asisten menekan tombol Buka Sesi (`dibukaPada`),
      // dengan fallback ke jam jadwal `mulai` untuk sesi lama yang belum memiliki `dibukaPada`.
      const acuanMulaiMs =
        session.dibukaPada instanceof Timestamp
          ? session.dibukaPada.toMillis()
          : session.mulai instanceof Timestamp
            ? session.mulai.toMillis()
            : null;
      // Gunakan `gracePeriodMenit dari konfigurasi lab, atau fallback `GRACE_PERIOD_DEFAULT_MENIT` (15 menit, dari `backend/lib/keterlambatan.ts`).
      const gracePeriodMenit = isNumber(lab.gracePeriodMenit)
        ? lab.gracePeriodMenit
        : GRACE_PERIOD_DEFAULT_MENIT;
      // Gunakan `nominalDenda` dari konfigurasi lab (dibulatkan), atau fallback `NOMINAL_DENDA_DEFAULT` (Rp5.000, dari `backend/lib/keterlambatan.ts`).
      const nominalDenda = isNumber(lab.nominalDenda)
        ? Math.round(lab.nominalDenda)
        : NOMINAL_DENDA_DEFAULT;

      // Evaluasi status ketepatan (`TEPAT_WAKTU` / `TERLAMBAT`) dan jumlah menit terlambat lewat `hitungKeterlambatanServer` (dari `backend/lib/keterlambatan.ts`).
      const ketepatan = hitungKeterlambatanServer(
        sekarangMs,
        acuanMulaiMs,
        gracePeriodMenit,
      );

      // Tagihan hanya dibuat jika praktikan berstatus terlambat dan nominal denda lab bernilai positif (> 0).
      const perluBuatTagihan = ketepatan.terlambat && nominalDenda > 0;
      const idTagihan = perluBuatTagihan ? fineId : null;

      // Langkah 4g: Tulis dokumen kehadiran baru ke `sessions/{sessionId}/attendance/{uid}` secara atomik via `tx.set` dengan timestamp server.
      tx.set(attendanceRef, {
        uid,
        nama: typeof user.nama === "string" ? user.nama : "",
        nim: typeof user.nim === "string" ? user.nim : "",
        statusKehadiran: "Hadir",
        catatan: catatan.trim(),
        waktu: FieldValue.serverTimestamp(),
        labId: session.labId,
        lokasi: {
          latitude: koordinat.latitude,
          longitude: koordinat.longitude,
          akurasiMeter: koordinat.akurasiMeter,
        },
        jarakMeter,
        statusKetepatan: ketepatan.statusKetepatan,
        terlambatMenit: ketepatan.terlambatMenit,
        fineId: idTagihan,
      });

      // Langkah 4h: Jika terlambat dan dokumen tagihan `fines/{fineId}` belum pernah ada (idempoten), buat tepat 1 tagihan denda berstatus `"pending"` via `tx.set`.
      let tagihanBaruDibuat = false;
      if (perluBuatTagihan && !fineSnap.exists) {
        tx.set(fineRef, {
          uid,
          sessionId,
          classId: session.classId,
          labId: session.labId,
          attendancePath: `sessions/${sessionId}/attendance/${uid}`,
          namaPraktikan: typeof user.nama === "string" ? user.nama : "",
          nim: typeof user.nim === "string" ? user.nim : "",
          namaPraktikum:
            typeof session.namaPraktikum === "string" ? session.namaPraktikum : "",
          modul: typeof session.modul === "string" ? session.modul : "",
          nominal: nominalDenda,
          terlambatMenit: ketepatan.terlambatMenit,
          status: "pending",
          orderIdTerakhir: null,
          dibuatPada: FieldValue.serverTimestamp(),
          diperbaruiPada: FieldValue.serverTimestamp(),
          dibayarPada: null,
        });
        tagihanBaruDibuat = true;
      }

      // Kembalikan ringkasan hasil transaksi ke lingkup handler untuk notifikasi FCM dan respons HTTP.
      return {
        jarakMeter,
        radiusMeter: lab.radiusMeter,
        statusKetepatan: ketepatan.statusKetepatan,
        terlambatMenit: ketepatan.terlambatMenit,
        fineId: idTagihan,
        nominalDenda: perluBuatTagihan ? nominalDenda : 0,
        namaPraktikum:
          typeof session.namaPraktikum === "string" ? session.namaPraktikum : "Praktikum",
        tagihanBaruDibuat,
      };
    });

    // Langkah 5 (SRS-23): Jika transaksi baru saja membuat tagihan denda, kirim push notification FCM ke perangkat praktikan
    // lewat `kirimNotifikasiKeUids` (dari `backend/lib/firebaseAdmin.ts`) dengan nominal diformat oleh `formatRupiah` (dari `backend/lib/keterlambatan.ts`).
    // Payload `data.route = "/praktikan/denda"` akan ditangkap oleh `RouteGuard` di `src/app/_layout.tsx` untuk membuka `src/app/praktikan/denda/index.tsx`.
    // Kegagalan FCM ditelan (`.catch(() => {})`) agar tidak membatalkan respons sukses presensi yang sudah tersimpan di Firestore.
    if (hasil.tagihanBaruDibuat && hasil.fineId) {
      await kirimNotifikasiKeUids([uid], {
        title: "Tagihan denda keterlambatan",
        body: `Terlambat ${hasil.terlambatMenit} menit pada ${hasil.namaPraktikum}. Tagihan: ${formatRupiah(hasil.nominalDenda)}.`,
        data: {
          type: "tagihan_denda",
          fineId: hasil.fineId,
          sessionId,
          route: "/praktikan/denda",
        },
      }).catch(() => {});
    }

    // Langkah 6: Kembalikan respons HTTP 200 OK berisi ringkasan presensi & denda ke layar `src/app/praktikan/presensi/[sessionId].tsx`.
    return res.status(200).json({
      jarakMeter: hasil.jarakMeter,
      radiusMeter: hasil.radiusMeter,
      statusKetepatan: hasil.statusKetepatan,
      terlambatMenit: hasil.terlambatMenit,
      fineId: hasil.fineId,
      nominalDenda: hasil.nominalDenda,
    });
  } catch (error) {
    // Pemetaan error 1: `ApiError` (kegagalan validasi bisnis/geofence/izin) -> kembalikan HTTP status & kode spesifiknya.
    if (error instanceof ApiError) {
      return res.status(error.status).json({ code: error.code, error: error.message });
    }
    // Pemetaan error 2: kegagalan autentikasi Bearer Token dari `verifikasiBearerToken` -> kembalikan HTTP 401 (`unauthenticated`).
    if (error instanceof Error && error.message.startsWith("UNAUTHENTICATED:")) {
      return res.status(401).json({
        code: "unauthenticated",
        error: error.message.replace("UNAUTHENTICATED:", "").trim(),
      });
    }
    // Pemetaan error 3: error sistem tak terduga -> kembalikan HTTP 500 (`internal`).
    return res.status(500).json({
      code: "internal",
      error: error instanceof Error ? error.message : "Gagal mencatat presensi.",
    });
  }
}
