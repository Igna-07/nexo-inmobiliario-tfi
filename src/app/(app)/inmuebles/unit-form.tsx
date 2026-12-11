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
  cn,
} from "@/frontend/components/ui";
import {
  UNIT_KINDS,
  UNIT_KIND_LABELS,
  UNIT_STATUSES,
  UNIT_STATUS_LABELS,
} from "@/shared/domain/enums";
import { createUnitAction, updateUnitAction, type FormState } from "@/backend/actions/inmuebles";
import type { OwnerOption, UnitFormValues } from "./form-values";

export function UnitForm({
  initial,
  mode,
  owners,
  propertyName,
}: {
  initial: UnitFormValues;
  mode: "create" | "edit";
  owners: OwnerOption[];
  propertyName: string;
}) {
  const [state, formAction] = useActionState<FormState, FormData>(
    mode === "create" ? createUnitAction : updateUnitAction,
    {},
  );

  const v = (key: keyof UnitFormValues): string =>
    state.values?.[key] !== undefined
      ? String(state.values[key])
      : String(initial[key] ?? "");
  const err = (key: string) => state.fieldErrors?.[key];

  return (
    <form action={formAction} className="space-y-6">
      <input type="hidden" name="propertyId" value={initial.propertyId} />
      {initial.id ? (
        <input type="hidden" name="unitId" value={initial.id} />
      ) : null}

      {state.error ? <Alert tone="danger">{state.error}</Alert> : null}

      <Card>
        <CardHeader
          title="Identificacion"
          subtitle={`Dentro de ${propertyName}`}
        />
        <CardBody className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-4">
            <Field
              label="Unidad"
              error={err("label")}
              hint='"2 A", "PB Local", "Lote 12"'
            >
              <Input name="label" defaultValue={v("label")} placeholder="2 A" />
            </Field>
            <Field label="Tipo" error={err("kind")}>
              <Select name="kind" defaultValue={v("kind")}>
                {UNIT_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {UNIT_KIND_LABELS[k]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Estado" error={err("status")}>
              <Select name="status" defaultValue={v("status")}>
                {UNIT_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {UNIT_STATUS_LABELS[s]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Piso" error={err("floor")}>
              <Input name="floor" defaultValue={v("floor")} placeholder="2" />
            </Field>
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Caracteristicas" />
        <CardBody className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Ambientes" error={err("rooms")}>
              <Input name="rooms" defaultValue={v("rooms")} inputMode="numeric" />
            </Field>
            <Field label="Dormitorios" error={err("bedrooms")}>
              <Input name="bedrooms" defaultValue={v("bedrooms")} inputMode="numeric" />
            </Field>
            <Field label="Banos" error={err("bathrooms")}>
              <Input name="bathrooms" defaultValue={v("bathrooms")} inputMode="numeric" />
            </Field>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Superficie total (m2)" error={err("areaTotalM2")}>
              <Input
                name="areaTotalM2"
                defaultValue={v("areaTotalM2")}
                inputMode="decimal"
                placeholder="68"
              />
            </Field>
            <Field label="Superficie cubierta (m2)" error={err("areaCoveredM2")}>
              <Input
                name="areaCoveredM2"
                defaultValue={v("areaCoveredM2")}
                inputMode="decimal"
                placeholder="61"
              />
            </Field>
          </div>

          <div className="grid gap-2 sm:grid-cols-3">
            <Toggle
              name="hasGarage"
              label="Con cochera"
              defaultChecked={
                state.values ? state.values.hasGarage === "on" : initial.hasGarage
              }
            />
            <Toggle
              name="furnished"
              label="Amoblada"
              defaultChecked={
                state.values ? state.values.furnished === "on" : initial.furnished
              }
            />
            <Toggle
              name="petsAllowed"
              label="Acepta mascotas"
              defaultChecked={
                state.values
                  ? state.values.petsAllowed === "on"
                  : initial.petsAllowed
              }
            />
          </div>

          <Field
            label="Amenities"
            error={err("amenities")}
            hint="Separados por coma: pileta, SUM, parrilla"
          >
            <Input name="amenities" defaultValue={v("amenities")} />
          </Field>
        </CardBody>
      </Card>

      <OwnershipEditor
        owners={owners}
        initial={initial.ownerships}
        error={err("ownership")}
        changeDate={initial.ownershipFrom}
        changeDateError={err("ownershipFrom")}
      />

      <Card>
        <CardHeader
          title="Publicacion y datos fiscales"
          subtitle="El precio de lista no es el alquiler vigente de un contrato"
        />
        <CardBody className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Precio de lista"
              error={err("listPrice")}
              hint="Para avisos. Se acepta 350.000 o 350000"
            >
              <Input
                name="listPrice"
                defaultValue={v("listPrice")}
                inputMode="decimal"
                placeholder="350.000"
              />
            </Field>
            <Field
              label="Partida inmobiliaria"
              error={err("cadastralId")}
              hint="Cuenta de ABL o partida"
            >
              <Input name="cadastralId" defaultValue={v("cadastralId")} />
            </Field>
          </div>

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
          href={`/inmuebles/${initial.propertyId}`}
          className="text-sm font-medium"
          style={{ color: "var(--text-muted)" }}
        >
          Cancelar
        </Link>
        <SubmitButton mode={mode} />
      </div>
    </form>
  );
}

/**
 * Editor de titularidad.
 *
 * Muestra el total en vivo porque la regla del dominio es que las fracciones
 * sumen 100%: si el operador se entera recien al enviar, tiene que volver a
 * recorrer las filas a ver cual esta mal. El servidor valida igual — esto es
 * comodidad, no control.
 */
function OwnershipEditor({
  owners,
  initial,
  error,
  changeDate,
  changeDateError,
}: {
  owners: OwnerOption[];
  initial: { ownerId: string; sharePct: string }[];
  error?: string;
  changeDate?: string;
  changeDateError?: string;
}) {
  const [rows, setRows] = useState(
    initial.length > 0
      ? initial
      : [{ ownerId: owners[0]?.id ?? "", sharePct: "100" }],
  );

  const total = rows.reduce((acc, r) => {
    const n = Number(r.sharePct.replace(",", "."));
    return acc + (Number.isFinite(n) ? n : 0);
  }, 0);

  const balanced = Math.abs(total - 100) < 0.01;
  const empty = rows.every((r) => !r.ownerId || r.sharePct.trim() === "");

  const update = (i: number, patch: Partial<(typeof rows)[number]>) =>
    setRows((prev) => prev.map((r, k) => (k === i ? { ...r, ...patch } : r)));

  return (
    <Card>
      <CardHeader
        title="Titularidad"
        subtitle="Los porcentajes tienen que sumar 100%. Sobre esto se liquida al propietario."
        action={
          <Button
            variant="secondary"
            size="sm"
            onClick={() =>
              setRows((prev) => [...prev, { ownerId: "", sharePct: "" }])
            }
          >
            <Plus size={13} />
            Agregar
          </Button>
        }
      />
      <CardBody className="space-y-3">
        {changeDate !== undefined && (
          <Field
            label="Si cambiaste el dueno, desde que fecha rige"
            error={changeDateError}
            hint="Lo cobrado antes de esta fecha se le sigue liquidando al titular anterior. Si no cambio el dueno, no importa la fecha."
          >
            <Input type="date" name="ownershipFrom" defaultValue={changeDate} />
          </Field>
        )}
        {error ? <Alert tone="danger">{error}</Alert> : null}

        {owners.length === 0 ? (
          <Alert tone="warn">
            No hay contactos marcados como propietarios.{" "}
            <Link href="/contactos/nuevo?rol=propietarios" className="underline">
              Crea uno primero
            </Link>
            , o guarda la unidad sin titular y asignalo despues.
          </Alert>
        ) : null}

        {rows.map((row, i) => (
          <div key={i} className="flex items-end gap-3">
            <Field label={i === 0 ? "Propietario" : ""} className="flex-1">
              <Select
                name={`ownership_${i}_ownerId`}
                value={row.ownerId}
                onChange={(e) => update(i, { ownerId: e.target.value })}
              >
                <option value="">Sin asignar</option>
                {owners.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.displayName}
                  </option>
                ))}
              </Select>
            </Field>

            <Field label={i === 0 ? "Porcentaje" : ""} className="w-32">
              <Input
                name={`ownership_${i}_sharePct`}
                value={row.sharePct}
                onChange={(e) => update(i, { sharePct: e.target.value })}
                inputMode="decimal"
                placeholder="100"
              />
            </Field>

            <button
              type="button"
              onClick={() => setRows((prev) => prev.filter((_, k) => k !== i))}
              className="mb-2 grid size-9 shrink-0 place-items-center rounded-lg hover:bg-[var(--surface-2)]"
              style={{ color: "var(--text-muted)" }}
              aria-label="Quitar propietario"
            >
              <Trash2 size={15} />
            </button>
          </div>
        ))}

        {!empty ? (
          <div
            className={cn(
              "flex items-baseline justify-between rounded-lg px-3 py-2 text-xs",
            )}
            style={{
              background: balanced ? "var(--ok-soft)" : "var(--warn-soft)",
              color: balanced ? "var(--ok)" : "var(--warn)",
            }}
          >
            <span className="font-medium">
              {balanced
                ? "Los porcentajes cierran"
                : total < 100
                  ? `Faltan ${(100 - total).toFixed(2)} puntos`
                  : `Sobran ${(total - 100).toFixed(2)} puntos`}
            </span>
            <span className="tnum font-semibold">{total.toFixed(2)}%</span>
          </div>
        ) : (
          <p className="text-xs" style={{ color: "var(--text-subtle)" }}>
            Una unidad puede quedar sin titular y asignarse mas adelante.
          </p>
        )}
      </CardBody>
    </Card>
  );
}

function Toggle({
  name,
  label,
  defaultChecked,
}: {
  name: string;
  label: string;
  defaultChecked: boolean;
}) {
  return (
    <label
      className="flex cursor-pointer items-center gap-2.5 rounded-lg border p-3 hover:bg-[var(--surface-2)]"
      style={{ borderColor: "var(--border-strong)" }}
    >
      <input
        type="checkbox"
        name={name}
        defaultChecked={defaultChecked}
        className="size-4 shrink-0 accent-[var(--accent)]"
      />
      <span className="text-[13px] font-medium">{label}</span>
    </label>
  );
}

function SubmitButton({ mode }: { mode: "create" | "edit" }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" size="lg" disabled={pending}>
      <Save size={15} />
      {pending
        ? "Guardando..."
        : mode === "create"
          ? "Crear unidad"
          : "Guardar cambios"}
    </Button>
  );
}
