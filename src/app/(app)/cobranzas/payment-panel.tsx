"use client";

import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";
import {
  Alert,
  Button,
  Card,
  CardBody,
  CardHeader,
  Field,
  Input,
  Money,
  Select,
} from "@/frontend/components/ui";
import { PAYMENT_METHODS, PAYMENT_METHOD_LABELS } from "@/shared/domain/enums";
import { formatMoney } from "@/shared/utils/money";
import { registerPaymentAction, type ActionState } from "@/backend/actions/cobranzas";

interface LeaseOption {
  id: string;
  label: string;
  balanceCents: number;
}

/**
 * Registro de un cobro.
 *
 * No pide imputacion: el motor la resuelve solo, en cascada por antiguedad y
 * prioridad de concepto. Pedirle al operador que decida a que renglon va cada
 * peso seria trasladarle una decision que el sistema puede tomar mejor y
 * siempre igual. La imputacion manual existe en el servicio para los casos
 * excepcionales, y se expondra cuando haga falta.
 */
export function PaymentPanel({
  leases,
  preselectedLeaseId,
  defaultDate,
}: {
  leases: LeaseOption[];
  preselectedLeaseId?: string;
  /** Hoy, calculado en el servidor: leer el reloj en el render es impuro. */
  defaultDate: string;
}) {
  const [state, formAction] = useActionState<ActionState, FormData>(
    registerPaymentAction,
    {},
  );

  const [leaseId, setLeaseId] = useState(
    preselectedLeaseId ?? leases[0]?.id ?? "",
  );

  const selected = leases.find((l) => l.id === leaseId);

  return (
    <Card className="xl:sticky xl:top-6">
      <CardHeader
        title="Registrar cobro"
        subtitle="Emite el recibo e imputa automaticamente"
      />
      <CardBody>
        {state.error ? (
          <div className="mb-4">
            <Alert tone="danger">{state.error}</Alert>
          </div>
        ) : null}
        {state.ok && state.message ? (
          <div className="mb-4">
            <Alert tone="ok">{state.message}</Alert>
          </div>
        ) : null}

        <form action={formAction} className="space-y-4">
          <Field label="Contrato">
            <Select
              name="leaseId"
              value={leaseId}
              onChange={(e) => setLeaseId(e.target.value)}
              required
            >
              {leases.length === 0 ? (
                <option value="">No hay contratos con saldo</option>
              ) : null}
              {leases.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.label}
                </option>
              ))}
            </Select>
          </Field>

          {selected && selected.balanceCents > 0 ? (
            <div
              className="flex items-baseline justify-between rounded-lg px-3 py-2 text-xs"
              style={{ background: "var(--surface-2)" }}
            >
              <span style={{ color: "var(--text-muted)" }}>Saldo del contrato</span>
              <Money className="font-semibold" tone="warn">
                {formatMoney(selected.balanceCents)}
              </Money>
            </div>
          ) : null}

          <Field
            label="Importe cobrado"
            hint="Se acepta 1.234,56 o 1234.56"
          >
            <Input
              name="amount"
              inputMode="decimal"
              placeholder={
                selected && selected.balanceCents > 0
                  ? (selected.balanceCents / 100).toFixed(2)
                  : "0,00"
              }
              required
            />
          </Field>

          <div className="grid grid-cols-2 gap-3">
            <Field label="Fecha">
              <Input name="paymentDate" type="date" defaultValue={defaultDate} />
            </Field>
            <Field label="Medio">
              <Select name="method" defaultValue="TRANSFER">
                {PAYMENT_METHODS.map((m) => (
                  <option key={m} value={m}>
                    {PAYMENT_METHOD_LABELS[m]}
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          <Field label="Referencia" hint="Numero de transferencia, cheque, etc.">
            <Input name="reference" placeholder="Opcional" />
          </Field>

          <SubmitButton disabled={leases.length === 0} />

          <p className="text-xs" style={{ color: "var(--text-subtle)" }}>
            El cobro se imputa primero a las expensas e impuestos, despues al
            alquiler y al final a los punitorios. No puede superar lo adeudado.
          </p>
        </form>
      </CardBody>
    </Card>
  );
}

function SubmitButton({ disabled }: { disabled: boolean }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" className="w-full" disabled={pending || disabled}>
      {pending ? "Registrando..." : "Registrar cobro y emitir recibo"}
    </Button>
  );
}
