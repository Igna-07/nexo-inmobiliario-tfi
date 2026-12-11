"use client";

import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";
import { Calculator } from "lucide-react";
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
import { calculateAdjustmentAction, type CalcState } from "@/backend/actions/indices";

/**
 * Calculadora de ajuste.
 *
 * Existe por una razon operativa concreta: cuando un inquilino llama a
 * preguntar cuanto le va a subir, el operador necesita responderle en el
 * momento sin abrir el contrato. Y como usa la misma funcion que aplica el
 * ajuste de verdad, el numero que dice por telefono es el que despues factura.
 *
 * Las fechas por defecto llegan por props desde el servidor y no se calculan
 * aca: leer el reloj durante el render es impuro, y el valor del servidor y el
 * del cliente pueden caer en dias distintos, lo que rompe la hidratacion.
 */
export function AdjustmentCalculator({
  defaultFrom,
  defaultTo,
}: {
  defaultFrom: string;
  defaultTo: string;
}) {
  const [state, formAction] = useActionState<CalcState, FormData>(
    calculateAdjustmentAction,
    {},
  );
  const [indexKind, setIndexKind] = useState("ICL");

  return (
    <Card className="xl:sticky xl:top-6">
      <CardHeader
        title="Calculadora de ajuste"
        subtitle="Simula un aumento entre dos fechas"
      />
      <CardBody>
        {state.error ? (
          <div className="mb-4">
            <Alert tone="danger">{state.error}</Alert>
          </div>
        ) : null}

        <form action={formAction} className="space-y-4">
          <Field label="Indice">
            <Select
              name="indexKind"
              value={indexKind}
              onChange={(e) => setIndexKind(e.target.value)}
            >
              <option value="ICL">ICL — Contratos de Locacion (BCRA)</option>
              <option value="UVA">UVA — Unidad de Valor Adquisitivo</option>
              <option value="IPC">IPC — Precios al Consumidor (INDEC)</option>
              <option value="FIXED_PCT">Porcentaje fijo pactado</option>
            </Select>
          </Field>

          <Field label="Alquiler vigente">
            <Input
              name="amount"
              inputMode="decimal"
              placeholder="350.000"
              required
            />
          </Field>

          <div className="grid grid-cols-2 gap-3">
            <Field label="Desde">
              <Input
                name="fromDate"
                type="date"
                defaultValue={defaultFrom}
                required
              />
            </Field>
            <Field label="Hasta">
              <Input
                name="toDate"
                type="date"
                defaultValue={defaultTo}
                required
              />
            </Field>
          </div>

          {indexKind === "FIXED_PCT" ? (
            <Field label="Porcentaje por periodo" hint="Por ejemplo: 7,5">
              <Input name="fixedPct" inputMode="decimal" placeholder="7,5" />
            </Field>
          ) : null}

          <SubmitButton />
        </form>

        {state.ok && state.result ? (
          <div
            className="mt-5 border-t pt-5"
            style={{ borderColor: "var(--border)" }}
          >
            <div
              className="rounded-lg px-4 py-3"
              style={{ background: "var(--accent-soft)" }}
            >
              <p className="text-xs" style={{ color: "var(--accent-text)" }}>
                Alquiler ajustado
              </p>
              <p
                className="tnum text-2xl font-semibold tracking-tight"
                style={{ color: "var(--accent-text)" }}
              >
                {state.result.next}
              </p>
              <p
                className="tnum mt-0.5 text-xs"
                style={{ color: "var(--accent-text)" }}
              >
                +{state.result.delta} · {state.result.variationPct}%
              </p>
            </div>

            <dl className="mt-4 space-y-2 text-xs">
              <Row label="Alquiler anterior" value={state.result.previous} />
              {state.result.indexFrom !== null ? (
                <>
                  <Row
                    label={`${state.result.indexKind} al ${state.result.fromDate}`}
                    value={String(state.result.indexFrom)}
                  />
                  <Row
                    label={`${state.result.indexKind} al ${state.result.toDate}`}
                    value={String(state.result.indexTo)}
                  />
                </>
              ) : null}
              <Row
                label="Coeficiente"
                value={state.result.coefficient.toFixed(6)}
              />
            </dl>

            <p
              className="mt-3 text-xs"
              style={{ color: "var(--text-subtle)" }}
            >
              Si en una fecha no hay valor publicado (fin de semana, feriado), se
              usa el ultimo anterior, que es el criterio del BCRA.
            </p>
          </div>
        ) : null}
      </CardBody>
    </Card>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt style={{ color: "var(--text-muted)" }}>{label}</dt>
      <dd>
        <Money className="font-medium">{value}</Money>
      </dd>
    </div>
  );
}

function SubmitButton() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" className="w-full" disabled={pending}>
      <Calculator size={14} />
      {pending ? "Calculando..." : "Calcular ajuste"}
    </Button>
  );
}
