// src/lib/firebase.ts
// Peran: Inisialisasi tunggal instansi Firebase Auth dan Cloud Firestore native SDK untuk seluruh aplikasi.
// Alur: Diimpor oleh `AuthContext`, `src/hooks/*`, dan `src/lib/*`; konfigurasi Android dibaca otomatis
// dari `google-services.json` oleh React Native Firebase tanpa `initializeApp` manual.
import { getAuth } from "@react-native-firebase/auth";
import { getFirestore } from "@react-native-firebase/firestore";

/** Instansi Firebase Authentication bersama untuk manajemen sesi login & ID token. */
export const auth = getAuth();
/** Instansi Cloud Firestore bersama untuk akses baca/tulis real-time seluruh koleksi aplikasi. */
export const db = getFirestore();
