import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { Line } from "../components/Line";
import { Section } from "../components/Section";
import { INVOICE_STATUS, METHOD, REQUEST_STATUS } from "../constants/labels";
import { fetchResumen } from "../services/api";
import { s } from "../theme/styles";
import type { Resumen } from "../types/resumen";
import { date, firstName, money, period } from "../utils/format";

export function HomeScreen({ token, onSignOut }: { token: string; onSignOut: () => void }) {
  const [data, setData] = useState<Resumen | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    setRefreshing(true);
    try {
      const res = await fetchResumen(token);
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
        <Text style={s.title}>Hola {firstName(data.contactName)}</Text>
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
