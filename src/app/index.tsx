/*
 * Layar entry point rute awal (`/`) Expo Router.
 * Membaca status autentikasi dari AuthContext (`src/context/AuthContext.tsx`), menampilkan loading,
 * lalu mengalihkan pengguna ke beranda `/asisten`, `/praktikan`, atau ke halaman `./login`.
 */
import { Redirect } from "expo-router";
import { Loading } from "../components/shared/StatusLayar";
import { useAuth } from "../context/AuthContext";
import { SafeAreaView } from "react-native-safe-area-context";

// Menentukan pengalihan awal berdasarkan ketersediaan sesi pengguna dan peran akun.
export default function IndexScreen() {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <SafeAreaView style={{ flex: 1 }}>
        <Loading label="Memuat..." />
      </SafeAreaView>
    );
  }

  // Arahkan pengguna terautentikasi ke beranda perannya, atau ke layar login jika belum masuk.
  return <Redirect href={user ? (user.role === "ASISTEN" ? "/asisten" : "/praktikan") : "./login"} />;
}
