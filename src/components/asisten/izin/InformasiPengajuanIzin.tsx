// src/components/asisten/izin/InformasiPengajuanIzin.tsx
// Kumpulan komponen tampilan detail pengajuan izin bagi asisten: badge status,
// identitas praktikan & sesi, serta alasan berikut ringkasan analisis AI.
// Dipakai pada layar `app/asisten/izin/*`, membaca koleksi Firestore `users` dan
// `sessions` via `useReferensiIzinAsisten`, dan merender `HasilAnalisisIzin.tsx`.
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { useReferensiIzinAsisten } from "../../../hooks/useReferensiIzinAsisten";
import type { PengajuanIzin, StatusIzin } from "../../../types";
import { LABEL_STATUS_IZIN, ringkasIdIzin, teksIzin } from "../../../utils/izinAsisten";
import { HasilAnalisisIzin } from "../../izin/HasilAnalisisIzin";
import { warna } from "../../../theme";

// Menampilkan badge berwarna sesuai status pengajuan izin (pending/approved/rejected).
export function StatusPengajuanIzin({ status }: { status: StatusIzin }) {
  return <View style={[styles.badge, styles[status]]}><Text style={styles.badgeText}>{LABEL_STATUS_IZIN[status]}</Text></View>;
}

// Memuat dan menampilkan identitas praktikan (koleksi `users`) serta sesi (koleksi `sessions`).
export function IdentitasPengajuanIzin({ asistenUid, pengajuan }: { asistenUid: string; pengajuan: PengajuanIzin }) {
  const profil = useReferensiIzinAsisten(asistenUid, "users", pengajuan.uid);
  const sesi = useReferensiIzinAsisten(asistenUid, "sessions", pengajuan.sessionId);
  return (
    <View style={styles.section}>
      <Text style={styles.title}>{teksIzin(profil.data?.nama, profil.loading ? "Memuat praktikan..." : "Profil tidak tersedia")}</Text>
      <Text selectable style={styles.muted}>NIM: {teksIzin(profil.data?.nim, "Belum tersedia")} · UID: {ringkasIdIzin(pengajuan.uid)}</Text>
      <Text style={styles.heading}>{teksIzin(sesi.data?.namaPraktikum, sesi.loading ? "Memuat sesi..." : "Sesi tidak tersedia")}</Text>
      {sesi.data ? <Text style={styles.muted}>teksWaktuSesi(sesi.data) · {teksIzin(sesi.data.waktu, "Jadwal belum tersedia")}</Text> : null}
      <Text selectable style={styles.muted}>ID sesi: {ringkasIdIzin(pengajuan.sessionId)}</Text>
      {profil.error || sesi.error ? (
        <View>
          <Text accessibilityRole="alert" style={styles.warning}>Informasi praktikan/sesi belum dapat dimuat. {profil.error ?? sesi.error}</Text>
          {/* Memuat ulang data referensi profil praktikan dan sesi dari Firestore */}
          <TouchableOpacity accessibilityRole="button" style={styles.retry} onPress={() => { profil.cobaLagi(); sesi.cobaLagi(); }}>
            <Text style={styles.link}>Coba lagi informasi</Text>
          </TouchableOpacity>
        </View>
      ) : null}
      {!profil.loading && !profil.error && !profil.data ? <Text style={styles.warning}>Profil praktikan tidak ditemukan. Cocokkan UID sebelum memutuskan.</Text> : null}
      {!sesi.loading && !sesi.error && !sesi.data ? <Text style={styles.warning}>Sesi tidak ditemukan. Periksa pengajuan ini dengan pengelola kelas.</Text> : null}
    </View>
  );
}

// Menampilkan teks alasan ketidakhadiran praktikan beserta kartu HasilAnalisisIzin.
export function AlasanPengajuanIzin({ pengajuan, ringkas = false }: { pengajuan: PengajuanIzin; ringkas?: boolean }) {
  return (
    <View style={styles.section}>
      <Text style={styles.heading}>Alasan ketidakhadiran</Text>
      <Text selectable={!ringkas} numberOfLines={ringkas ? 3 : undefined} style={styles.reason}>{pengajuan.alasan}</Text>
      <HasilAnalisisIzin pengajuan={pengajuan} />
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: 8 },
  title: { color: warna.teks, fontSize: 19, lineHeight: 28, fontWeight: "700" },
  heading: { color: warna.teksIsi, fontSize: 14, lineHeight: 22, fontWeight: "700" },
  reason: { color: warna.teksIsi, fontSize: 15, lineHeight: 25 },
  muted: { color: warna.teksRedup, fontSize: 13, lineHeight: 21 },
  badge: { alignSelf: "flex-start", paddingVertical: 5, paddingHorizontal: 12, borderRadius: 12 },
  badgeText: { color: warna.teks, fontSize: 13, lineHeight: 20, fontWeight: "600" },
  pending: { backgroundColor: warna.peringatanLatar },
  approved: { backgroundColor: warna.suksesLatar },
  rejected: { backgroundColor: warna.errorLatar },
  warning: { color: warna.peringatanTeks, fontSize: 13, lineHeight: 21 },
  retry: { minHeight: 48, justifyContent: "center", alignSelf: "flex-start" },
  link: { color: warna.utama, fontSize: 14, fontWeight: "600" },
});