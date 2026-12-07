/**
 * src/components/praktikan/KartuTagihan.tsx
 *
 * Peran utama:
 * - Menyediakan 3 komponen presentasional utama fitur denda & pembayaran praktikan:
 *   1. `LencanaStatusPembayaran` (badge warna status `pending`/`success`/`failed`).
 *   2. `KartuTagihanDenda` (kartu ringkasan satu tagihan denda SRS-22 dengan tombol Rincian & Bayar).
 *   3. `KartuRiwayatPembayaran` (kartu satu transaksi pembayaran Midtrans SRS-23 dengan tautan tagihan).
 *
 * Alur terhubung:
 * - Dipakai oleh `src/app/praktikan/denda/index.tsx`, `src/app/praktikan/denda/[fineId].tsx`,
 *   dan `src/app/praktikan/pembayaran.tsx`.
 * - Tombol "Rincian" / "Lihat tagihan" menavigasi lewat `router.push` ke `/praktikan/denda/[fineId]`.
 * - Tombol "Bayar / Lanjutkan bayar / Bayar ulang" memanggil callback `onBayar(tagihan)` ke layar pemanggil
 *   (`handleBayar` di `src/app/praktikan/denda/index.tsx`).
 */
import { router, type Href } from "expo-router";
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { formatRupiah } from "../../lib/denda";
import { radius, warna } from "../../theme";
import type { StatusPembayaran, TagihanDenda, TransaksiPembayaran } from "../../types";
import {
  formatMetodePembayaran,
  formatOrderIdRingkas,
  formatTanggalTagihan,
  formatWaktuPembayaran,
  infoStatusTagihan,
  infoStatusTransaksi,
  type NadaStatusPembayaran,
} from "../../utils/pembayaranPraktikan";

// Helper pemetaan nada status (`sukses` / `error` / `peringatan`) ke pasangan warna latar & teks dari `src/theme`
function gayaBadge(nada: NadaStatusPembayaran) {
  if (nada === "sukses") {
    return { latar: warna.suksesLatar, teks: warna.suksesTeks };
  }
  if (nada === "error") {
    return { latar: warna.errorLatar, teks: warna.errorTeks };
  }
  return { latar: warna.peringatanLatar, teks: warna.peringatanTeks };
}

/**
 * Komponen lencana pil ringkas untuk menampilkan status tagihan (`fines`) atau transaksi (`payments`).
 * Menggunakan `infoStatusTransaksi` bila `jenis === "transaksi"`, atau `infoStatusTagihan` bila `jenis === "tagihan"`.
 */
export function LencanaStatusPembayaran({
  status,
  jenis = "tagihan",
}: {
  status: StatusPembayaran;
  jenis?: "tagihan" | "transaksi";
}) {
  // Pilih pemetaan label & nada sesuai konteks (tagihan denda vs riwayat transaksi Midtrans)
  const info =
    jenis === "transaksi" ? infoStatusTransaksi(status) : infoStatusTagihan(status);
  const gaya = gayaBadge(info.nada);

  return (
    <View style={[styles.badge, { backgroundColor: gaya.latar }]}>
      <Text style={[styles.badgeText, { color: gaya.teks }]}>{info.labelSingkat}</Text>
    </View>
  );
}

// Props komponen `KartuTagihanDenda`
interface KartuTagihanDendaProps {
  tagihan: TagihanDenda;
  onBayar?: (tagihan: TagihanDenda) => void;
  sedangMemproses?: boolean;
  nonaktif?: boolean;
}

/**
 * Kartu ringkasan satu tagihan denda keterlambatan (SRS-22):
 * Menampilkan nama praktikum, modul, lencana status, nominal Rupiah, menit keterlambatan, tanggal tagihan,
 * tombol navigasi "Rincian" (`/praktikan/denda/[fineId]`), serta tombol bayar kondisional (`info.bisaBayar`).
 */
export function KartuTagihanDenda({
  tagihan,
  onBayar,
  sedangMemproses = false,
  nonaktif = false,
}: KartuTagihanDendaProps) {
  // Ambil label ramah pengguna & flag `bisaBayar` (`false` jika tagihan sudah `success`/lunas)
  const info = infoStatusTagihan(tagihan.status);
  // Pastikan dokumen memiliki ID valid sebelum menampilkan tombol navigasi ke layar rincian
  const punyaId = Boolean(tagihan.id);
  // Label dinamis tombol bayar: "Bayar ulang" jika gagal, "Lanjutkan bayar" jika sudah ada order pending, atau "Bayar"
  const labelTombolBayar =
    tagihan.status === "failed"
      ? "Bayar ulang"
      : tagihan.orderIdTerakhir
        ? "Lanjutkan bayar"
        : "Bayar";

  return (
    <View style={styles.card}>
      {/* Baris atas: judul sesi praktikum + modul opsional di kiri, lencana status di kanan */}
      <View style={styles.topRow}>
        <View style={styles.titleWrap}>
          <Text style={styles.title}>{tagihan.namaPraktikum || "Praktikum"}</Text>
          {tagihan.modul ? <Text style={styles.subtitle}>{tagihan.modul}</Text> : null}
        </View>
        <LencanaStatusPembayaran status={tagihan.status} jenis="tagihan" />
      </View>

      {/* Kotak highlight nominal denda dalam format Rupiah */}
      <View style={styles.nominalBox}>
        <Text style={styles.nominalLabel}>Nominal denda</Text>
        <Text style={styles.nominalValue}>{formatRupiah(tagihan.nominal)}</Text>
      </View>

      {/* Daftar metadata ringkas keterlambatan, tanggal tagihan, dan teks status */}
      <View style={styles.metaList}>
        <View style={styles.metaRow}>
          <Text style={styles.metaLabel}>Keterlambatan</Text>
          <Text style={styles.metaValue}>
            {tagihan.terlambatMenit > 0 ? `${tagihan.terlambatMenit} menit` : "-"}
          </Text>
        </View>
        <View style={styles.metaRow}>
          <Text style={styles.metaLabel}>Tanggal tagihan</Text>
          <Text style={styles.metaValue}>{formatTanggalTagihan(tagihan.dibuatPada)}</Text>
        </View>
        <View style={styles.metaRow}>
          <Text style={styles.metaLabel}>Status</Text>
          <Text style={styles.metaValue}>{info.label}</Text>
        </View>
      </View>

      <View style={styles.actions}>
        {/* Tombol Rincian (tampil bila `tagihan.id` valid): menavigasi via `router.push` ke `/praktikan/denda/${tagihan.id}` */}
        {punyaId ? (
          <TouchableOpacity
            accessibilityRole="link"
            activeOpacity={0.85}
            onPress={() => router.push(`/praktikan/denda/${tagihan.id}` as Href)}
            style={styles.secondaryButton}
          >
            <Text style={styles.secondaryButtonText}>Rincian</Text>
          </TouchableOpacity>
        ) : null}

        {/* Tombol aksi pembayaran (otomatis tersembunyi jika `tagihan.status === "success"` karena `info.bisaBayar === false`):
            klik memanggil callback `onBayar(tagihan)` pada layar daftar denda untuk membuka Midtrans Snap */}
        {info.bisaBayar && onBayar ? (
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityState={{ disabled: nonaktif || sedangMemproses }}
            activeOpacity={0.85}
            disabled={nonaktif || sedangMemproses}
            onPress={() => onBayar(tagihan)}
            style={[
              styles.primaryButton,
              (nonaktif || sedangMemproses) && styles.buttonDisabled,
            ]}
          >
            {sedangMemproses ? (
              <View style={styles.loadingInline}>
                <ActivityIndicator size="small" color={warna.utamaTeks} />
                <Text style={styles.primaryButtonText}>Memproses...</Text>
              </View>
            ) : (
              <Text style={styles.primaryButtonText}>{labelTombolBayar}</Text>
            )}
          </TouchableOpacity>
        ) : null}
      </View>
    </View>
  );
}

// Props komponen `KartuRiwayatPembayaran`
interface KartuRiwayatPembayaranProps {
  transaksi: TransaksiPembayaran;
  tanggalTagihan?: TagihanDenda["dibuatPada"];
  tampilTautanTagihan?: boolean;
}

/**
 * Kartu satu transaksi riwayat pembayaran praktikan (SRS-23):
 * Menampilkan nama praktikum & modul, Order ID ringkas, lencana status transaksi, nominal pembayaran,
 * tanggal tagihan, waktu transaksi, metode pembayaran Midtrans, serta tombol opsional "Lihat tagihan".
 */
export function KartuRiwayatPembayaran({
  transaksi,
  tanggalTagihan,
  tampilTautanTagihan = true,
}: KartuRiwayatPembayaranProps) {
  // Memetakan status transaksi Midtrans (`pending` / `success` / `failed`) ke label & nada lencana
  const info = infoStatusTransaksi(transaksi.status);
  // Menggabungkan nama praktikum dan modul menjadi 1 judul ringkas bila modul tersedia
  const labelSesi = transaksi.modul
    ? `${transaksi.namaPraktikum || "Praktikum"} · ${transaksi.modul}`
    : transaksi.namaPraktikum || "Praktikum";

  return (
    <View style={styles.card}>
      {/* Baris atas: nama sesi + Order ID ringkas di kiri, lencana status transaksi di kanan */}
      <View style={styles.topRow}>
        <View style={styles.titleWrap}>
          <Text style={styles.title}>{labelSesi}</Text>
          <Text style={styles.orderId} numberOfLines={1}>
            ID: {formatOrderIdRingkas(transaksi.orderId)}
          </Text>
        </View>
        <LencanaStatusPembayaran status={transaksi.status} jenis="transaksi" />
      </View>

      {/* Kotak nominal pembayaran transaksi dalam format Rupiah */}
      <View style={styles.nominalBox}>
        <Text style={styles.nominalLabel}>Nominal pembayaran</Text>
        <Text style={styles.nominalValue}>{formatRupiah(transaksi.nominal)}</Text>
      </View>

      {/* Metadata transaksi: tanggal tagihan asal, waktu konfirmasi/pembaruan, metode Midtrans, dan status */}
      <View style={styles.metaList}>
        <View style={styles.metaRow}>
          <Text style={styles.metaLabel}>Tanggal tagihan</Text>
          <Text style={styles.metaValue}>
            {formatTanggalTagihan(tanggalTagihan ?? transaksi.dibuatPada)}
          </Text>
        </View>
        <View style={styles.metaRow}>
          <Text style={styles.metaLabel}>Waktu transaksi</Text>
          <Text style={styles.metaValue}>
            {formatWaktuPembayaran(
              transaksi.waktuTransaksi ?? transaksi.diperbaruiPada ?? transaksi.dibuatPada,
              "Menunggu konfirmasi",
            )}
          </Text>
        </View>
        <View style={styles.metaRow}>
          <Text style={styles.metaLabel}>Metode</Text>
          <Text style={styles.metaValue}>
            {formatMetodePembayaran(transaksi.metodePembayaran)}
          </Text>
        </View>
        <View style={styles.metaRow}>
          <Text style={styles.metaLabel}>Status</Text>
          <Text style={styles.metaValue}>{info.label}</Text>
        </View>
      </View>

      {/* Tombol Lihat tagihan (tampil pada layar `/praktikan/pembayaran`, disembunyikan di layar detail tagihan sendiri):
          klik memanggil `router.push('/praktikan/denda/${transaksi.fineId}')` */}
      {tampilTautanTagihan && transaksi.fineId ? (
        <View style={styles.actions}>
          <TouchableOpacity
            accessibilityRole="link"
            activeOpacity={0.85}
            onPress={() => router.push(`/praktikan/denda/${transaksi.fineId}` as Href)}
            style={styles.secondaryButton}
          >
            <Text style={styles.secondaryButtonText}>Lihat tagihan</Text>
          </TouchableOpacity>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    padding: 20,
    backgroundColor: warna.kartuKaca,
    borderWidth: 1,
    borderColor: warna.garis,
    borderRadius: radius.kartu,
    gap: 14,
  },
  topRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 12,
  },
  titleWrap: { flex: 1, gap: 3 },
  title: { color: warna.teks, fontSize: 18, lineHeight: 24, fontWeight: "800" },
  subtitle: { color: warna.teksRedup, fontSize: 14, lineHeight: 20 },
  orderId: { color: warna.teksRedup, fontSize: 12, lineHeight: 18 },
  badge: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: radius.pil,
  },
  badgeText: { fontSize: 12, fontWeight: "700" },
  nominalBox: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: radius.kecil,
    backgroundColor: warna.permukaanLembut,
  },
  nominalLabel: { color: warna.teksRedup, fontSize: 13, fontWeight: "600" },
  nominalValue: { color: warna.utama, fontSize: 18, fontWeight: "800" },
  metaList: { gap: 8 },
  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  metaLabel: { color: warna.teksRedup, fontSize: 13, lineHeight: 19 },
  metaValue: {
    flex: 1,
    color: warna.teks,
    fontSize: 13,
    lineHeight: 19,
    fontWeight: "700",
    textAlign: "right",
  },
  actions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginTop: 2,
  },
  primaryButton: {
    flex: 1,
    minHeight: 44,
    paddingHorizontal: 16,
    borderRadius: radius.pil,
    backgroundColor: warna.utama,
    alignItems: "center",
    justifyContent: "center",
  },
  primaryButtonText: { color: warna.utamaTeks, fontSize: 14, fontWeight: "700" },
  secondaryButton: {
    minHeight: 44,
    paddingHorizontal: 16,
    borderRadius: radius.pil,
    borderWidth: 1,
    borderColor: warna.garisKuat,
    backgroundColor: warna.kartu,
    alignItems: "center",
    justifyContent: "center",
  },
  secondaryButtonText: { color: warna.utama, fontSize: 14, fontWeight: "700" },
  buttonDisabled: { opacity: 0.6 },
  loadingInline: { flexDirection: "row", alignItems: "center", gap: 8 },
});
