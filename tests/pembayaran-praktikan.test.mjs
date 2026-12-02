// node --test tests/pembayaran-praktikan.test.mjs
// Uji SRS-22 & SRS-23: utilitas pembayaran, hook real-time fines/payments,
// komponen KartuTagihan, serta layar denda, detail Midtrans, dan riwayat pembayaran.
import assert from "node:assert/strict";
import test from "node:test";
import { loadSource } from "./helpers/load-source.mjs";

const jsx = (type, props) => ({ type, props: props ?? {} });
const native = {
  ActivityIndicator: "ActivityIndicator",
  FlatList: "FlatList",
  ScrollView: "ScrollView",
  StyleSheet: { create: (styles) => styles },
  Text: "Text",
  TouchableOpacity: "TouchableOpacity",
  View: "View",
};
const theme = loadSource("src/theme.ts");
const dendaLib = loadSource("src/lib/denda.ts");
const util = loadSource("src/utils/pembayaranPraktikan.ts");

function nodesOf(node, acc = []) {
  if (!node || typeof node !== "object") return acc;
  if (Array.isArray(node)) {
    node.forEach((child) => nodesOf(child, acc));
    return acc;
  }
  acc.push(node);
  if (node.props) {
    Object.values(node.props).forEach((value) => {
      if (value && typeof value === "object") nodesOf(value, acc);
    });
  }
  return acc;
}

function textOf(node) {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (!node || typeof node !== "object") return "";
  if (Array.isArray(node)) return node.map(textOf).join(" ");
  return textOf(node.props?.children);
}

const sampleTagihanPending = {
  id: "sesi-1_uid-a",
  uid: "uid-a",
  sessionId: "sesi-1",
  classId: "kelas-a",
  labId: "lab-a",
  attendancePath: "sessions/sesi-1/attendance/uid-a",
  namaPraktikan: "Farhan",
  nim: "24060124140001",
  namaPraktikum: "Pemrograman Web",
  modul: "Modul 3",
  nominal: 5000,
  terlambatMenit: 7,
  status: "pending",
  orderIdTerakhir: "HL-sesi1_uida-100",
  dibuatPada: new Date(2026, 10, 27, 8, 22),
  diperbaruiPada: new Date(2026, 10, 27, 8, 25),
  dibayarPada: null,
};

const sampleTagihanLunas = {
  ...sampleTagihanPending,
  id: "sesi-2_uid-a",
  sessionId: "sesi-2",
  namaPraktikum: "Struktur Data",
  modul: "Modul 1",
  nominal: 10000,
  terlambatMenit: 12,
  status: "success",
  orderIdTerakhir: "HL-sesi2_uida-200",
  dibuatPada: new Date(2026, 10, 28, 9, 30),
  dibayarPada: new Date(2026, 10, 28, 10, 5),
};

const samplePembayaranPending = {
  orderId: "HL-sesi1_uida-100",
  fineId: "sesi-1_uid-a",
  uid: "uid-a",
  sessionId: "sesi-1",
  namaPraktikum: "Pemrograman Web",
  modul: "Modul 3",
  nominal: 5000,
  status: "pending",
  metodePembayaran: "qris",
  snapToken: "tok-100",
  redirectUrl: "https://app.sandbox.midtrans.com/snap/v2/vtweb/tok-100",
  midtransTransactionId: null,
  midtransStatus: "pending",
  dibuatPada: new Date(2026, 10, 27, 8, 25),
  diperbaruiPada: new Date(2026, 10, 27, 8, 25),
  waktuTransaksi: "2026-11-27 08:25:00",
};

const samplePembayaranSukses = {
  orderId: "HL-sesi2_uida-200",
  fineId: "sesi-2_uid-a",
  uid: "uid-a",
  sessionId: "sesi-2",
  namaPraktikum: "Struktur Data",
  modul: "Modul 1",
  nominal: 10000,
  status: "success",
  metodePembayaran: "bank_transfer",
  snapToken: "tok-200",
  redirectUrl: "https://app.sandbox.midtrans.com/snap/v2/vtweb/tok-200",
  midtransTransactionId: "tx-mid-200",
  midtransStatus: "settlement",
  dibuatPada: new Date(2026, 10, 28, 10, 0),
  diperbaruiPada: new Date(2026, 10, 28, 10, 5),
  waktuTransaksi: "2026-11-28 10:05:00",
};

test("SRS-22/23: utilitas pembayaran memformat waktu Midtrans, metode, urutan, ringkasan, dan validasi URL https", () => {
  assert.equal(util.formatWaktuPembayaran("2026-11-27 08:25:00"), "27 Nov 2026, 08:25");
  assert.equal(util.formatTanggalTagihan({ toDate: () => new Date(2026, 10, 27, 8, 22) }), "27 Nov 2026");
  assert.equal(util.formatWaktuPembayaran(null, "Menunggu"), "Menunggu");

  assert.equal(util.formatMetodePembayaran("qris"), "QRIS");
  assert.equal(util.formatMetodePembayaran("bank_transfer"), "Transfer Bank (VA)");
  assert.equal(util.formatMetodePembayaran(null), "Belum dipilih");

  assert.equal(
    util.formatOrderIdRingkas("HL-PTGVHF0c0HEZTcivn1ML_9uz-1796120570479"),
    "HL-PTGV…570479",
  );
  assert.equal(util.formatOrderIdRingkas("HL-12345"), "HL-12345");
  assert.equal(util.formatOrderIdRingkas(null), "-");

  assert.equal(util.infoStatusTagihan("pending").bisaBayar, true);
  assert.equal(util.infoStatusTagihan("failed").bisaBayar, true);
  assert.equal(util.infoStatusTagihan("success").bisaBayar, false);

  const terurutTagihan = util.urutkanTagihan([sampleTagihanLunas, sampleTagihanPending]);
  assert.deepEqual(terurutTagihan.map((t) => t.id), ["sesi-1_uid-a", "sesi-2_uid-a"]);

  const terurutBayar = util.urutkanPembayaran([samplePembayaranPending, samplePembayaranSukses]);
  assert.deepEqual(terurutBayar.map((p) => p.orderId), ["HL-sesi2_uida-200", "HL-sesi1_uida-100"]);

  const ringkasF = util.ringkasTagihan([sampleTagihanPending, sampleTagihanLunas]);
  assert.equal(ringkasF.jumlahBelumLunas, 1);
  assert.equal(ringkasF.totalNominalBelumLunas, 5000);
  assert.equal(ringkasF.jumlahLunas, 1);
  assert.equal(ringkasF.totalNominalLunas, 10000);

  const ringkasP = util.ringkasPembayaran([samplePembayaranPending, samplePembayaranSukses]);
  assert.equal(ringkasP.totalTransaksi, 2);
  assert.equal(ringkasP.jumlahBerhasil, 1);
  assert.equal(ringkasP.jumlahMenunggu, 1);
  assert.equal(ringkasP.totalDibayar, 10000);

  assert.equal(
    util.urlPembayaranAman("https://app.sandbox.midtrans.com/snap/v2/vtweb/tok"),
    "https://app.sandbox.midtrans.com/snap/v2/vtweb/tok",
  );
  assert.equal(util.urlPembayaranAman("http://tidak-aman.example.com"), null);
  assert.equal(util.urlPembayaranAman("javascript:alert(1)"), null);
  assert.equal(util.urlPembayaranAman(""), null);
});

test("SRS-22/23: langgananTagihanPraktikan membatasi query ke UID sendiri, memperbarui status real-time, dan menangani error/unmount", () => {
  const queries = [];
  const listeners = [];
  let unsubscribed = 0;

  const hookMod = loadSource("src/hooks/useTagihanPraktikan.ts", {
    react: {
      useCallback: (fn) => fn,
      useEffect: () => {},
      useMemo: (fn) => fn(),
      useState: (init) => [typeof init === "function" ? init() : init, () => {}],
    },
    "@react-native-firebase/firestore": {
      collection: (_db, name) => ({ collectionName: name }),
      where: (field, op, value) => ({ field, op, value }),
      query: (col, filter) => ({ col, filter }),
      onSnapshot: (q, _opts, onNext, onError) => {
        queries.push(q);
        const entry = { q, onNext, onError };
        listeners.push(entry);
        return () => {
          unsubscribed += 1;
        };
      },
    },
    "../lib/firebase": { db: {} },
    "../lib/errors": { pesanError: (e) => (e instanceof Error ? e.message : String(e)) },
    "../utils/pembayaranPraktikan": util,
  });

  // Tanpa UID: tidak membuka listener Firestore
  const statesTanpaUid = [];
  hookMod.langgananTagihanPraktikan(undefined, (d) => statesTanpaUid.push(d));
  assert.equal(queries.length, 0);
  assert.equal(statesTanpaUid[0].loading, false);

  // Dengan UID: query fines & payments hanya untuk uid-a
  const states = [];
  const stop = hookMod.langgananTagihanPraktikan("uid-a", (d) => states.push(d));
  assert.equal(queries.length, 2);
  assert.deepEqual(
    queries.map((q) => [q.col.collectionName, q.filter.field, q.filter.value]),
    [
      ["fines", "uid", "uid-a"],
      ["payments", "uid", "uid-a"],
    ],
  );
  assert.equal(states[0].loading, true);

  // Snapshot fines & payments masuk -> loading selesai
  listeners[0].onNext({
    docs: [{ id: sampleTagihanPending.id, data: () => sampleTagihanPending }],
    metadata: { fromCache: true },
  });
  assert.equal(states.at(-1).loading, true); // masih menunggu payments

  listeners[1].onNext({
    docs: [{ id: samplePembayaranPending.orderId, data: () => samplePembayaranPending }],
    metadata: { fromCache: false },
  });
  assert.equal(states.at(-1).loading, false);
  assert.equal(states.at(-1).dariCache, true);
  assert.equal(states.at(-1).tagihan[0].status, "pending");

  // Update real-time setelah webhook Midtrans mengubah status menjadi success
  listeners[0].onNext({
    docs: [{ id: sampleTagihanPending.id, data: () => ({ ...sampleTagihanPending, status: "success" }) }],
    metadata: { fromCache: false },
  });
  assert.equal(states.at(-1).tagihan[0].status, "success");
  assert.equal(states.at(-1).dariCache, false);

  // Unmount membersihkan kedua listener dan mengabaikan callback terlambat
  const countBeforeStop = states.length;
  stop();
  assert.equal(unsubscribed, 2);
  listeners[0].onNext({ docs: [], metadata: { fromCache: false } });
  assert.equal(states.length, countBeforeStop);

  // Error membersihkan data lama dan menghentikan listener
  const errorStates = [];
  hookMod.langgananTagihanPraktikan("uid-b", (d) => errorStates.push(d));
  listeners[2].onError(new Error("Koneksi terputus"));
  assert.equal(errorStates.at(-1).error, "Koneksi terputus");
  assert.deepEqual(errorStates.at(-1).tagihan, []);
  assert.deepEqual(errorStates.at(-1).pembayaran, []);
});

test("KartuTagihanDenda dan KartuRiwayatPembayaran menampilkan info lengkap & menyembunyikan tombol Bayar saat lunas", () => {
  const kartuMod = loadSource("src/components/praktikan/KartuTagihan.tsx", {
    "react/jsx-runtime": { jsx, jsxs: jsx },
    "react-native": native,
    "expo-router": { Link: "Link" },
    "../../theme": theme,
    "../../lib/denda": dendaLib,
    "../../utils/pembayaranPraktikan": util,
  });

  const pendingTree = kartuMod.KartuTagihanDenda({
    tagihan: sampleTagihanPending,
    onBayar: () => {},
  });
  const pendingText = textOf(pendingTree);
  assert.match(pendingText, /Pemrograman Web/);
  assert.match(pendingText, /Rp5\.000/);
  assert.match(pendingText, /7 menit/);
  assert.match(pendingText, /Lanjutkan bayar/);

  const lunasTree = kartuMod.KartuTagihanDenda({
    tagihan: sampleTagihanLunas,
    onBayar: () => {},
  });
  const lunasText = textOf(lunasTree);
  assert.match(lunasText, /Lunas/);
  assert.equal(lunasText.includes("Bayar"), false);

  const riwayatTree = kartuMod.KartuRiwayatPembayaran({
    transaksi: samplePembayaranSukses,
    tanggalTagihan: sampleTagihanLunas.dibuatPada,
  });
  const riwayatText = textOf(riwayatTree);
  assert.match(riwayatText, /Struktur Data · Modul 1/);
  assert.match(riwayatText, /Rp10\.000/);
  assert.match(riwayatText, /28 Nov 2026/);
  assert.match(riwayatText, /Transfer Bank \(VA\)/);
  assert.match(riwayatText, /Berhasil/);
});

test("Layar denda, detail denda, dan riwayat pembayaran dibatasi praktikan serta menolak tagihan asing", () => {
  const kartuMod = loadSource("src/components/praktikan/KartuTagihan.tsx", {
    "react/jsx-runtime": { jsx, jsxs: jsx },
    "react-native": native,
    "expo-router": { Link: "Link" },
    "../../theme": theme,
    "../../lib/denda": dendaLib,
    "../../utils/pembayaranPraktikan": util,
  });

  const baseMocks = ({ role = "PRAKTIKAN", user = { uid: "uid-a" }, fineId = "sesi-1_uid-a", hookState = {} } = {}) => {
    const requestedUids = [];
    const defaultHook = {
      tagihan: [sampleTagihanPending, sampleTagihanLunas],
      pembayaran: [samplePembayaranSukses, samplePembayaranPending],
      mapTagihan: new Map([
        [sampleTagihanPending.id, sampleTagihanPending],
        [sampleTagihanLunas.id, sampleTagihanLunas],
      ]),
      mapPembayaranPerTagihan: new Map([
        [sampleTagihanPending.id, [samplePembayaranPending]],
        [sampleTagihanLunas.id, [samplePembayaranSukses]],
      ]),
      loading: false,
      error: null,
      dariCache: false,
      cobaLagi: () => {},
      ...hookState,
    };
    const common = {
      "react/jsx-runtime": { jsx, jsxs: jsx, Fragment: "Fragment" },
      react: {
        useEffect: () => {},
        useMemo: (fn) => fn(),
        useRef: (v) => ({ current: v }),
        useState: (v) => [typeof v === "function" ? v() : v, () => {}],
      },
      "react-native": native,
      "react-native-safe-area-context": { SafeAreaView: "SafeAreaView" },
      "expo-router": {
        Link: "Link",
        useLocalSearchParams: () => ({ fineId }),
      },
      "expo-web-browser": { openBrowserAsync: async () => ({ type: "opened" }) },
    };
    return {
      requestedUids,
      mocksDenda: {
        ...common,
        "../../../theme": theme,
        "../../../lib/denda": dendaLib,
        "../../../lib/errors": { pesanError: (e) => String(e) },
        "../../../lib/pembayaran": { buatTransaksiDenda: async () => ({ orderId: "o1", snapToken: "t1", redirectUrl: "https://app.sandbox.midtrans.com/snap/v2/vtweb/t1", status: "pending" }) },
        "../../../utils/pembayaranPraktikan": util,
        "../../../components/praktikan/KartuTagihan": kartuMod,
        "../../../components/shared/StatusLayar": { Empty: "Empty", ErrorBanner: "ErrorBanner", Loading: "Loading" },
        "../../../context/AuthContext": { useAuth: () => ({ user, role, loading: false }) },
        "../../../hooks/useTagihanPraktikan": {
          useTagihanPraktikan: (uid) => {
            requestedUids.push(uid);
            return defaultHook;
          },
        },
      },
      mocksPembayaran: {
        ...common,
        "../../theme": theme,
        "../../lib/denda": dendaLib,
        "../../utils/pembayaranPraktikan": util,
        "../../components/praktikan/KartuTagihan": kartuMod,
        "../../components/shared/StatusLayar": { Empty: "Empty", ErrorBanner: "ErrorBanner", Loading: "Loading" },
        "../../context/AuthContext": { useAuth: () => ({ user, role, loading: false }) },
        "../../hooks/useTagihanPraktikan": {
          useTagihanPraktikan: (uid) => {
            requestedUids.push(uid);
            return defaultHook;
          },
        },
      },
    };
  };

  // Non-praktikan tidak boleh mengakses daftar denda atau riwayat pembayaran
  for (const role of ["ASISTEN", "ASLAB"]) {
    const ctx = baseMocks({ role });
    const dendaScreen = loadSource("src/app/praktikan/denda/index.tsx", ctx.mocksDenda);
    const treeDenda = dendaScreen.default();
    assert.equal(ctx.requestedUids[0], undefined);
    assert.equal(nodesOf(treeDenda).some((n) => n.type === "FlatList"), false);

    const bayarScreen = loadSource("src/app/praktikan/pembayaran.tsx", ctx.mocksPembayaran);
    const treeBayar = bayarScreen.default();
    assert.equal(nodesOf(treeBayar).some((n) => n.type === "FlatList"), false);
  }

  // Detail denda: ID asing tidak menampilkan rincian atau tombol Midtrans
  const ctxAsing = baseMocks({ fineId: "tagihan-orang-lain" });
  const detailAsing = loadSource("src/app/praktikan/denda/[fineId].tsx", ctxAsing.mocksDenda).default();
  assert.ok(nodesOf(detailAsing).find((n) => n.type === "Empty"));
  assert.equal(textOf(detailAsing).includes("Bayar via Midtrans"), false);

  // Detail denda valid (pending dengan order tertunda): tampil tombol lanjutkan + buat transaksi baru
  const ctxPending = baseMocks({ fineId: "sesi-1_uid-a" });
  const detailPending = loadSource("src/app/praktikan/denda/[fineId].tsx", ctxPending.mocksDenda).default();
  assert.match(textOf(detailPending), /Lanjutkan pembayaran Midtrans/);
  assert.match(textOf(detailPending), /Buat transaksi baru/);
  assert.match(textOf(detailPending), /Denda tidak mempengaruhi status kehadiran/);

  // Detail denda lunas: tidak menampilkan tombol bayar, tampil status lunas
  const ctxLunas = baseMocks({ fineId: "sesi-2_uid-a" });
  const detailLunas = loadSource("src/app/praktikan/denda/[fineId].tsx", ctxLunas.mocksDenda).default();
  assert.match(textOf(detailLunas), /Tagihan sudah lunas/);
  assert.equal(textOf(detailLunas).includes("Bayar via Midtrans"), false);

  // Riwayat pembayaran praktikan: FlatList memuat transaksi dan meneruskan tanggalTagihan dari fines
  const ctxRiwayat = baseMocks();
  const treeRiwayat = loadSource("src/app/praktikan/pembayaran.tsx", ctxRiwayat.mocksPembayaran).default();
  const flatList = nodesOf(treeRiwayat).find((n) => n.type === "FlatList");
  assert.equal(flatList.props.data.length, 2);
  const firstCard = flatList.props.renderItem({ item: flatList.props.data[0] });
  assert.equal(firstCard.props.tanggalTagihan, sampleTagihanLunas.dibuatPada);
});
