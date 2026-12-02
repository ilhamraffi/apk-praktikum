// node --test tests/sprint4-fondasi.test.mjs
// Uji fondasi PM Sprint 4: grace period/denda, template & parser 3 bulk CSV terpisah,
// jalur pembayaran/presensi backend Vercel, serta verifikasi signature SHA-512 Midtrans.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import test from "node:test";
import { loadSource } from "./helpers/load-source.mjs";

const denda = loadSource("src/lib/denda.ts");
const templateBulk = loadSource("src/lib/templateBulk.ts", {
  "./denda": denda,
});
const midtrans = loadSource("backend/lib/midtrans.ts", {
  "node:crypto": crypto,
});
const keterlambatanServer = loadSource("backend/lib/keterlambatan.ts");

test("hitungKeterlambatan menganggap tepat pada akhir grace period sebagai TEPAT_WAKTU dan lewatnya TERLAMBAT", () => {
  const mulai = new Date("2026-11-27T08:00:00Z");
  const tepatBatas = new Date("2026-11-27T08:15:00Z");
  const sebelumBatas = new Date("2026-11-27T08:05:00Z");
  const lewatSatuDetik = new Date("2026-11-27T08:15:01Z");
  const lewatSepuluhMenit = new Date("2026-11-27T08:25:00Z");

  assert.equal(denda.hitungKeterlambatan(sebelumBatas, mulai, 15).terlambat, false);
  assert.equal(denda.hitungKeterlambatan(tepatBatas, mulai, 15).statusKetepatan, "TEPAT_WAKTU");
  assert.equal(denda.hitungKeterlambatan(tepatBatas, mulai, 15).terlambatMenit, 0);

  const satuDetik = denda.hitungKeterlambatan(lewatSatuDetik, mulai, 15);
  assert.equal(satuDetik.terlambat, true);
  assert.equal(satuDetik.statusKetepatan, "TERLAMBAT");
  assert.equal(satuDetik.terlambatMenit, 1);

  const sepuluhMenit = denda.hitungKeterlambatan(lewatSepuluhMenit, mulai, 15);
  assert.equal(sepuluhMenit.terlambatMenit, 10);

  // Konsisten dengan utilitas server backend.
  assert.equal(
    keterlambatanServer.hitungKeterlambatanServer(tepatBatas.getTime(), mulai.getTime(), 15).terlambat,
    false,
  );
  assert.equal(
    keterlambatanServer.hitungKeterlambatanServer(lewatSatuDetik.getTime(), mulai.getTime(), 15).terlambatMenit,
    1,
  );
});

test("buatFineId deterministik mencegah duplikasi dan formatRupiah memformat nominal Indonesia", () => {
  assert.equal(denda.buatFineId("sesi-1", "uid-abc"), "sesi-1_uid-abc");
  assert.throws(() => denda.buatFineId("sesi/1", "uid-abc"));
  assert.throws(() => denda.buatFineId("", "uid-abc"));

  assert.equal(denda.formatRupiah(0), "Rp0");
  assert.equal(denda.formatRupiah(5000), "Rp5.000");
  assert.equal(denda.formatRupiah(1250000), "Rp1.250.000");
  assert.equal(denda.formatRupiah(null), "Rp0");
});

test("buatTemplateCsv memisahkan 3 jenis template bulk (lab, praktikan, asprak)", () => {
  const tLab = templateBulk.buatTemplateCsv("lab");
  const tPraktikan = templateBulk.buatTemplateCsv("praktikan");
  const tAsprak = templateBulk.buatTemplateCsv("asprak");

  assert.equal(tLab.namaFile, "template-bulk-lab.csv");
  assert.equal(tPraktikan.namaFile, "template-bulk-praktikan.csv");
  assert.equal(tAsprak.namaFile, "template-bulk-asprak.csv");

  assert.ok(tLab.header.includes("gracePeriodMenit"));
  assert.ok(tLab.header.includes("nominalDenda"));
  assert.deepEqual(tPraktikan.header, ["nim", "nama"]);
  assert.deepEqual(tAsprak.header, ["nim", "nama"]);

  // Template yang dihasilkan harus 100% valid saat di-parse kembali.
  for (const jenis of ["lab", "praktikan", "asprak"]) {
    const parsed = templateBulk.parseCsvBulk(jenis, templateBulk.buatTemplateCsv(jenis).konten);
    assert.equal(parsed.length, 2);
    assert.equal(parsed.every((item) => item.diterima && item.masalah.length === 0), true);
  }
});

test("parseCsvBulk mendukung pemisah titik koma Excel ID serta menandai baris kosong/invalid untuk diedit Aslab", () => {
  const csvSemicolon = [
    "\uFEFFnim;nama;email",
    "24060124140010;Budi;budi@undip.ac.id",
    "24060124140011;;email-salah",
  ].join("\r\n");

  const hasil = templateBulk.parseCsvBulk("praktikan", csvSemicolon);
  assert.equal(hasil.length, 2);
  assert.equal(hasil[0].diterima, true);
  assert.deepEqual(hasil[0].masalah, []);

  // Baris kedua tetap muncul untuk ScrollView preview agar Aslab bisa melengkapi atau deny.
  assert.equal(hasil[1].diterima, false);
  assert.equal(hasil[1].masalah.length, 2);

  // Setelah Aslab melengkapi data di ScrollView, validasi ulang harus lolos.
  const diperbaiki = { nim: hasil[1].data.nim, nama: "Siti", email: "siti@undip.ac.id" };
  assert.deepEqual(templateBulk.validasiBarisBulk("praktikan", diperbaiki), []);

  // CSV 2 kolom (nim, nama) tanpa email harus langsung diterima & cocokkanPenggunaBulk mendukung NIM + fallback nama.
  const csvDuaKolom = "nim,nama\n24060124140020,Agil Pratama\n24060124140021,Rifa Putri";
  const hasilDua = templateBulk.parseCsvBulk("asprak", csvDuaKolom);
  assert.equal(hasilDua.length, 2);
  assert.equal(hasilDua.every((item) => item.diterima && item.masalah.length === 0), true);
  assert.equal("email" in hasilDua[0].data, false);

  const daftarAkun = [
    { uid: "u-agil", nim: "24060124140020", nama: "Agil Pratama", email: "agil@undip.ac.id", role: "ASISTEN" },
    { uid: "u-rifa", nim: "999999", nama: "Rifa Putri", email: "rifa@undip.ac.id", role: "ASISTEN" },
  ];
  assert.equal(templateBulk.cocokkanPenggunaBulk(hasilDua[0].data, daftarAkun)?.uid, "u-agil");
  assert.equal(templateBulk.cocokkanPenggunaBulk(hasilDua[1].data, daftarAkun)?.uid, "u-rifa");

  // CSV ekspor spreadsheet Lab Informatika (ada kop di atas + kolom kosong + No + Kelas Kuliah)
  const csvLabUndip = [
    ",LABORATORIUM INFORMATIKA UNDIP,,,",
    ",DAFTAR PESERTA PRAKTIKUM,,,",
    ",,,,",
    ",SEMESTER,,: GASAL 2026/2027,",
    ',JADWAL,,": Jumat, 15.40 - 17.40",',
    ",MATA KULIAH,,: Sistem Operasi,",
    ",,,,",
    ",No,NIM,Nama,Kelas Kuliah",
    ",1,24060125140127,FRISKA AMALIA PUTRI,A",
    ",2,24060125120043,MUHAMMAD FIRDAUS SUBHAN,A",
  ].join("\n");
  const hasilUndip = templateBulk.parseCsvBulk("praktikan", csvLabUndip);
  assert.equal(hasilUndip.length, 2);
  assert.deepEqual(hasilUndip[0].data, {
    nim: "24060125140127",
    nama: "FRISKA AMALIA PUTRI",
  });
  assert.deepEqual(hasilUndip[1].data, {
    nim: "24060125120043",
    nama: "MUHAMMAD FIRDAUS SUBHAN",
  });
  assert.equal(hasilUndip.every((item) => item.diterima && item.masalah.length === 0), true);
});

test("verifikasiSignatureMidtrans menerima signature SHA-512 sah dan menolak payload termodifikasi", () => {
  const serverKey = "SB-Mid-server-TEST-KEY-123";
  const payload = {
    order_id: "HL-sesi1_uid1-1732690000000",
    status_code: "200",
    gross_amount: "5000.00",
  };
  const signature = crypto
    .createHash("sha512")
    .update(`${payload.order_id}${payload.status_code}${payload.gross_amount}${serverKey}`)
    .digest("hex");

  assert.equal(midtrans.verifikasiSignatureMidtrans({ ...payload, signature_key: signature }, serverKey), true);
  assert.equal(
    midtrans.verifikasiSignatureMidtrans({ ...payload, gross_amount: "100.00", signature_key: signature }, serverKey),
    false,
  );
  assert.equal(
    midtrans.verifikasiSignatureMidtrans({ ...payload, signature_key: "palsu" }, serverKey),
    false,
  );
  assert.equal(
    midtrans.verifikasiSignatureMidtrans({ ...payload, signature_key: signature }, "KEY-LAIN"),
    false,
  );

  // Mendukung sistem Multiple Server Keys Midtrans (Signature Secret Key terpisah dari Server Key).
  const signatureSecretKey = "SB-Mid-signature-SECRET-999";
  const signatureBaru = crypto
    .createHash("sha512")
    .update(`${payload.order_id}${payload.status_code}${payload.gross_amount}${signatureSecretKey}`)
    .digest("hex");
  assert.equal(
    midtrans.verifikasiSignatureMidtrans(
      { ...payload, signature_key: signatureBaru },
      [signatureSecretKey, serverKey],
    ),
    true,
  );
  assert.equal(
    midtrans.verifikasiSignatureMidtrans(
      { ...payload, signature_key: signature },
      [signatureSecretKey, serverKey],
    ),
    true,
  );
  assert.equal(
    midtrans.verifikasiSignatureMidtrans(
      { ...payload, signature_key: signatureBaru },
      [serverKey],
    ),
    false,
  );
});

test("ambilDaftarKunciSignatureMidtrans dan ambilUrlFinishPembayaran membaca env/header secara aman", () => {
  const prevSig = process.env.MIDTRANS_SIGNATURE_SECRET_KEY;
  const prevSigLama = process.env.MIDTRANS_SIGNATURE_SECRET_KEY_LAMA;
  const prevServer = process.env.MIDTRANS_SERVER_KEY;
  const prevFinish = process.env.MIDTRANS_FINISH_URL;
  const prevBackend = process.env.BACKEND_PUBLIC_URL;
  const prevVercel = process.env.VERCEL_PROJECT_PRODUCTION_URL;

  try {
    process.env.MIDTRANS_SIGNATURE_SECRET_KEY = "sig-baru";
    process.env.MIDTRANS_SIGNATURE_SECRET_KEY_LAMA = "sig-lama";
    process.env.MIDTRANS_SERVER_KEY = "server-key";
    assert.deepEqual(midtrans.ambilDaftarKunciSignatureMidtrans(), [
      "sig-baru",
      "sig-lama",
      "server-key",
    ]);

    delete process.env.MIDTRANS_FINISH_URL;
    delete process.env.BACKEND_PUBLIC_URL;
    delete process.env.VERCEL_PROJECT_PRODUCTION_URL;
    assert.equal(
      midtrans.ambilUrlFinishPembayaran({ "x-forwarded-host": "hadirlab-backend.vercel.app" }),
      "https://hadirlab-backend.vercel.app/api/pembayaran/selesai",
    );
    assert.equal(
      midtrans.ambilUrlFinishPembayaran({ host: "localhost:3000" }),
      undefined,
    );

    process.env.MIDTRANS_FINISH_URL = "https://hadirlab-backend.vercel.app/api/pembayaran/selesai";
    assert.equal(
      midtrans.ambilUrlFinishPembayaran({ host: "lain.example.org" }),
      "https://hadirlab-backend.vercel.app/api/pembayaran/selesai",
    );
  } finally {
    if (prevSig === undefined) delete process.env.MIDTRANS_SIGNATURE_SECRET_KEY;
    else process.env.MIDTRANS_SIGNATURE_SECRET_KEY = prevSig;
    if (prevSigLama === undefined) delete process.env.MIDTRANS_SIGNATURE_SECRET_KEY_LAMA;
    else process.env.MIDTRANS_SIGNATURE_SECRET_KEY_LAMA = prevSigLama;
    if (prevServer === undefined) delete process.env.MIDTRANS_SERVER_KEY;
    else process.env.MIDTRANS_SERVER_KEY = prevServer;
    if (prevFinish === undefined) delete process.env.MIDTRANS_FINISH_URL;
    else process.env.MIDTRANS_FINISH_URL = prevFinish;
    if (prevBackend === undefined) delete process.env.BACKEND_PUBLIC_URL;
    else process.env.BACKEND_PUBLIC_URL = prevBackend;
    if (prevVercel === undefined) delete process.env.VERCEL_PROJECT_PRODUCTION_URL;
    else process.env.VERCEL_PROJECT_PRODUCTION_URL = prevVercel;
  }
});

test("buatTransaksiSnapMidtrans menyertakan callbacks.finish dan renderHalamanSelesaiPembayaran aman dari XSS", async () => {
  const prevServer = process.env.MIDTRANS_SERVER_KEY;
  const prevFetch = globalThis.fetch;
  let capturedBody = null;

  process.env.MIDTRANS_SERVER_KEY = "SB-Mid-server-TEST";
  globalThis.fetch = async (_url, init) => {
    capturedBody = JSON.parse(String(init?.body ?? "{}"));
    return {
      ok: true,
      status: 201,
      json: async () => ({
        token: "snap-token-1",
        redirect_url: "https://app.sandbox.midtrans.com/snap/v4/redirection/snap-token-1",
      }),
    };
  };

  try {
    const snap = await midtrans.buatTransaksiSnapMidtrans({
      orderId: "HL-test-1",
      grossAmount: 5000,
      namaItem: "Denda Pemrograman Mobile",
      customer: { nama: "Ganjar", email: "ganjar@gmail.com" },
      finishUrl: "https://hadirlab-backend.vercel.app/api/pembayaran/selesai",
    });
    assert.equal(snap.token, "snap-token-1");
    assert.deepEqual(capturedBody?.callbacks, {
      finish: "https://hadirlab-backend.vercel.app/api/pembayaran/selesai",
    });

    const htmlSukses = midtrans.renderHalamanSelesaiPembayaran({
      orderId: "HL-test-1",
      transactionStatus: "settlement",
    });
    assert.match(htmlSukses, /Pembayaran Diterima/);
    assert.match(htmlSukses, /HL-test-1/);
    assert.match(htmlSukses, /myapp:\/\/praktikan\/pembayaran/);

    const htmlXss = midtrans.renderHalamanSelesaiPembayaran({
      orderId: "<script>alert(1)</script>",
      transactionStatus: "expire",
    });
    assert.match(htmlXss, /Pembayaran Belum Berhasil/);
    assert.doesNotMatch(htmlXss, /<script>/);
  } finally {
    if (prevServer === undefined) delete process.env.MIDTRANS_SERVER_KEY;
    else process.env.MIDTRANS_SERVER_KEY = prevServer;
    globalThis.fetch = prevFetch;
  }
});

test("petakanStatusMidtrans dan buatOrderIdMidtrans mematuhi kontrak Midtrans", () => {
  assert.equal(midtrans.petakanStatusMidtrans("settlement"), "success");
  assert.equal(midtrans.petakanStatusMidtrans("capture", "accept"), "success");
  assert.equal(midtrans.petakanStatusMidtrans("capture", "challenge"), "pending");
  assert.equal(midtrans.petakanStatusMidtrans("pending"), "pending");
  assert.equal(midtrans.petakanStatusMidtrans("deny"), "failed");
  assert.equal(midtrans.petakanStatusMidtrans("cancel"), "failed");
  assert.equal(midtrans.petakanStatusMidtrans("expire"), "failed");

  const orderId = midtrans.buatOrderIdMidtrans("sesi-sangat-panjang-1234567890_uid-9876543210", 1732690000000);
  assert.ok(orderId.length <= 50);
  assert.match(orderId, /^[A-Za-z0-9_-]+$/);
});

test("helper pembayaran & presensi memanggil backend Vercel dengan Firebase Bearer token", async () => {
  const prevUrl = process.env.EXPO_PUBLIC_BACKEND_URL;
  const prevFetch = globalThis.fetch;
  const requests = [];

  process.env.EXPO_PUBLIC_BACKEND_URL = "https://hadirlab-backend.vercel.app/";
  globalThis.fetch = async (url, init) => {
    requests.push({ url, init });
    return {
      ok: true,
      status: 200,
      text: async () =>
        JSON.stringify(
          String(url).includes("/api/pembayaran/buat")
            ? { orderId: "HL-1", snapToken: "tok", redirectUrl: "https://app.sandbox.midtrans.com/snap/v2/vtweb/tok", status: "pending" }
            : { jarakMeter: 12, radiusMeter: 100, statusKetepatan: "TERLAMBAT", terlambatMenit: 5, fineId: "s1_u1", nominalDenda: 5000 },
        ),
    };
  };

  try {
    const backend = loadSource("src/lib/backend.ts", {
      "./firebase": { auth: { currentUser: { getIdToken: async () => "id-token-uji" } } },
    });
    const pembayaran = loadSource("src/lib/pembayaran.ts", {
      "./backend": backend,
    });
    const presensi = loadSource("src/lib/presensi.ts", {
      "@react-native-firebase/functions": { getFunctions: () => ({}), httpsCallable: () => () => {} },
      "./backend": backend,
    });

    const trx = await pembayaran.buatTransaksiDenda("s1_u1");
    assert.equal(trx.orderId, "HL-1");
    assert.equal(requests[0].url, "https://hadirlab-backend.vercel.app/api/pembayaran/buat");
    assert.equal(requests[0].init.headers.Authorization, "Bearer id-token-uji");

    const hasilPresensi = await presensi.catatPresensi({
      sessionId: "s1",
      catatan: "Hadir",
      koordinat: { latitude: -7.0486, longitude: 110.441, akurasiMeter: 20 },
    });
    assert.equal(hasilPresensi.fineId, "s1_u1");
    assert.equal(requests[1].url, "https://hadirlab-backend.vercel.app/api/presensi/catat");

    await assert.rejects(pembayaran.buatTransaksiDenda("bad/id"), /tidak valid/);
  } finally {
    if (prevUrl === undefined) delete process.env.EXPO_PUBLIC_BACKEND_URL;
    else process.env.EXPO_PUBLIC_BACKEND_URL = prevUrl;
    globalThis.fetch = prevFetch;
  }
});

test("handler webhook Midtrans memverifikasi Signature Secret Key dan menolak downgrade status lunas", async () => {
  const prevSig = process.env.MIDTRANS_SIGNATURE_SECRET_KEY;
  const prevServer = process.env.MIDTRANS_SERVER_KEY;
  process.env.MIDTRANS_SIGNATURE_SECRET_KEY = "sig-secret-sandbox";
  process.env.MIDTRANS_SERVER_KEY = "server-key-sandbox";

  const docs = new Map([
    [
      "payments/HL-fine1-100",
      {
        orderId: "HL-fine1-100",
        fineId: "s1_u1",
        uid: "u1",
        namaPraktikum: "Pemrograman Mobile",
        nominal: 5000,
        status: "pending",
      },
    ],
    [
      "payments/HL-fine1-050",
      {
        orderId: "HL-fine1-050",
        fineId: "s1_u1",
        uid: "u1",
        namaPraktikum: "Pemrograman Mobile",
        nominal: 5000,
        status: "pending",
      },
    ],
    [
      "fines/s1_u1",
      {
        uid: "u1",
        nominal: 5000,
        status: "pending",
      },
    ],
  ]);
  const notifTerkirim = [];
  const orderDibatalkan = [];

  const mockDb = {
    doc: (path) => ({ path }),
    collection: (nama) => ({
      where: (field, _op, nilai) => ({
        get: async () => ({
          docs: Array.from(docs.entries())
            .filter(([path, data]) => path.startsWith(`${nama}/`) && data[field] === nilai)
            .map(([path, data]) => ({
              id: path.slice(nama.length + 1),
              ref: { path },
              data: () => data,
            })),
        }),
      }),
    }),
    batch: () => {
      const ops = [];
      return {
        update: (ref, patch) => ops.push(() => docs.set(ref.path, { ...(docs.get(ref.path) ?? {}), ...patch })),
        set: (ref, data) => ops.push(() => docs.set(ref.path, data)),
        commit: async () => {
          for (const op of ops) op();
        },
      };
    },
    runTransaction: async (fn) =>
      fn({
        get: async (ref) => ({
          exists: docs.has(ref.path),
          data: () => docs.get(ref.path),
        }),
        update: (ref, patch) => {
          docs.set(ref.path, { ...(docs.get(ref.path) ?? {}), ...patch });
        },
      }),
  };

  const webhookMod = loadSource("backend/api/midtrans/webhook.ts", {
    "firebase-admin/firestore": { FieldValue: { serverTimestamp: () => "SERVER_TS" } },
    "../../lib/firebaseAdmin": {
      ambilDb: () => mockDb,
      kirimNotifikasiKeUids: async (uids, payload) => {
        notifTerkirim.push({ uids, payload });
      },
    },
    "../../lib/keterlambatan": keterlambatanServer,
    "../../lib/midtrans": {
      ...midtrans,
      batalkanTransaksiMidtrans: async (id) => {
        orderDibatalkan.push(id);
        return true;
      },
    },
  });

  const buatRes = () => {
    const out = { statusCode: 0, body: null };
    return {
      out,
      status(code) {
        out.statusCode = code;
        return this;
      },
      json(payload) {
        out.body = payload;
        return this;
      },
      end() {
        return this;
      },
    };
  };

  const sign = (orderId, statusCode, grossAmount, key) =>
    crypto
      .createHash("sha512")
      .update(`${orderId}${statusCode}${grossAmount}${key}`)
      .digest("hex");

  try {
    // 1. Settlement ditandatangani dengan Signature Secret Key -> 200 OK & lunas.
    const res1 = buatRes();
    await webhookMod.default(
      {
        method: "POST",
        body: {
          order_id: "HL-fine1-100",
          status_code: "200",
          gross_amount: "5000.00",
          transaction_status: "settlement",
          payment_type: "gopay",
          transaction_id: "tx-1",
          transaction_time: "2026-12-01 12:02:48",
          signature_key: sign("HL-fine1-100", "200", "5000.00", "sig-secret-sandbox"),
        },
      },
      res1,
    );
    assert.equal(res1.out.statusCode, 200);
    assert.deepEqual(res1.out.body, { ok: true, status: "success" });
    assert.equal(docs.get("payments/HL-fine1-100").status, "success");
    assert.equal(docs.get("fines/s1_u1").status, "success");
    // Transaksi pending lama untuk fineId yang sama otomatis ditutup menjadi failed + dibatalkan di Midtrans.
    assert.equal(docs.get("payments/HL-fine1-050").status, "failed");
    assert.equal(docs.get("payments/HL-fine1-050").midtransStatus, "cancel");
    assert.deepEqual(orderDibatalkan, ["HL-fine1-050"]);
    assert.equal(notifTerkirim.length, 1);

    // 1b. Webhook `cancel` susulan untuk order lama yang sudah ditutup tidak mengirim notifikasi gagal palsu.
    const res1b = buatRes();
    await webhookMod.default(
      {
        method: "POST",
        body: {
          order_id: "HL-fine1-050",
          status_code: "200",
          gross_amount: "5000.00",
          transaction_status: "cancel",
          signature_key: sign("HL-fine1-050", "200", "5000.00", "sig-secret-sandbox"),
        },
      },
      res1b,
    );
    assert.equal(res1b.out.statusCode, 200);
    assert.equal(docs.get("fines/s1_u1").status, "success");
    assert.equal(notifTerkirim.length, 1);

    // 2. Retry `pending` yang datang belakangan TIDAK boleh menurunkan status `success`.
    const res2 = buatRes();
    await webhookMod.default(
      {
        method: "POST",
        body: {
          order_id: "HL-fine1-100",
          status_code: "201",
          gross_amount: "5000.00",
          transaction_status: "pending",
          payment_type: "gopay",
          signature_key: sign("HL-fine1-100", "201", "5000.00", "sig-secret-sandbox"),
        },
      },
      res2,
    );
    assert.equal(res2.out.statusCode, 200);
    assert.deepEqual(res2.out.body, { ok: true, status: "success" });
    assert.equal(docs.get("payments/HL-fine1-100").status, "success");
    assert.equal(docs.get("fines/s1_u1").status, "success");
    assert.equal(notifTerkirim.length, 1);

    // 3. Signature salah ditolak 403.
    const res3 = buatRes();
    await webhookMod.default(
      {
        method: "POST",
        body: {
          order_id: "HL-fine1-100",
          status_code: "200",
          gross_amount: "5000.00",
          transaction_status: "settlement",
          signature_key: "salah",
        },
      },
      res3,
    );
    assert.equal(res3.out.statusCode, 403);
  } finally {
    if (prevSig === undefined) delete process.env.MIDTRANS_SIGNATURE_SECRET_KEY;
    else process.env.MIDTRANS_SIGNATURE_SECRET_KEY = prevSig;
    if (prevServer === undefined) delete process.env.MIDTRANS_SERVER_KEY;
    else process.env.MIDTRANS_SERVER_KEY = prevServer;
  }
});

test("handler /api/pembayaran/selesai mengembalikan halaman konfirmasi HTML HadirLab", () => {
  const selesaiMod = loadSource("backend/api/pembayaran/selesai.ts", {
    "../../lib/midtrans": midtrans,
  });

  const headers = {};
  const out = { statusCode: 0, body: "" };
  const res = {
    setHeader(k, v) {
      headers[k.toLowerCase()] = v;
    },
    status(code) {
      out.statusCode = code;
      return this;
    },
    send(body) {
      out.body = body;
      return this;
    },
    json(body) {
      out.body = body;
      return this;
    },
    end() {
      return this;
    },
  };

  selesaiMod.default(
    {
      method: "GET",
      query: { order_id: "HL-fine1-100", transaction_status: "settlement" },
    },
    res,
  );
  assert.equal(out.statusCode, 200);
  assert.match(headers["content-type"], /text\/html/);
  assert.match(out.body, /Pembayaran Diterima/);
  assert.match(out.body, /HL-fine1-100/);
  assert.match(out.body, /myapp:\/\/praktikan\/pembayaran/);
});

test("handler /api/pembayaran/buat menutup transaksi pending lama saat membuat transaksi baru", async () => {
  const docs = new Map([
    [
      "fines/s1_u1",
      {
        uid: "u1",
        sessionId: "s1",
        namaPraktikum: "Tes Denda",
        modul: "Pertemuan 1",
        nominal: 5000,
        status: "pending",
        orderIdTerakhir: "HL-s1_u1-LAMA",
      },
    ],
    [
      "users/u1",
      {
        nama: "Ganjar",
        email: "ganjar@gmail.com",
      },
    ],
    [
      "payments/HL-s1_u1-LAMA",
      {
        orderId: "HL-s1_u1-LAMA",
        fineId: "s1_u1",
        uid: "u1",
        nominal: 5000,
        status: "pending",
      },
    ],
  ]);
  const orderDibatalkan = [];

  const mockDb = {
    doc: (path) => ({
      path,
      get: async () => ({
        exists: docs.has(path),
        data: () => docs.get(path),
      }),
    }),
    collection: (nama) => ({
      where: (field, _op, nilai) => ({
        get: async () => ({
          docs: Array.from(docs.entries())
            .filter(([path, data]) => path.startsWith(`${nama}/`) && data[field] === nilai)
            .map(([path, data]) => ({
              id: path.slice(nama.length + 1),
              ref: { path },
              data: () => data,
            })),
        }),
      }),
    }),
    batch: () => {
      const ops = [];
      return {
        update: (ref, patch) => ops.push(() => docs.set(ref.path, { ...(docs.get(ref.path) ?? {}), ...patch })),
        set: (ref, data) => ops.push(() => docs.set(ref.path, data)),
        commit: async () => {
          for (const op of ops) op();
        },
      };
    },
  };

  const buatMod = loadSource("backend/api/pembayaran/buat.ts", {
    "firebase-admin/firestore": { FieldValue: { serverTimestamp: () => "SERVER_TS" } },
    "../../lib/firebaseAdmin": {
      ambilDb: () => mockDb,
      verifikasiBearerToken: async () => ({ uid: "u1", email: "ganjar@gmail.com" }),
    },
    "../../lib/keterlambatan": keterlambatanServer,
    "../../lib/midtrans": {
      ...midtrans,
      buatOrderIdMidtrans: () => "HL-s1_u1-BARU",
      buatTransaksiSnapMidtrans: async () => ({
        token: "tok-baru",
        redirectUrl: "https://app.sandbox.midtrans.com/snap/v4/redirection/tok-baru",
      }),
      batalkanTransaksiMidtrans: async (id) => {
        orderDibatalkan.push(id);
        return true;
      },
    },
  });

  const out = { statusCode: 0, body: null };
  const res = {
    status(code) {
      out.statusCode = code;
      return this;
    },
    json(body) {
      out.body = body;
      return this;
    },
    end() {
      return this;
    },
  };

  await buatMod.default(
    {
      method: "POST",
      headers: { "x-forwarded-host": "hadirlab-backend.vercel.app" },
      body: { fineId: "s1_u1" },
    },
    res,
  );

  assert.equal(out.statusCode, 200);
  assert.equal(out.body.orderId, "HL-s1_u1-BARU");
  assert.equal(docs.get("payments/HL-s1_u1-LAMA").status, "failed");
  assert.equal(docs.get("payments/HL-s1_u1-LAMA").midtransStatus, "cancel");
  assert.equal(docs.get("payments/HL-s1_u1-BARU").status, "pending");
  assert.equal(docs.get("fines/s1_u1").orderIdTerakhir, "HL-s1_u1-BARU");
  assert.deepEqual(orderDibatalkan, ["HL-s1_u1-LAMA"]);
});
