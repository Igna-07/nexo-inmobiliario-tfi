"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { Alert, Button, Field, Input, Select, inputClasses } from "@/frontend/components/ui";
import { formatMoney } from "@/shared/utils/money";
import {
  CONSORTIUM_EXPENSE_CATEGORIES,
  CONSORTIUM_EXPENSE_CATEGORY_LABELS,
  CONSORTIUM_EXPENSE_KINDS,
  CONSORTIUM_EXPENSE_KIND_LABELS,
  CONSORTIUM_PAYMENT_METHODS,
  PAYMENT_METHOD_LABELS,
  type PaymentMethod,
} from "@/shared/domain/enums";
import {
  addExpenseAction,
  addUnitsAction,
  deleteExpenseAction,
  registerPaymentAction,
  removeUnitAction,
  sendLiquidationEmailsAction,
  voidLiquidationAction,
  voidPaymentAction,
  voidPayslipAction,
  type ActionState,
} from "@/backend/actions/consorcios";

/**
 * Formularios de la ficha de consorcio.
 *
 * Viven en un solo archivo de cliente, como `portal-access.tsx` en contactos:
 * son varios formularios chicos que comparten el mismo patron de
 * `useActionState`, y separarlos en un archivo por formulario solo suma
 * imports sin agregar claridad.
 */

// --- Confirmacion generica para acciones destructivas -----------------------

function ConfirmForm({
  action,
  hiddenFields,
  triggerLabel,
  confirmLabel,
  message,
}: {
  action: (prev: ActionState, formData: FormData) => Promise<ActionState>;
  hiddenFields: Record<string, string>;
  triggerLabel: string;
  confirmLabel: string;
  message?: string;
}) {
  const [state, formAction] = useActionState<ActionState, FormData>(action, {});

  if (state.ok) {
    return (
      <p className="text-xs font-medium" style={{ color: "var(--ok)" }}>
        {state.message ?? "Listo."}
      </p>
    );
  }

  return (
    <details className="group">
      <summary
        className="cursor-pointer list-none text-xs font-medium hover:underline"
        style={{ color: "var(--danger)" }}
      >
        {triggerLabel}
      </summary>
      <form
        action={formAction}
        className="mt-2 space-y-2 rounded-lg border p-3"
        style={{ borderColor: "var(--border-strong)", background: "var(--surface-2)" }}
      >
        {Object.entries(hiddenFields).map(([name, value]) => (
          <input key={name} type="hidden" name={name} value={value} />
        ))}
        {state.error ? <Alert tone="danger">{state.error}</Alert> : null}
        {message ? (
          <p className="text-xs" style={{ color: "var(--text-muted)" }}>
            {message}
          </p>
        ) : null}
        <ConfirmButton label={confirmLabel} />
      </form>
    </details>
  );
}

function ConfirmButton({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant="danger" size="sm" disabled={pending}>
      {pending ? "Procesando..." : label}
    </Button>
  );
}

export function RemoveUnitButton({ unitId }: { unitId: string }) {
  return (
    <ConfirmForm
      action={removeUnitAction}
      hiddenFields={{ unitId }}
      triggerLabel="Quitar"
      confirmLabel="Confirmar"
    />
  );
}

export function DeleteExpenseButton({ expenseId }: { expenseId: string }) {
  return (
    <ConfirmForm
      action={deleteExpenseAction}
      hiddenFields={{ expenseId }}
      triggerLabel="Borrar"
      confirmLabel="Confirmar"
    />
  );
}

export function VoidPaymentButton({ paymentId }: { paymentId: string }) {
  return (
    <ConfirmForm
      action={voidPaymentAction}
      hiddenFields={{ paymentId }}
      triggerLabel="Anular"
      confirmLabel="Confirmar anulacion"
    />
  );
}

export function VoidPayslipButton({ payslipId }: { payslipId: string }) {
  return (
    <ConfirmForm
      action={voidPayslipAction}
      hiddenFields={{ payslipId }}
      triggerLabel="Anular"
      confirmLabel="Confirmar anulacion"
    />
  );
}

export function VoidLiquidationButton({
  liquidationId,
  consortiumId,
}: {
  liquidationId: string;
  consortiumId: string;
}) {
  return (
    <ConfirmForm
      action={voidLiquidationAction}
      hiddenFields={{ liquidationId, consortiumId }}
      triggerLabel="Anular"
      confirmLabel="Confirmar anulacion"
      message="Los gastos y cobros de esta liquidacion vuelven a quedar abiertos para la proxima."
    />
  );
}

/** Manda la liquidacion por email a los propietarios y muestra el resultado. */
export function SendLiquidationEmailsButton({ liquidationId }: { liquidationId: string }) {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(
    sendLiquidationEmailsAction,
    {},
  );
  return (
    <form action={formAction} className="text-right">
      <input type="hidden" name="liquidationId" value={liquidationId} />
      <button
        type="submit"
        disabled={pending}
        className="text-xs font-medium disabled:opacity-50"
        style={{ color: "var(--accent-text)" }}
      >
        {pending ? "Enviando..." : "Enviar por email"}
      </button>
      {state.message || state.error ? (
        <p
          className="mt-0.5 max-w-56 text-[11px]"
          style={{ color: state.error ? "var(--danger)" : "var(--text-muted)" }}
        >
          {state.error ?? state.message}
        </p>
      ) : null}
    </form>
  );
}

// --- Alta de unidades por texto ----------------------------------------------

export function UnitsBulkAddForm({ consortiumId }: { consortiumId: string }) {
  const [state, formAction] = useActionState<ActionState, FormData>(addUnitsAction, {});

  return (
    <form action={formAction} className="space-y-3">
      <input type="hidden" name="consortiumId" value={consortiumId} />
      {state.error ? <Alert tone="danger">{state.error}</Alert> : null}
      {state.ok && state.message ? <Alert tone="ok">{state.message}</Alert> : null}

      <Field
        label="Una unidad por linea"
        hint="etiqueta; coeficiente; propietario (opcional); email (opcional). Ej: UF 1 - PB A; 3,45; Roberto Ferreyra; roberto@mail.com"
      >
        <textarea
          name="lines"
          rows={4}
          defaultValue={state.values?.lines ?? ""}
          placeholder={"UF 1 - PB A; 3,45; Roberto Ferreyra; roberto@mail.com\nUF 2 - PB B; 3,10"}
          className={inputClasses}
          style={{ borderColor: "var(--border-strong)" }}
        />
      </Field>

      <AddUnitsButton />
    </form>
  );
}

function AddUnitsButton() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" size="sm" disabled={pending}>
      {pending ? "Cargando..." : "Cargar unidades"}
    </Button>
  );
}

// --- Registrar cobro ---------------------------------------------------------

interface UnitOption {
  id: string;
  label: string;
  ownerName: string | null;
  balanceCents: number;
}

export function PaymentForm({ units, defaultDate }: { units: UnitOption[]; defaultDate: string }) {
  const [state, formAction] = useActionState<ActionState, FormData>(registerPaymentAction, {});

  return (
    <form action={formAction} className="space-y-3">
      {state.error ? <Alert tone="danger">{state.error}</Alert> : null}
      {state.ok && state.message ? <Alert tone="ok">{state.message}</Alert> : null}

      <Field label="Unidad">
        <Select name="unitId" required defaultValue="">
          <option value="" disabled>
            Elegi una unidad
          </option>
          {units.map((u) => (
            <option key={u.id} value={u.id}>
              {u.label}
              {u.ownerName ? ` · ${u.ownerName}` : ""} · {formatMoney(u.balanceCents, { hideDecimals: true })}
            </option>
          ))}
        </Select>
      </Field>

      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Fecha">
          <Input type="date" name="date" defaultValue={defaultDate} required />
        </Field>
        <Field label="Importe">
          <Input name="amount" inputMode="decimal" placeholder="0,00" required />
        </Field>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Medio">
          <Select name="method" defaultValue="TRANSFER">
            {CONSORTIUM_PAYMENT_METHODS.map((m) => (
              <option key={m} value={m}>
                {PAYMENT_METHOD_LABELS[m as PaymentMethod]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Referencia" hint="Opcional">
          <Input name="reference" />
        </Field>
      </div>

      <RegisterPaymentButton />
    </form>
  );
}

function RegisterPaymentButton() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" size="sm" disabled={pending}>
      {pending ? "Registrando..." : "Registrar cobro"}
    </Button>
  );
}

// --- Alta de gasto ------------------------------------------------------------

export function ExpenseForm({ consortiumId, defaultDate }: { consortiumId: string; defaultDate: string }) {
  const [state, formAction] = useActionState<ActionState, FormData>(addExpenseAction, {});
  const err = (key: string) => state.fieldErrors?.[key];

  return (
    <form action={formAction} className="space-y-3">
      <input type="hidden" name="consortiumId" value={consortiumId} />
      {state.error ? <Alert tone="danger">{state.error}</Alert> : null}
      {state.ok && state.message ? <Alert tone="ok">{state.message}</Alert> : null}

      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Rubro" error={err("category")}>
          <Select name="category" defaultValue={state.values?.category ?? CONSORTIUM_EXPENSE_CATEGORIES[0]}>
            {CONSORTIUM_EXPENSE_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {CONSORTIUM_EXPENSE_CATEGORY_LABELS[c]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Tipo" error={err("kind")}>
          <Select name="kind" defaultValue={state.values?.kind ?? "ORDINARY"}>
            {CONSORTIUM_EXPENSE_KINDS.map((k) => (
              <option key={k} value={k}>
                {CONSORTIUM_EXPENSE_KIND_LABELS[k]}
              </option>
            ))}
          </Select>
        </Field>
      </div>

      <Field label="Descripcion" error={err("description")}>
        <Input name="description" defaultValue={state.values?.description ?? ""} required />
      </Field>

      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Proveedor" error={err("vendorName")} hint="Opcional">
          <Input name="vendorName" defaultValue={state.values?.vendorName ?? ""} />
        </Field>
        <Field label="CUIT proveedor" error={err("vendorCuit")} hint="Opcional">
          <Input name="vendorCuit" defaultValue={state.values?.vendorCuit ?? ""} />
        </Field>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="N° de factura" error={err("invoiceNumber")} hint="Opcional">
          <Input name="invoiceNumber" defaultValue={state.values?.invoiceNumber ?? ""} />
        </Field>
        <Field label="Fecha" error={err("date")}>
          <Input type="date" name="date" defaultValue={state.values?.date ?? defaultDate} required />
        </Field>
        <Field label="Importe" error={err("amount")}>
          <Input name="amount" inputMode="decimal" defaultValue={state.values?.amount ?? ""} required />
        </Field>
      </div>

      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="paidFromReserve" className="size-4" />
        Se paga con el fondo de reserva
      </label>

      <AddExpenseButton />
    </form>
  );
}

function AddExpenseButton() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" size="sm" disabled={pending}>
      {pending ? "Cargando..." : "Cargar gasto"}
    </Button>
  );
}
