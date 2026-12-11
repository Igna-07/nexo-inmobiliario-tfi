import { useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import { login } from "../services/api";
import { s } from "../theme/styles";

export function LoginScreen({ onSignIn }: { onSignIn: (token: string) => void }) {
  const [document, setDocument] = useState("");
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await login(document, pin);
      const body = await res.json();
      if (!res.ok) setError(body.error ?? "No se pudo ingresar.");
      else onSignIn(body.token);
    } catch {
      setError("Sin conexion con el servidor.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={s.login}>
      <Text style={s.brand}>Nexo Inmobiliario</Text>
      <Text style={s.muted}>Ingresa con tu documento y el PIN que te dio la inmobiliaria.</Text>
      <TextInput
        style={s.input}
        placeholder="Documento"
        keyboardType="number-pad"
        value={document}
        onChangeText={setDocument}
      />
      <TextInput
        style={s.input}
        placeholder="PIN (6 digitos)"
        keyboardType="number-pad"
        secureTextEntry
        maxLength={6}
        value={pin}
        onChangeText={setPin}
      />
      {error ? <Text style={s.error}>{error}</Text> : null}
      <Pressable style={[s.button, busy && { opacity: 0.6 }]} onPress={submit} disabled={busy}>
        <Text style={s.buttonText}>{busy ? "Ingresando..." : "Ingresar"}</Text>
      </Pressable>
    </View>
  );
}
