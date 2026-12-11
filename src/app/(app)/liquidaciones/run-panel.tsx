"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { Play } from "lucide-react";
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
import { formatMoney } from "@/shared/utils/money";
import { formatPeriod, type Period } from "@/shared/utils/dates";
import {
  issueSettlementAction,
  runSettlementsAction,
  type ActionState,
} from "@/backend/actions/liquidaciones";

interface PendingOwner {
  ownerId: string;
  ownerName: string;
  pendingCents: number;
}

/**
 * Panel de generacion de liquidaciones.
 *
 * Ofrece dos caminos porque son dos momentos distintos del mes: la corrida
 * completa para el cierre, y la individual cuando hay que rehacer la de un
 * propietario o cargarle un descuento puntual.
 */
export function SettlementRunPanel({
  period,
  pending,
}: {
  period: Period;
  pending: PendingOwner[];
}) {
  const total = pending.reduce((acc, p) => acc + p.pendingCents, 0);

  return (
    <div className="space-y-6 xl:sticky xl:top-6">
      <Card>
        <CardHeader
          title={`Pendiente de rendir`}
          subtitle={formatPeriod(period)}
        />
        <CardBody>
          {pending.length === 0 ? (
            <p className="text-sm" style={{ color: "var(--text-muted)" }}>
              No hay cobranzas sin rendir en este periodo.
            </p>
          ) : (
            <>
              <ul className="mb-4 space-y-2">
                {pending.map((p) => (
                  <li
                    key={p.ownerId}
                    className="flex items-baseline justify-between gap-3 text-sm"
                  >
                    <span className="truncate">{p.ownerName}</span>
                    <Money className="shrink-0 font-medium">
                      {formatMoney(p.pendingCents, { hideDecimals: true })}
                    </Money>
                  </li>
                ))}
              </ul>
              <div
                className="flex items-baseline justify-between border-t pt-3 text-sm"
                style={{ borderColor: "var(--border)" }}
              >
                <span className="font-medium">Total bruto</span>
                <Money className="font-semibold">
                  {formatMoney(total, { hideDecimals: true })}
                </Money>
              </div>

              <div className="mt-4">
                <RunAllForm period={period} />
              </div>
            </>
          )}
        </CardBody>
      </Card>

      {pending.length > 0 ? (
        <Card>
          <CardHeader
            title="Liquidar uno solo"
            subtitle="Con la opcion de cargar un descuento"
          />
          <CardBody>
            <SingleForm period={period} pending={pending} />
          </CardBody>
        </Card>
      ) : null}
    </div>
  );
}

function RunAllForm({ period }: { period: Period }) {
  const [state, formAction] = useActionState<ActionState, FormData>(
    runSettlementsAction,
    {},
  );

  return (
    <>
      {state.error ? (
        <div className="mb-3">
          <Alert tone="danger">{state.error}</Alert>
        </div>
      ) : null}
      {state.ok && state.message ? (
        <div className="mb-3">
          <Alert tone="ok">{state.message}</Alert>
        </div>
      ) : null}

      <form action={formAction}>
        <input type="hidden" name="year" value={period.year} />
        <input type="hidden" name="month" value={period.month} />
        <RunButton label="Liquidar a todos" />
      </form>
    </>
  );
}

function SingleForm({
  period,
  pending,
}: {
  period: Period;
  pending: PendingOwner[];
}) {
  const [state, formAction] = useActionState<ActionState, FormData>(
    issueSettlementAction,
    {},
  );

  return (
    <>
      {state.error ? (
        <div className="mb-3">
          <Alert tone="danger">{state.error}</Alert>
        </div>
      ) : null}
      {state.ok && state.message ? (
        <div className="mb-3">
          <Alert tone="ok">{state.message}</Alert>
        </div>
      ) : null}

      <form action={formAction} className="space-y-4">
        <input type="hidden" name="year" value={period.year} />
        <input type="hidden" name="month" value={period.month} />

        <Field label="Propietario">
          <Select name="ownerId" required>
            {pending.map((p) => (
              <option key={p.ownerId} value={p.ownerId}>
                {p.ownerName} ·{" "}
                {formatMoney(p.pendingCents, { hideDecimals: true })}
              </option>
            ))}
          </Select>
        </Field>

        <div
          className="rounded-lg border border-dashed p-3"
          style={{ borderColor: "var(--border-strong)" }}
        >
          <p
            className="mb-2.5 text-xs font-medium tracking-wide uppercase"
            style={{ color: "var(--text-subtle)" }}
          >
            Descuento (opcional)
          </p>
          <div className="space-y-3">
            <Field label="Concepto">
              <Input
                name="deductionLabel"
                placeholder="Reparacion de termotanque"
              />
            </Field>
            <Field label="Importe">
              <Input
                name="deductionAmount"
                inputMode="decimal"
                placeholder="0,00"
              />
            </Field>
          </div>
        </div>

        <RunButton label="Emitir liquidacion" />
      </form>
    </>
  );
}

function RunButton({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" className="w-full" disabled={pending}>
      <Play size={14} />
      {pending ? "Procesando..." : label}
    </Button>
  );
}
