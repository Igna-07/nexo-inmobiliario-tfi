"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import Link from "next/link";
import { Save } from "lucide-react";
import { Alert, Button, Card, CardBody, CardHeader, Field, Input } from "@/frontend/components/ui";
import { createConsortiumAction, updateConsortiumAction, type ActionState } from "@/backend/actions/consorcios";

export interface ConsortiumFormValues {
  id?: string;
  name: string;
  cuit: string;
  addressLine: string;
  city: string;
  reservePct: string;
  lateInterestPct: string;
  dueDay: string;
  bankCbu: string;
  bankAlias: string;
  openingCash: string;
  openingReserve: string;
  notes: string;
}

export const EMPTY_CONSORTIUM: ConsortiumFormValues = {
  name: "",
  cuit: "",
  addressLine: "",
  city: "Ciudad Autonoma de Buenos Aires",
  reservePct: "5",
  lateInterestPct: "3",
  dueDay: "10",
  bankCbu: "",
  bankAlias: "",
  openingCash: "",
  openingReserve: "",
  notes: "",
};

/**
 * Alta y edicion de un consorcio, compartido entre las dos pantallas.
 *
 * Los saldos iniciales solo se pueden tocar mientras el consorcio no tiene
 * ninguna liquidacion emitida: una vez que la primera liquidacion los tomo
 * como saldo anterior, cambiarlos aca los dejaria descolgados de lo ya
 * entregado a los propietarios.
 */
export function ConsortiumForm({
  initial,
  mode,
  openingBalancesLocked,
}: {
  initial: ConsortiumFormValues;
  mode: "create" | "edit";
  openingBalancesLocked?: boolean;
}) {
  const [state, formAction] = useActionState<ActionState, FormData>(
    mode === "create" ? createConsortiumAction : updateConsortiumAction,
    {},
  );

  const v = (key: keyof ConsortiumFormValues) => state.values?.[key] ?? initial[key] ?? "";
  const err = (key: string) => state.fieldErrors?.[key];

  return (
    <form action={formAction} className="space-y-6">
      {initial.id ? <input type="hidden" name="consortiumId" value={initial.id} /> : null}
      {state.error ? <Alert tone="danger">{state.error}</Alert> : null}

      <Card>
        <CardHeader title="Datos generales" />
        <CardBody className="space-y-4">
          <Field label="Nombre" error={err("name")}>
            <Input name="name" defaultValue={v("name")} placeholder="Consorcio Av. Cabildo 1875" required />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Direccion" error={err("addressLine")}>
              <Input name="addressLine" defaultValue={v("addressLine")} required />
            </Field>
            <Field label="Ciudad" error={err("city")}>
              <Input name="city" defaultValue={v("city")} />
            </Field>
          </div>
          <Field label="CUIT" error={err("cuit")} hint="Opcional. Lo exige la liquidacion impresa (Ley 941)">
            <Input name="cuit" defaultValue={v("cuit")} placeholder="30-12345678-9" />
          </Field>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Configuracion de la liquidacion" />
        <CardBody className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Fondo de reserva (%)" error={err("reservePct")} hint="Sobre las expensas ordinarias">
              <Input name="reservePct" inputMode="decimal" defaultValue={v("reservePct")} />
            </Field>
            <Field label="Interes por mora (% mensual)" error={err("lateInterestPct")}>
              <Input name="lateInterestPct" inputMode="decimal" defaultValue={v("lateInterestPct")} />
            </Field>
            <Field label="Dia de vencimiento" error={err("dueDay")} hint="1 a 28">
              <Input name="dueDay" inputMode="numeric" defaultValue={v("dueDay")} />
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="CBU" error={err("bankCbu")} hint="Cuenta del consorcio, para que transfieran">
              <Input name="bankCbu" defaultValue={v("bankCbu")} />
            </Field>
            <Field label="Alias" error={err("bankAlias")}>
              <Input name="bankAlias" defaultValue={v("bankAlias")} />
            </Field>
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title="Saldos iniciales"
          subtitle="Lo que la caja y el fondo de reserva traian al tomar la administracion"
        />
        <CardBody className="space-y-4">
          {openingBalancesLocked ? (
            <Alert tone="info">
              Ya se emitio una liquidacion: los saldos iniciales quedaron fijos y no se pueden editar.
            </Alert>
          ) : null}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Caja inicial" error={err("openingCash")}>
              <Input
                name="openingCash"
                inputMode="decimal"
                defaultValue={v("openingCash")}
                disabled={openingBalancesLocked}
              />
            </Field>
            <Field label="Fondo de reserva inicial" error={err("openingReserve")}>
              <Input
                name="openingReserve"
                inputMode="decimal"
                defaultValue={v("openingReserve")}
                disabled={openingBalancesLocked}
              />
            </Field>
          </div>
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
          href={initial.id ? `/consorcios/${initial.id}` : "/consorcios"}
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
      {pending ? "Guardando..." : mode === "create" ? "Crear consorcio" : "Guardar cambios"}
    </Button>
  );
}
