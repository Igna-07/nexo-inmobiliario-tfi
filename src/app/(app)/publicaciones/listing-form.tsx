"use client";

import { PhotoField } from "./photo-field";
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
  LISTING_OPERATIONS,
  LISTING_OPERATION_LABELS,
  LISTING_STATUSES,
  LISTING_STATUS_LABELS,
  CURRENCIES,
} from "@/shared/domain/enums";
import {
  createListingAction,
  updateListingAction,
  type ListingState,
} from "@/backend/actions/publicaciones";
import type {
  AgentOption,
  ListingFormValues,
  UnitOption,
} from "./form-values";

export function ListingForm({
  mode,
  initial,
  units,
  agents,
}: {
  mode: "create" | "edit";
  initial: ListingFormValues;
  units: UnitOption[];
  agents: AgentOption[];
}) {
  const action = mode === "create" ? createListingAction : updateListingAction;
  const [state, formAction] = useActionState<ListingState, FormData>(action, {});

  const v = (key: keyof ListingFormValues, fallback = "") =>
    state.values?.[key] ?? (initial[key] as string) ?? fallback;
  const err = (key: string) => state.fieldErrors?.[key];

  return (
    <form action={formAction} className="space-y-6">
      {state.error ? <Alert tone="danger">{state.error}</Alert> : null}
      {mode === "edit" ? (
        <input type="hidden" name="listingId" value={initial.id} />
      ) : null}

      <Card>
        <CardHeader title="La unidad" />
        <CardBody className="space-y-4">
          <Field label="Unidad" error={err("unitId")}>
            <Select name="unitId" defaultValue={v("unitId")} required>
              <option value="">Elegi una unidad</option>
              {units.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.propertyName} · {u.label} · {u.zone}
                </option>
              ))}
            </Select>
          </Field>

          {units.length === 0 ? (
            <Alert tone="warn">
              No hay unidades cargadas todavia. Cargá el inmueble y la unidad
              antes de publicarla.
            </Alert>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Operacion" error={err("operation")}>
              <Select name="operation" defaultValue={v("operation", "RENT")}>
                {LISTING_OPERATIONS.map((o) => (
                  <option key={o} value={o}>
                    {LISTING_OPERATION_LABELS[o]}
                  </option>
                ))}
              </Select>
            </Field>

            {mode === "create" ? (
              <Field label="Estado inicial" error={err("status")}>
                <Select name="status" defaultValue={v("status", "ACTIVE")}>
                  {LISTING_STATUSES.filter((s) => s === "ACTIVE" || s === "DRAFT").map(
                    (s) => (
                      <option key={s} value={s}>
                        {LISTING_STATUS_LABELS[s]}
                      </option>
                    ),
                  )}
                </Select>
              </Field>
            ) : null}
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Precio" />
        <CardBody className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Precio" error={err("price")}>
              <Input
                name="price"
                inputMode="decimal"
                defaultValue={v("price")}
                placeholder="Ventas en USD, alquileres en ARS"
                required
              />
            </Field>
            <Field label="Moneda" error={err("currency")}>
              <Select name="currency" defaultValue={v("currency", "USD")}>
                {CURRENCIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          <Field
            label="Expensas mensuales"
            error={err("expenses")}
            hint="Opcional. Se informa en ARS por defecto"
          >
            <Input name="expenses" inputMode="decimal" defaultValue={v("expenses")} />
          </Field>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="El aviso" subtitle="Lo que va a ver el publico" />
        <CardBody className="space-y-4">
          <Field label="Titulo" error={err("title")}>
            <Input
              name="title"
              defaultValue={v("title")}
              placeholder="Depto 2 ambientes con balcon en Belgrano"
              required
            />
          </Field>

          <Field label="Descripcion" error={err("description")}>
            <textarea
              name="description"
              rows={5}
              defaultValue={v("description")}
              className="block w-full rounded-lg border bg-[var(--surface)] px-3 py-2 text-sm placeholder:text-[var(--text-subtle)] focus:border-[var(--accent)] focus:outline-none"
              style={{ borderColor: "var(--border-strong)" }}
              placeholder="Ambientes, estado, orientacion, lo que lo hace atractivo."
            />
          </Field>

          <Field
            label="Fotos"
            error={err("photoUrls")}
          >
            <PhotoField initial={v("photoUrls")} />
          </Field>

          <div className="flex flex-wrap gap-6">
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                name="isPublic"
                defaultChecked={initial.isPublic}
                className="size-4"
              />
              Visible en la ficha publica y el feed
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                name="exclusive"
                defaultChecked={initial.exclusive}
                className="size-4"
              />
              Exclusiva
            </label>
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title="Autorizacion y honorarios"
          subtitle="Datos internos: no se muestran en la ficha publica"
        />
        <CardBody className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Autorizacion vigente hasta" error={err("authorizationUntil")}>
              <Input
                type="date"
                name="authorizationUntil"
                defaultValue={v("authorizationUntil")}
              />
            </Field>
            <Field label="Honorarios (%)" error={err("commissionPct")}>
              <Input
                name="commissionPct"
                inputMode="decimal"
                defaultValue={v("commissionPct")}
                placeholder="4"
              />
            </Field>
          </div>

          <Field label="Agente responsable" error={err("agentId")}>
            <Select name="agentId" defaultValue={v("agentId")}>
              <option value="">Sin asignar</option>
              {agents.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.fullName}
                </option>
              ))}
            </Select>
          </Field>
        </CardBody>
      </Card>

      <div className="flex items-center justify-end gap-3">
        <Link
          href="/publicaciones"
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
      {pending ? "Guardando..." : mode === "create" ? "Publicar" : "Guardar cambios"}
    </Button>
  );
}
