/*
 * Layar profil pada tab Profil di ruang Aslab (`/aslab/profil`).
 * Merender komponen bersama `LayarProfil` (`src/components/shared/LayarProfil.tsx`) yang menampilkan
 * informasi akun kampus, aksi ganti peran ke `/pilih-peran`, serta tombol keluar sesi ke `/login`.
 */
import { LayarProfil } from "../../components/shared/LayarProfil";

// Komponen pembungkus tab Profil Aslab yang meneruskan tampilan ke LayarProfil bersama.
export default function ProfilAslabScreen() {
  return <LayarProfil />;
}
