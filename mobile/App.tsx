import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { StatusBar } from "expo-status-bar";
import * as SecureStore from "expo-secure-store";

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

const API = process.env.EXPO_PUBLIC_API_URL ?? "http://localhost:3000";
const TOKEN_KEY = "nexo_token";

// --- Tipos (espejo de TenantPortalData en src/lib/services/portal.ts) -------

interface Resumen {
  contactName: string;
  leases: {
    id: string;
    number: string;
    propertyName: string;
    unitLabel: string;
    address: string;
    startDate: string;
    endDate: string;
    currentRentCents: number;
    adjustmentIndex: string;
    nextAdjustmentDate: string | null;
    dueDay: number;
    monthlyTotalCents: number;
  }[];
  balanceCents: number;
  overdueCents: number;
  openItems: { label: string; balanceCents: number; dueDate: string; invoiceNumber: string; isOverdue: boolean }[];
  invoices: {
    id: string;
    number: string;
    periodYear: number;
    periodMonth: number;
    dueDate: string;
    totalCents: number;
    paidCents: number;
    status: string;
  }[];
  payments: { id: string; receiptNumber: string | null; paymentDate: string; amountCents: number; method: string }[];
  requests: { id: string; number: string; title: string; status: string; openedAt: string }[];
}

// --- Formato ----------------------------------------------------------------

const money = (cents: number) =>
  new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS" }).format(cents / 100);
const date = (iso: string) => new Date(iso).toLocaleDateString("es-AR");
const period = (y: number, m: number) => `${String(m).padStart(2, "0")}/${y}`;

const INVOICE_STATUS: Record<string, string> = {
  ISSUED: "Pendiente",
  PARTIAL: "Pago parcial",
  PAID: "Pagada",
  OVERDUE: "Vencida",
  VOID: "Anulada",
  DRAFT: "Borrador",
};
const REQUEST_STATUS: Record<string, string> = {
  OPEN: "Abierto",
  ASSIGNED: "Asignado",
  IN_PROGRESS: "En curso",
  ON_HOLD: "En espera",
  RESOLVED: "Resuelto",
  CLOSED: "Cerrado",
  CANCELLED: "Cancelado",
};
const METHOD: Record<string, string> = {
  CASH: "Efectivo",
  TRANSFER: "Transferencia",
  CHECK: "Cheque",
  CARD: "Tarjeta",
  MERCADOPAGO: "Mercado Pago",
  DEBIT: "Debito",
  OTHER: "Otro",
};

// --- App --------------------------------------------------------------------

export default function App() {
  const [token, setToken] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    SecureStore.getItemAsync(TOKEN_KEY).then(setToken);
  }, []);

  const signIn = async (t: string) => {
    await SecureStore.setItemAsync(TOKEN_KEY, t);
    setToken(t);
  };
  const signOut = useCallback(async () => {
    await SecureStore.deleteItemAsync(TOKEN_KEY);
    setToken(null);
  }, []);

  return (
    <SafeAreaView style={s.screen}>
      <StatusBar style="dark" />
      {token === undefined ? (
        <ActivityIndicator style={{ flex: 1 }} />
      ) : token ? (
        <Home token={token} onSignOut={signOut} />
      ) : (
        <Login onSignIn={signIn} />
      )}
    </SafeAreaView>
  );
}

function Login({ onSignIn }: { onSignIn: (token: string) => void }) {
  const [document, setDocument] = useState("");
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`${API}/api/movil/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ document, pin }),
      });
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

function Home({ token, onSignOut }: { token: string; onSignOut: () => void }) {
  const [data, setData] = useState<Resumen | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    setRefreshing(true);
    try {
      const res = await fetch(`${API}/api/movil/resumen`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401) return onSignOut(); // sesion vencida: volver al ingreso
      const body = await res.json();
      if (!res.ok) setError(body.error ?? "Error al cargar.");
      else {
        setData(body);
        setError(null);
      }
    } catch {
      setError("Sin conexion con el servidor.");
    } finally {
      setRefreshing(false);
    }
  }, [token, onSignOut]);

  useEffect(() => {
    load();
  }, [load]);

  if (!data) {
    return error ? (
      <View style={s.login}>
        <Text style={s.error}>{error}</Text>
        <Pressable style={s.button} onPress={load}>
          <Text style={s.buttonText}>Reintentar</Text>
        </Pressable>
      </View>
    ) : (
      <ActivityIndicator style={{ flex: 1 }} />
    );
  }

  const lease = data.leases[0];
  const balanceColor = data.overdueCents > 0 ? "#b42318" : data.balanceCents <= 0 ? "#067647" : "#101828";

  return (
    <ScrollView
      contentContainerStyle={s.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={load} />}
    >
      <View style={s.row}>
        <Text style={s.title}>Hola {data.contactName.split(" ")[0]}</Text>
        <Pressable onPress={onSignOut}>
          <Text style={s.link}>Salir</Text>
        </Pressable>
      </View>
      {error ? <Text style={s.error}>{error}</Text> : null}

      <View style={[s.card, { alignItems: "center" }]}>
        <Text style={s.caps}>{data.balanceCents < 0 ? "Saldo a favor" : "Tu saldo"}</Text>
        <Text style={[s.big, { color: balanceColor }]}>
          {data.balanceCents === 0 ? "Sin deuda" : money(Math.abs(data.balanceCents))}
        </Text>
        {data.overdueCents > 0 ? (
          <Text style={s.error}>{money(data.overdueCents)} vencido</Text>
        ) : lease ? (
          <Text style={s.muted}>
            Proxima cuota: dia {lease.dueDay}, {money(lease.monthlyTotalCents)}
          </Text>
        ) : null}
      </View>

      {lease ? (
        <Section title="Mi contrato">
          <Line label="Inmueble" value={`${lease.propertyName} · ${lease.unitLabel}`} />
          <Line label="Direccion" value={lease.address} />
          <Line label="Contrato" value={lease.number} />
          <Line label="Vigencia" value={`${date(lease.startDate)} al ${date(lease.endDate)}`} />
          <Line label="Alquiler vigente" value={money(lease.currentRentCents)} />
          <Line label="Ajuste" value={lease.adjustmentIndex} />
          {lease.nextAdjustmentDate ? (
            <Line label="Proximo ajuste" value={date(lease.nextAdjustmentDate)} />
          ) : null}
        </Section>
      ) : null}

      {data.openItems.length > 0 ? (
        <Section title="Que debo">
          {data.openItems.map((it, i) => (
            <Line
              key={`${it.invoiceNumber}-${i}`}
              label={`${it.label} · vence ${date(it.dueDate)}`}
              value={money(it.balanceCents)}
              danger={it.isOverdue}
            />
          ))}
        </Section>
      ) : null}

      <Section title="Cuotas">
        {data.invoices.length === 0 ? <Text style={s.muted}>Sin cuotas.</Text> : null}
        {data.invoices.map((inv) => (
          <Line
            key={inv.id}
            label={`${period(inv.periodYear, inv.periodMonth)} · ${INVOICE_STATUS[inv.status] ?? inv.status}`}
            value={money(inv.totalCents)}
            danger={inv.status === "OVERDUE"}
          />
        ))}
      </Section>

      <Section title="Pagos">
        {data.payments.length === 0 ? <Text style={s.muted}>Sin pagos registrados.</Text> : null}
        {data.payments.map((p) => (
          <Line
            key={p.id}
            label={`${date(p.paymentDate)} · ${METHOD[p.method] ?? p.method}${p.receiptNumber ? ` · ${p.receiptNumber}` : ""}`}
            value={money(p.amountCents)}
          />
        ))}
      </Section>

      {data.requests.length > 0 ? (
        <Section title="Mis reclamos">
          {data.requests.map((r) => (
            <Line key={r.id} label={`${r.number} · ${r.title}`} value={REQUEST_STATUS[r.status] ?? r.status} />
          ))}
        </Section>
      ) : null}
    </ScrollView>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={s.card}>
      <Text style={s.sectionTitle}>{title}</Text>
      {children}
    </View>
  );
}

function Line({ label, value, danger }: { label: string; value: string; danger?: boolean }) {
  return (
    <View style={s.line}>
      <Text style={[s.lineLabel, danger && { color: "#b42318" }]}>{label}</Text>
      <Text style={[s.lineValue, danger && { color: "#b42318" }]}>{value}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#f6f5f2" },
  login: { flex: 1, justifyContent: "center", padding: 24, gap: 12 },
  brand: { fontSize: 28, fontWeight: "700", color: "#101828" },
  content: { padding: 16, gap: 12, paddingTop: 40 },
  row: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  title: { fontSize: 24, fontWeight: "700", color: "#101828" },
  card: { backgroundColor: "#fff", borderRadius: 12, padding: 16, gap: 8 },
  caps: { fontSize: 12, letterSpacing: 1, textTransform: "uppercase", color: "#667085" },
  big: { fontSize: 36, fontWeight: "700" },
  sectionTitle: { fontSize: 16, fontWeight: "600", color: "#101828", marginBottom: 4 },
  line: { flexDirection: "row", justifyContent: "space-between", gap: 12, paddingVertical: 4 },
  lineLabel: { flex: 1, color: "#475467" },
  lineValue: { fontWeight: "600", color: "#101828" },
  muted: { color: "#667085" },
  error: { color: "#b42318" },
  link: { color: "#1d4ed8", fontWeight: "600" },
  input: {
    backgroundColor: "#fff",
    borderWidth: 1,
    borderColor: "#d0d5dd",
    borderRadius: 8,
    padding: 12,
    fontSize: 16,
  },
  button: { backgroundColor: "#101828", borderRadius: 8, padding: 14, alignItems: "center" },
  buttonText: { color: "#fff", fontWeight: "600", fontSize: 16 },
});
