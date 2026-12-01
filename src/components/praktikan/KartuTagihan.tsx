// src/components/praktikan/KartuTagihan.tsx
// Komponen kartu tagihan denda (SRS-22) dan riwayat pembayaran (SRS-23) untuk praktikan.
import { Link } from "expo-router";
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { formatRupiah } from "../../lib/denda";
import { radius, warna } from "../../theme";
import type { StatusPembayaran, TagihanDenda, TransaksiPembayaran } from "../../types";
import {
  formatMetodePembayaran,
  formatTanggalTagihan,
  formatWaktuPembayaran,
  infoStatusTagihan,
  infoStatusTransaksi,
  type NadaStatusPembayaran,
} from "../../utils/pembayaranPraktikan";

function gayaBadge(nada: NadaStatusPembayaran) {
  if (nada === "sukses") {
    return { latar: warna.suksesLatar, teks: warna.suksesTeks };
  }
  if (nada === "error") {
    return { latar: warna.errorLatar, teks: warna.errorTeks };
  }
  return { latar: warna.peringatanLatar, teks: warna.peringatanTeks };
}

export function LencanaStatusPembayaran({
  status,
  jenis = "tagihan",
}: {
  status: StatusPembayaran;
  jenis?: "tagihan" | "transaksi";
}) {
  const info =
    jenis === "transaksi" ? infoStatusTransaksi(status) : infoStatusTagihan(status);
  const gaya = gayaBadge(info.nada);

  return (
    <View style={[styles.badge, { backgroundColor: gaya.latar }]}>
      <Text style={[styles.badgeText, { color: gaya.teks }]}>{info.labelSingkat}</Text>
    </View>
  );
}

interface KartuTagihanDendaProps {
  tagihan: TagihanDenda;
  onBayar?: (tagihan: TagihanDenda) => void;
  sedangMemproses?: boolean;
  nonaktif?: boolean;
}

export function KartuTagihanDenda({
  tagihan,
  onBayar,
  sedangMemproses = false,
  nonaktif = false,
}: KartuTagihanDendaProps) {
  const info = infoStatusTagihan(tagihan.status);
  const punyaId = Boolean(tagihan.id);
  const labelTombolBayar =
    tagihan.status === "failed"
      ? "Bayar ulang"
      : tagihan.orderIdTerakhir
        ? "Lanjutkan bayar"
        : "Bayar";

  return (
    <View style={styles.card}>
      <View style={styles.topRow}>
        <View style={styles.titleWrap}>
          <Text style={styles.title}>{tagihan.namaPraktikum || "Praktikum"}</Text>
          {tagihan.modul ? <Text style={styles.subtitle}>{tagihan.modul}</Text> : null}
        </View>
        <LencanaStatusPembayaran status={tagihan.status} jenis="tagihan" />
      </View>

      <View style={styles.nominalBox}>
        <Text style={styles.nominalLabel}>Nominal denda</Text>
        <Text style={styles.nominalValue}>{formatRupiah(tagihan.nominal)}</Text>
      </View>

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
        {punyaId ? (
          <Link
            href={{ pathname: "/praktikan/denda/[fineId]", params: { fineId: tagihan.id! } }}
            asChild
          >
            <TouchableOpacity
              accessibilityRole="link"
              activeOpacity={0.85}
              style={styles.secondaryButton}
            >
              <Text style={styles.secondaryButtonText}>Rincian</Text>
            </TouchableOpacity>
          </Link>
        ) : null}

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

interface KartuRiwayatPembayaranProps {
  transaksi: TransaksiPembayaran;
  tanggalTagihan?: TagihanDenda["dibuatPada"];
  tampilTautanTagihan?: boolean;
}

export function KartuRiwayatPembayaran({
  transaksi,
  tanggalTagihan,
  tampilTautanTagihan = true,
}: KartuRiwayatPembayaranProps) {
  const info = infoStatusTransaksi(transaksi.status);
  const labelSesi = transaksi.modul
    ? `${transaksi.namaPraktikum || "Praktikum"} · ${transaksi.modul}`
    : transaksi.namaPraktikum || "Praktikum";

  return (
    <View style={styles.card}>
      <View style={styles.topRow}>
        <View style={styles.titleWrap}>
          <Text style={styles.title}>{labelSesi}</Text>
          <Text style={styles.orderId} numberOfLines={1}>
            ID: {transaksi.orderId}
          </Text>
        </View>
        <LencanaStatusPembayaran status={transaksi.status} jenis="transaksi" />
      </View>

      <View style={styles.nominalBox}>
        <Text style={styles.nominalLabel}>Nominal pembayaran</Text>
        <Text style={styles.nominalValue}>{formatRupiah(transaksi.nominal)}</Text>
      </View>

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

      {tampilTautanTagihan && transaksi.fineId ? (
        <View style={styles.actions}>
          <Link
            href={{ pathname: "/praktikan/denda/[fineId]", params: { fineId: transaksi.fineId } }}
            asChild
          >
            <TouchableOpacity
              accessibilityRole="link"
              activeOpacity={0.85}
              style={styles.secondaryButton}
            >
              <Text style={styles.secondaryButtonText}>Lihat tagihan</Text>
            </TouchableOpacity>
          </Link>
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
