// src/hooks/useWajibAsisten.ts
// Peran: Hook guard defensif untuk memastikan layar/aksi hanya diakses pengguna berperan `ASISTEN`.
// Alur: Membaca status autentikasi & peran dari `AuthContext` (`useAuth`), lalu dipakai layar sisi asisten
// (`src/app/(asisten)/*`) untuk menentukan apakah konten boleh dirender atau harus diarahkan keluar.
import { useAuth } from "../context/AuthContext";

/** Mengembalikan status `loading`, bendera `boleh` (true jika sudah login sebagai ASISTEN), dan profil `user`. */
export function useWajibAsisten() {
  const { user, role, loading } = useAuth();
  return {
    loading,
    boleh: Boolean(!loading && user && role === "ASISTEN"),
    user,
  };
}
