/**
 * Layar tab Profil Asisten (`/asisten/profil`): menampilkan informasi akun asisten yang sedang masuk
 * beserta aksi keluar (logout) dan pengaturan notifikasi melalui komponen bersama `LayarProfil`.
 * Dipanggil dari tab bar `src/app/asisten/_layout.tsx` dan saat keluar mengarah ke `/` (login).
 */
import { LayarProfil } from "../../components/shared/LayarProfil";

// Wrapper layar profil khusus segmen rute asisten
export default function ProfilAsistenScreen() {
  return <LayarProfil />;
}