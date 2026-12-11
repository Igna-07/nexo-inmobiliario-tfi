"use client";

import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";
import Link from "next/link";
import { Plus, Save, Trash2 } from "lucide-react";
import {
  Alert,
  Button,
  Card,
  CardBody,
  CardHeader,
  Field,
  Input,
  Select,
} from "@/frontend/components/ui";
import {
  ADJUSTMENT_FREQUENCIES,
  ADJUSTMENT_FREQUENCY_LABELS,
  CHARGE_KINDS,
  CHARGE_KIND_LABELS,
  COMMISSION_MODES,
  COMMISSION_MODE_LABELS,
  DEFAULT_PAYABLE_TO,
  GUARANTEE_KINDS,
  GUARANTEE_KIND_LABELS,
  INDEX_KIND_LABELS,
  LEASE_PARTY_ROLES,
  LEASE_PARTY_ROLE_LABELS,
  PAYABLE_TO,
  PAYABLE_TO_LABELS,
  type ChargeKind,
} from "@/shared/domain/enums";
import { createLeaseAction, updateLeaseAction, type FormState } from "@/backend/actions/contratos";
import type {
  ContactOption,
  LeaseFormValues,
  UnitOption,
} from "./form-values";

/** Indices que se ofrecen. CER y CVS no tienen serie cargada todavia. */
const OFFERED_INDEXES = ["ICL", "IPC", "UVA", "FIXED_PCT", "NONE"] as const;

export function LeaseForm({
  initial,
  mode,
  units,
  contacts,
}: {
  initial: LeaseFormValues;
  mode: "create" | "edit";
  units: UnitOption[];
  contacts: ContactOption[];
}) {
  const [state, formAction] = useActionState<FormState, FormData>(
    mode === "create" ? createLeaseAction : updateLeaseAction,
    {},
  );

  const v = (key: keyof LeaseFormValues): string =>
    state.values?.[key] !== undefined
      ? String(state.values[key])
      : String(initial[key] ?? "");
  const err = (key: string) => state.fieldErrors?.[key];

  const [indexKind, setIndexKind] = useState(v("adjustmentIndex"));
  const [commissionMode, setCommissionMode] = useState(v("commissionMode"));

  return (
    <form action={formAction} className="space-y-6">
      {initial.id ? (
        <input type="hidden" name="leaseId" value={initial.id} />
      ) : null}
      <input type="hidden" name="currency" value="ARS" />

      {state.error ? <Alert tone="danger">{state.error}</Alert> : null}

      {/* --- Unidad y vigencia ------------------------------------------- */}
      <Card>
        <CardHeader
          title="Unidad y vigencia"
          subtitle="Que se alquila y por cuanto tiempo"
        />
        <CardBody className="space-y-4">
          <Field label="Unidad" error={err("unitId")}>
            <Select name="unitId" defaultValue={v("unitId")} required>
              <option value="">Elegi una unidad</option>
              {units.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.propertyName} · {u.label}
                  {u.occupied ? "  (ocupada)" : ""}
                </option>
              ))}
            </Select>
          </Field>

          {units.length === 0 ? (
            <Alert tone="warn">
              No hay unidades cargadas.{" "}
              <Link href="/inmuebles/nuevo" className="underline">
                Crea un inmueble
              </Link>{" "}
              y su unidad antes de firmar un contrato.
            </Alert>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Inicio" error={err("startDate")}>
              <Input
                name="startDate"
                type="date"
                defaultValue={v("startDate")}
                required
              />
            </Field>
            <Field label="Fin" error={err("endDate")}>
              <Input
                name="endDate"
                type="date"
                defaultValue={v("endDate")}
                required
              />
            </Field>
            <Field
              label="Entrega de llaves"
              error={err("moveInDate")}
              hint="Si difiere del inicio"
            >
              <Input
                name="moveInDate"
                type="date"
                defaultValue={v("moveInDate")}
              />
            </Field>
          </div>
        </CardBody>
      </Card>

      {/* --- Partes ------------------------------------------------------- */}
      <PartiesEditor
        contacts={contacts}
        initial={initial.parties}
        error={err("parties")}
      />

      {/* --- Alquiler y ajuste -------------------------------------------- */}
      <Card>
        <CardHeader
          title="Alquiler y ajuste"
          subtitle="Define como se actualiza el valor durante toda la vigencia"
        />
        <CardBody className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <Field
              label="Alquiler inicial"
              error={err("rent")}
              hint="Se acepta 350.000 o 350000"
            >
              <Input
                name="rent"
                defaultValue={v("rent")}
                inputMode="decimal"
                placeholder="350.000"
                required
              />
            </Field>

            <Field label="Indice de ajuste" error={err("adjustmentIndex")}>
              <Select
                name="adjustmentIndex"
                value={indexKind}
                onChange={(e) => setIndexKind(e.target.value)}
              >
                {OFFERED_INDEXES.map((k) => (
                  <option key={k} value={k}>
                    {INDEX_KIND_LABELS[k]}
                  </option>
                ))}
              </Select>
            </Field>

            <Field label="Frecuencia" error={err("adjustmentMonths")}>
              <Select
                name="adjustmentMonths"
                defaultValue={v("adjustmentMonths")}
                disabled={indexKind === "NONE"}
              >
                {ADJUSTMENT_FREQUENCIES.map((f) => (
                  <option key={f} value={f}>
                    {ADJUSTMENT_FREQUENCY_LABELS[f]}
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          {indexKind === "FIXED_PCT" ? (
            <Field
              label="Porcentaje por periodo"
              error={err("adjustmentFixedPct")}
              hint="Se aplica en cada ajuste. Ejemplo: 7,5"
            >
              <Input
                name="adjustmentFixedPct"
                defaultValue={v("adjustmentFixedPct")}
                inputMode="decimal"
                placeholder="7,5"
              />
            </Field>
          ) : null}

          {indexKind !== "NONE" && indexKind !== "FIXED_PCT" ? (
            <Alert tone="info">
              El alquiler se va a recalcular con el {indexKind} publicado
              oficialmente. El sistema avisa cuando corresponde ajustar y muestra
              el importe antes de aplicarlo; nunca lo cambia solo.
            </Alert>
          ) : null}

          <label className="flex cursor-pointer items-start gap-3">
            <input
              type="checkbox"
              name="rentIncludesExpensas"
              defaultChecked={
                state.values
                  ? state.values.rentIncludesExpensas === "on"
                  : initial.rentIncludesExpensas
              }
              className="mt-0.5 size-4 shrink-0 accent-[var(--accent)]"
            />
            <span>
              <span className="block text-[13px] font-medium">
                El alquiler incluye las expensas
              </span>
              <span
                className="block text-xs"
                style={{ color: "var(--text-muted)" }}
              >
                Si esta marcado, el ajuste se aplica sobre el total y las
                expensas no se facturan aparte.
              </span>
            </span>
          </label>
        </CardBody>
      </Card>

      {/* --- Conceptos mensuales ------------------------------------------ */}
      <ChargesEditor initial={initial.charges} error={err("charges")} />

      {/* --- Cobranza ------------------------------------------------------ */}
      <Card>
        <CardHeader
          title="Cobranza"
          subtitle="Cuando vence la cuota y que pasa si se paga tarde"
        />
        <CardBody className="grid gap-4 sm:grid-cols-3">
          <Field
            label="Vence el dia"
            error={err("dueDay")}
            hint="Si el mes es mas corto, se recorta"
          >
            <Input
              name="dueDay"
              defaultValue={v("dueDay")}
              inputMode="numeric"
              required
            />
          </Field>
          <Field
            label="Dias de gracia"
            error={err("graceDays")}
            hint="Antes de que corran punitorios"
          >
            <Input
              name="graceDays"
              defaultValue={v("graceDays")}
              inputMode="numeric"
            />
          </Field>
          <Field
            label="Punitorio diario (%)"
            error={err("punitiveRatePct")}
            hint="0,1 = 0,1% por dia de mora"
          >
            <Input
              name="punitiveRatePct"
              defaultValue={v("punitiveRatePct")}
              inputMode="decimal"
            />
          </Field>
        </CardBody>
      </Card>

      {/* --- Honorarios ---------------------------------------------------- */}
      <Card>
        <CardHeader
          title="Honorarios de administracion"
          subtitle="Lo que retiene la inmobiliaria al liquidarle al propietario"
        />
        <CardBody className="grid gap-4 sm:grid-cols-2">
          <Field label="Modalidad" error={err("commissionMode")}>
            <Select
              name="commissionMode"
              value={commissionMode}
              onChange={(e) => setCommissionMode(e.target.value)}
            >
              {COMMISSION_MODES.map((m) => (
                <option key={m} value={m}>
                  {COMMISSION_MODE_LABELS[m]}
                </option>
              ))}
            </Select>
          </Field>

          {commissionMode === "FIXED" ? (
            <Field label="Importe mensual" error={err("commissionFixed")}>
              <Input
                name="commissionFixed"
                defaultValue={v("commissionFixed")}
                inputMode="decimal"
                placeholder="30.000"
              />
            </Field>
          ) : (
            <Field
              label="Porcentaje"
              error={err("commissionRatePct")}
              hint="8 = 8%"
            >
              <Input
                name="commissionRatePct"
                defaultValue={v("commissionRatePct")}
                inputMode="decimal"
              />
            </Field>
          )}
        </CardBody>
      </Card>

      {/* --- Garantia ------------------------------------------------------ */}
      <Card>
        <CardHeader title="Deposito y garantia" />
        <CardBody className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Deposito" error={err("deposit")}>
              <Input
                name="deposit"
                defaultValue={v("deposit")}
                inputMode="decimal"
                placeholder="350.000"
              />
            </Field>
            <Field label="Meses de deposito" error={err("depositMonths")}>
              <Input
                name="depositMonths"
                defaultValue={v("depositMonths")}
                inputMode="numeric"
              />
            </Field>
            <Field label="Tipo de garantia" error={err("guaranteeKind")}>
              <Select name="guaranteeKind" defaultValue={v("guaranteeKind")}>
                {GUARANTEE_KINDS.map((g) => (
                  <option key={g} value={g}>
                    {GUARANTEE_KIND_LABELS[g]}
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          <Field label="Detalle de la garantia" error={err("guaranteeNotes")}>
            <Input
              name="guaranteeNotes"
              defaultValue={v("guaranteeNotes")}
              placeholder="Poliza N. 12345 de Aseguradora X, vence 12/2027"
            />
          </Field>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Notas" />
        <CardBody>
          <Field label="Observaciones internas" error={err("notes")}>
            <textarea
              name="notes"
              defaultValue={v("notes")}
              rows={3}
              className="block w-full rounded-lg border bg-[var(--surface)] px-3 py-2 text-sm placeholder:text-[var(--text-subtle)] focus:border-[var(--accent)] focus:outline-none"
              style={{ borderColor: "var(--border-strong)" }}
            />
          </Field>
        </CardBody>
      </Card>

      <div className="flex items-center justify-end gap-3">
        <Link
          href={initial.id ? `/contratos/${initial.id}` : "/contratos"}
          className="text-sm font-medium"
          style={{ color: "var(--text-muted)" }}
        >
          Cancelar
        </Link>
        <SubmitButton mode={mode} disabled={units.length === 0} />
      </div>
    </form>
  );
}

/** Inquilinos, garantes y ocupantes del contrato. */
function PartiesEditor({
  contacts,
  initial,
  error,
}: {
  contacts: ContactOption[];
  initial: { contactId: string; role: string }[];
  error?: string;
}) {
  const [rows, setRows] = useState(
    initial.length > 0 ? initial : [{ contactId: "", role: "TENANT" }],
  );

  const update = (i: number, patch: Partial<(typeof rows)[number]>) =>
    setRows((prev) => prev.map((r, k) => (k === i ? { ...r, ...patch } : r)));

  const tenants = rows.filter((r) => r.role === "TENANT" && r.contactId).length;

  return (
    <Card>
      <CardHeader
        title="Partes"
        subtitle="Al menos un inquilino. Varios inquilinos responden en forma solidaria."
        action={
          <Button
            variant="secondary"
            size="sm"
            onClick={() =>
              setRows((prev) => [...prev, { contactId: "", role: "GUARANTOR" }])
            }
          >
            <Plus size={13} />
            Agregar
          </Button>
        }
      />
      <CardBody className="space-y-3">
        {error ? <Alert tone="danger">{error}</Alert> : null}

        {contacts.length === 0 ? (
          <Alert tone="warn">
            No hay contactos cargados.{" "}
            <Link href="/contactos/nuevo?rol=inquilinos" className="underline">
              Crea el inquilino primero
            </Link>
            .
          </Alert>
        ) : null}

        {rows.map((row, i) => (
          <div key={i} className="flex items-end gap-3">
            <Field label={i === 0 ? "Persona" : ""} className="flex-1">
              <Select
                name={`party_${i}_contactId`}
                value={row.contactId}
                onChange={(e) => update(i, { contactId: e.target.value })}
              >
                <option value="">Elegi un contacto</option>
                {contacts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.displayName}
                  </option>
                ))}
              </Select>
            </Field>

            <Field label={i === 0 ? "Rol" : ""} className="w-44">
              <Select
                name={`party_${i}_role`}
                value={row.role}
                onChange={(e) => update(i, { role: e.target.value })}
              >
                {LEASE_PARTY_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {LEASE_PARTY_ROLE_LABELS[r]}
                  </option>
                ))}
              </Select>
            </Field>

            <button
              type="button"
              onClick={() => setRows((prev) => prev.filter((_, k) => k !== i))}
              className="mb-2 grid size-9 shrink-0 place-items-center rounded-lg hover:bg-[var(--surface-2)]"
              style={{ color: "var(--text-muted)" }}
              aria-label="Quitar"
            >
              <Trash2 size={15} />
            </button>
          </div>
        ))}

        <p className="text-xs" style={{ color: "var(--text-subtle)" }}>
          {tenants === 0
            ? "Falta elegir al inquilino."
            : tenants === 1
              ? "Un inquilino. El aviso de vencimiento le llega a el."
              : `${tenants} inquilinos solidarios. El aviso le llega al primero.`}
        </p>
      </CardBody>
    </Card>
  );
}

/**
 * Conceptos que se facturan todos los meses ademas del alquiler.
 *
 * `payableTo` es el campo importante: define a quien pertenece cada peso y por
 * lo tanto que se le liquida al propietario. Se propone por defecto segun el
 * concepto (las expensas van al consorcio, la cochera al propietario) pero se
 * puede cambiar, porque hay contratos donde la cochera es de un tercero.
 */
function ChargesEditor({
  initial,
  error,
}: {
  initial: { kind: string; label: string; amount: string; payableTo: string }[];
  error?: string;
}) {
  const [rows, setRows] = useState(initial);

  const update = (i: number, patch: Partial<(typeof rows)[number]>) =>
    setRows((prev) => prev.map((r, k) => (k === i ? { ...r, ...patch } : r)));

  const addRow = () =>
    setRows((prev) => [
      ...prev,
      {
        kind: "EXPENSAS",
        label: CHARGE_KIND_LABELS.EXPENSAS,
        amount: "",
        payableTo: DEFAULT_PAYABLE_TO.EXPENSAS,
      },
    ]);

  return (
    <Card>
      <CardHeader
        title="Conceptos mensuales"
        subtitle="Expensas, ABL, cochera. Se facturan junto con el alquiler."
        action={
          <Button variant="secondary" size="sm" onClick={addRow}>
            <Plus size={13} />
            Agregar
          </Button>
        }
      />
      <CardBody className="space-y-3">
        {error ? <Alert tone="danger">{error}</Alert> : null}

        {rows.length === 0 ? (
          <p className="text-sm" style={{ color: "var(--text-muted)" }}>
            Sin conceptos adicionales: solo se factura el alquiler.
          </p>
        ) : null}

        {rows.map((row, i) => (
          <div key={i} className="flex flex-wrap items-end gap-3">
            <Field label={i === 0 ? "Concepto" : ""} className="w-44">
              <Select
                name={`charge_${i}_kind`}
                value={row.kind}
                onChange={(e) => {
                  const kind = e.target.value as ChargeKind;
                  update(i, {
                    kind,
                    label: CHARGE_KIND_LABELS[kind] ?? kind,
                    payableTo: DEFAULT_PAYABLE_TO[kind] ?? "THIRD_PARTY",
                  });
                }}
              >
                {CHARGE_KINDS.filter(
                  (k) => k !== "RENT" && k !== "PUNITIVE" && k !== "ADJUSTMENT",
                ).map((k) => (
                  <option key={k} value={k}>
                    {CHARGE_KIND_LABELS[k]}
                  </option>
                ))}
              </Select>
            </Field>

            <Field label={i === 0 ? "Descripcion" : ""} className="min-w-40 flex-1">
              <Input
                name={`charge_${i}_label`}
                value={row.label}
                onChange={(e) => update(i, { label: e.target.value })}
              />
            </Field>

            <Field label={i === 0 ? "Importe" : ""} className="w-36">
              <Input
                name={`charge_${i}_amount`}
                value={row.amount}
                onChange={(e) => update(i, { amount: e.target.value })}
                inputMode="decimal"
                placeholder="95.000"
              />
            </Field>

            <Field label={i === 0 ? "Es de" : ""} className="w-40">
              <Select
                name={`charge_${i}_payableTo`}
                value={row.payableTo}
                onChange={(e) => update(i, { payableTo: e.target.value })}
              >
                {PAYABLE_TO.map((p) => (
                  <option key={p} value={p}>
                    {PAYABLE_TO_LABELS[p]}
                  </option>
                ))}
              </Select>
            </Field>

            <button
              type="button"
              onClick={() => setRows((prev) => prev.filter((_, k) => k !== i))}
              className="mb-2 grid size-9 shrink-0 place-items-center rounded-lg hover:bg-[var(--surface-2)]"
              style={{ color: "var(--text-muted)" }}
              aria-label="Quitar concepto"
            >
              <Trash2 size={15} />
            </button>
          </div>
        ))}

        {rows.length > 0 ? (
          <p className="text-xs" style={{ color: "var(--text-subtle)" }}>
            &quot;Es de&quot; define a quien pertenece el importe cobrado. Las
            expensas se giran al consorcio y no entran en la liquidacion al
            propietario.
          </p>
        ) : null}
      </CardBody>
    </Card>
  );
}

function SubmitButton({
  mode,
  disabled,
}: {
  mode: "create" | "edit";
  disabled: boolean;
}) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" size="lg" disabled={pending || disabled}>
      <Save size={15} />
      {pending
        ? "Guardando..."
        : mode === "create"
          ? "Crear contrato"
          : "Guardar cambios"}
    </Button>
  );
}
