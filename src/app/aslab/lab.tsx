import { Redirect } from "expo-router";
import { useAuth } from "../../context/AuthContext";
import KelolaLabAslab from "../asisten/lab";

export default function LabAslabScreen() {
  const { role, loading } = useAuth();
  if (loading) return null;
  if (role !== "ASLAB") return <Redirect href="/pilih-peran" />;
  return <KelolaLabAslab />;
}
