"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import Link from "next/link";
import { Save } from "lucide-react";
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
  LEAD_SOURCES,
  LEAD_SOURCE_LABELS,
  UNIT_KINDS,
  UNIT_KIND_LABELS,
  CURRENCIES,
} from "@/shared/domain/enums";
import { createLeadAction, updateLeadAction, type CrmState } from "@/backend/actions/prospectos";
import type { LeadFormValues } from "../form-values";

export function LeadForm({
  mode,
  initial,
  units,
  listings,
  agents,
}: {
  mode: "create" | "edit";
  initial: LeadFormValues;
  units: { id: string; label: string }[];
  listings: { id: string; label: string }[];
  agents: { id: string; fullName: string }[];
}) {
  const action = mode === "create" ? createLeadAction : updateLeadAction;
  const [state, formAction] = useActionState<CrmState, FormData>(action, {});

  const v = (key: keyof LeadFormValues, fallback = "") =>
    state.values?.[key] ?? (initial[key] as string) ?? fallback;
  const err = (key: string) => state.fieldErrors?.[key];
  const checkedKinds = state.values?.searchKinds
    ? state.values.searchKinds.split(",")
    : initial.searchKinds;

  return (
    <form action={formAction} className="space-y-6">
      {state.error ? <Alert tone="danger">{state.error}</Alert> : null}
      {mode === "edit" ? <input type="hidden" name="leadId" value={initial.id} /> : null}

      <Card>
        <CardHeader title="Quien pregunto" />
        <CardBody className="space-y-4">
          <Field label="Nombre" error={err("fullName")}>
            <Input name="fullName" defaultValue={v("fullName")} required />
          </Field>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Email" error={err("email")}>
              <Input name="email" type="email" defaultValue={v("email")} />
            </Field>
            <Field
              label="Telefono"
              error={err("phone")}
              hint="Hace falta al menos una via de contacto"
            >
              <Input name="phone" defaultValue={v("phone")} />
            </Field>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Como llego" error={err("source")}>
              <Select name="source" defaultValue={v("source", "WEB")}>
                {LEAD_SOURCES.map((s) => (
                  <option key={s} value={s}>
                    {LEAD_SOURCE_LABELS[s]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Busca" error={err("interest")}>
              <Select name="interest" defaultValue={v("interest", "RENT")}>
                <option value="RENT">Alquilar</option>
                <option value="BUY">Comprar</option>
              </Select>
            </Field>
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title="Que busca"
          subtitle="Esto es lo que se cruza contra cada publicacion nueva"
        />
        <CardBody className="space-y-4">
          <Field label="Unidad de interes puntual" error={err("unitId")}>
            <Select name="unitId" defaultValue={v("unitId")}>
              <option value="">Todavia no definido</option>
              {units.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.label}
                </option>
              ))}
            </Select>
          </Field>

          {units.length === 0 ? (
            <Alert tone="warn">
              No hay unidades disponibles cargadas. Igual podes registrar el
              prospecto y asignarle una despues.
            </Alert>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-[1fr_auto]">
            <Field
              label="Presupuesto"
              error={err("budget")}
              hint="Lo que dijo que puede pagar"
            >
              <Input
                name="budget"
                inputMode="decimal"
                defaultValue={v("budget")}
                placeholder="400.000"
              />
            </Field>
            <Field label="Moneda">
              <Select name="budgetCurrency" defaultValue={v("budgetCurrency", "ARS")}>
                {CURRENCIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          <Field label="Tipo de unidad" error={err("searchKinds")}>
            <div className="flex flex-wrap gap-x-4 gap-y-2">
              {UNIT_KINDS.map((k) => (
                <label key={k} className="flex items-center gap-1.5 text-xs">
                  <input
                    type="checkbox"
                    name="searchKinds"
                    value={k}
                    defaultChecked={checkedKinds.includes(k)}
                    className="size-4"
                  />
                  {UNIT_KIND_LABELS[k]}
                </label>
              ))}
            </div>
          </Field>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Zonas"
              error={err("searchZones")}
              hint="Barrios o ciudades, separados por coma"
            >
              <Input
                name="searchZones"
                defaultValue={v("searchZones")}
                placeholder="Belgrano, Palermo"
              />
            </Field>
            <Field label="Dormitorios minimos" error={err("minBedrooms")}>
              <Input
                name="minBedrooms"
                type="number"
                min={0}
                defaultValue={v("minBedrooms")}
              />
            </Field>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Publicacion por la que consulto" error={err("listingId")}>
              <Select name="listingId" defaultValue={v("listingId")}>
                <option value="">Ninguna en particular</option>
                {listings.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Agente asignado" error={err("assignedToId")}>
              <Select name="assignedToId" defaultValue={v("assignedToId")}>
                <option value="">Sin asignar</option>
                {agents.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.fullName}
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          <Field label="Que consulto" error={err("message")}>
            <textarea
              name="message"
              rows={3}
              defaultValue={v("message")}
              className="block w-full rounded-lg border bg-[var(--surface)] px-3 py-2 text-sm placeholder:text-[var(--text-subtle)] focus:border-[var(--accent)] focus:outline-none"
              style={{ borderColor: "var(--border-strong)" }}
              placeholder="En sus palabras."
            />
          </Field>
        </CardBody>
      </Card>

      <div className="flex items-center justify-end gap-3">
        <Link
          href="/prospectos"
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

function SubmitButton({ mode }: { mode: "create" | "edit" }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" size="lg" disabled={pending}>
      <Save size={15} />
      {pending ? "Guardando..." : mode === "create" ? "Crear prospecto" : "Guardar cambios"}
    </Button>
  );
}
