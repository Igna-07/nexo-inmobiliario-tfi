import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, SafeAreaView } from "react-native";
import { StatusBar } from "expo-status-bar";
import { HomeScreen } from "./src/screens/HomeScreen";
import { LoginScreen } from "./src/screens/LoginScreen";
import { clearToken, getToken, saveToken } from "./src/services/session";
import { s } from "./src/theme/styles";

/**
 * App movil de inquilinos (Nexo Inmobiliario).
 *
 * Habla con el mismo servidor Next.js que el panel web:
 *   POST /api/movil/login    documento + PIN -> token
 *   GET  /api/movil/resumen  contrato, saldo, cuotas, pagos y reclamos
 *
 * El token se guarda en el almacenamiento seguro del telefono (Keychain en iOS,
 * Keystore en Android), nunca en texto plano.
 */

export default function App() {
  const [token, setToken] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    getToken().then(setToken);
  }, []);

  const signIn = async (t: string) => {
    await saveToken(t);
    setToken(t);
  };
  const signOut = useCallback(async () => {
    await clearToken();
    setToken(null);
  }, []);

  return (
    <SafeAreaView style={s.screen}>
      <StatusBar style="dark" />
      {token === undefined ? (
        <ActivityIndicator style={{ flex: 1 }} />
      ) : token ? (
        <HomeScreen token={token} onSignOut={signOut} />
      ) : (
        <LoginScreen onSignIn={signIn} />
      )}
    </SafeAreaView>
  );
}
