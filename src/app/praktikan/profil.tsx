/**
 * Layar tab Profil Praktikan (`/praktikan/profil`): menampilkan detail akun praktikan yang masuk,
 * status notifikasi, serta aksi keluar melalui komponen bersama `LayarProfil`.
 * Dipanggil dari tab bar `src/app/praktikan/_layout.tsx` dan saat keluar mengarah ke `/` (login).
 */
import { LayarProfil } from "../../components/shared/LayarProfil";

// Wrapper layar profil khusus segmen rute praktikan
export default function ProfilPraktikanScreen() {
  return <LayarProfil />;
}