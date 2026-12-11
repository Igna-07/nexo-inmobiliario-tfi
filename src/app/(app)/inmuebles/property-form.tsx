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
import { PROPERTY_KINDS, PROPERTY_KIND_LABELS } from "@/shared/domain/enums";
import {
  createPropertyAction,
  updatePropertyAction,
  type FormState,
} from "@/backend/actions/inmuebles";
import type { PropertyFormValues } from "./form-values";

export function PropertyForm({
  initial,
  mode,
}: {
  initial: PropertyFormValues;
  mode: "create" | "edit";
}) {
  const [state, formAction] = useActionState<FormState, FormData>(
    mode === "create" ? createPropertyAction : updatePropertyAction,
    {},
  );

  const v = (key: keyof PropertyFormValues): string =>
    state.values?.[key] ?? String(initial[key] ?? "");
  const err = (key: string) => state.fieldErrors?.[key];

  return (
    <form action={formAction} className="space-y-6">
      {initial.id ? (
        <input type="hidden" name="propertyId" value={initial.id} />
      ) : null}

      {state.error ? <Alert tone="danger">{state.error}</Alert> : null}

      <Card>
        <CardHeader
          title="Identificacion"
          subtitle="Como se lo nombra internamente y donde queda"
        />
        <CardBody className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <Field
              label="Nombre"
              error={err("name")}
              hint="Con el que lo busca el equipo"
              className="sm:col-span-2"
            >
              <Input
                name="name"
                defaultValue={v("name")}
                placeholder="Edificio Cabildo"
              />
            </Field>
            <Field label="Tipo" error={err("kind")}>
              <Select name="kind" defaultValue={v("kind")}>
                {PROPERTY_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {PROPERTY_KIND_LABELS[k]}
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          <div className="grid gap-4 sm:grid-cols-4">
            <Field
              label="Calle"
              error={err("addressLine")}
              className="sm:col-span-3"
            >
              <Input
                name="addressLine"
                defaultValue={v("addressLine")}
                placeholder="Av. Cabildo"
              />
            </Field>
            <Field label="Numero" error={err("addressNumber")}>
              <Input name="addressNumber" defaultValue={v("addressNumber")} placeholder="1875" />
            </Field>
          </div>

          <div className="grid gap-4 sm:grid-cols-4">
            <Field label="Barrio" error={err("neighborhood")}>
              <Input name="neighborhood" defaultValue={v("neighborhood")} placeholder="Belgrano" />
            </Field>
            <Field label="Ciudad" error={err("city")}>
              <Input name="city" defaultValue={v("city")} />
            </Field>
            <Field label="Provincia" error={err("province")}>
              <Input name="province" defaultValue={v("province")} />
            </Field>
            <Field label="Codigo postal" error={err("postalCode")}>
              <Input name="postalCode" defaultValue={v("postalCode")} placeholder="C1428" />
            </Field>
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title="Consorcio"
          subtitle="Para gestionar las expensas de las unidades"
        />
        <CardBody className="grid gap-4 sm:grid-cols-2">
          <Field label="Administracion" error={err("hoaName")}>
            <Input
              name="hoaName"
              defaultValue={v("hoaName")}
              placeholder="Consorcio Cabildo 1875"
            />
          </Field>
          <Field label="Contacto" error={err("hoaContact")}>
            <Input
              name="hoaContact"
              defaultValue={v("hoaContact")}
              placeholder="admin@consorcio.ar"
            />
          </Field>
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title="Ubicacion y notas"
          subtitle="Las coordenadas son opcionales"
        />
        <CardBody className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Latitud" error={err("latitude")}>
              <Input
                name="latitude"
                defaultValue={v("latitude")}
                inputMode="decimal"
                placeholder="-34.5623"
              />
            </Field>
            <Field label="Longitud" error={err("longitude")}>
              <Input
                name="longitude"
                defaultValue={v("longitude")}
                inputMode="decimal"
                placeholder="-58.4567"
              />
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
          href={initial.id ? `/inmuebles/${initial.id}` : "/inmuebles"}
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
      {pending
        ? "Guardando..."
        : mode === "create"
          ? "Crear inmueble"
          : "Guardar cambios"}
    </Button>
  );
}
