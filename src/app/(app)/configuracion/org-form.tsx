"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { Save } from "lucide-react";
import {
  Alert,
  Button,
  Card,
  CardBody,
  CardHeader,
  Field,
  Input,
} from "@/frontend/components/ui";
import { saveOrgDefaultsAction, type ConfigState } from "@/backend/actions/configuracion";

export interface OrgFormValues {
  name: string;
  taxId: string;
  rpaNumber: string;
  email: string;
  phone: string;
  addressLine: string;
  city: string;
  province: string;
  defaultCommissionRate: string;
  defaultPunitiveRate: string;
  defaultGraceDays: string;
  defaultDueDay: string;
  defaultCaptorSharePct: string;
  defaultCloserSharePct: string;
}

/**
 * Datos de la inmobiliaria y valores por defecto de los contratos nuevos.
 *
 * Los valores por defecto importan mas de lo que parece: son los que se cargan
 * en cada contrato nuevo. Si estan mal, el error se replica en cada alta hasta
 * que alguien lo nota tres meses despues en una liquidacion.
 */
export function OrgDefaultsForm({
  initial,
  canEdit,
}: {
  initial: OrgFormValues;
  canEdit: boolean;
}) {
  const [state, formAction] = useActionState<ConfigState, FormData>(
    saveOrgDefaultsAction,
    {},
  );

  return (
    <Card>
      <CardHeader
        title="La inmobiliaria"
        subtitle="Aparece en los recibos y las liquidaciones"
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
          <fieldset disabled={!canEdit} className="space-y-4">
            <Field label="Nombre">
              <Input name="name" defaultValue={initial.name} />
            </Field>
            <Field label="CUIT">
              <Input name="taxId" defaultValue={initial.taxId} />
            </Field>
            <Field
              label="Inscripcion RPA"
              hint="Registro Publico de Administradores (CABA, Ley 941). Sale en las expensas."
            >
              <Input name="rpaNumber" defaultValue={initial.rpaNumber} />
            </Field>
            <Field label="Email">
              <Input name="email" type="email" defaultValue={initial.email} />
            </Field>
            <Field label="Telefono">
              <Input name="phone" defaultValue={initial.phone} />
            </Field>
            <Field label="Domicilio">
              <Input name="addressLine" defaultValue={initial.addressLine} />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Ciudad">
                <Input name="city" defaultValue={initial.city} />
              </Field>
              <Field label="Provincia">
                <Input name="province" defaultValue={initial.province} />
              </Field>
            </div>

            <div
              className="border-t pt-4"
              style={{ borderColor: "var(--border)" }}
            >
              <p
                className="mb-3 text-xs font-medium tracking-wide uppercase"
                style={{ color: "var(--text-subtle)" }}
              >
                Valores por defecto de contratos nuevos
              </p>

              <div className="grid grid-cols-2 gap-3">
                <Field label="Honorarios (%)">
                  <Input
                    name="defaultCommissionRate"
                    defaultValue={initial.defaultCommissionRate}
                    inputMode="decimal"
                  />
                </Field>
                <Field label="Punitorio diario (%)">
                  <Input
                    name="defaultPunitiveRate"
                    defaultValue={initial.defaultPunitiveRate}
                    inputMode="decimal"
                  />
                </Field>
                <Field label="Dias de gracia">
                  <Input
                    name="defaultGraceDays"
                    defaultValue={initial.defaultGraceDays}
                    inputMode="numeric"
                  />
                </Field>
                <Field label="Vence el dia">
                  <Input
                    name="defaultDueDay"
                    defaultValue={initial.defaultDueDay}
                    inputMode="numeric"
                  />
                </Field>
              </div>
            </div>

            <div
              className="border-t pt-4"
              style={{ borderColor: "var(--border)" }}
            >
              <p
                className="mb-3 text-xs font-medium tracking-wide uppercase"
                style={{ color: "var(--text-subtle)" }}
              >
                Equipo comercial
              </p>

              <div className="grid grid-cols-2 gap-3">
                <Field
                  label="Comision interna del captador (%)"
                  hint="Parte de los honorarios de la agencia que cobra cada uno. Se puede cambiar en cada operacion."
                >
                  <Input
                    name="defaultCaptorSharePct"
                    defaultValue={initial.defaultCaptorSharePct}
                    inputMode="decimal"
                  />
                </Field>
                <Field
                  label="Comision interna del closer (%)"
                  hint="Parte de los honorarios de la agencia que cobra cada uno. Se puede cambiar en cada operacion."
                >
                  <Input
                    name="defaultCloserSharePct"
                    defaultValue={initial.defaultCloserSharePct}
                    inputMode="decimal"
                  />
                </Field>
              </div>
            </div>
          </fieldset>

          {canEdit ? <SubmitButton /> : null}
        </form>
      </CardBody>
    </Card>
  );
}

function SubmitButton() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" className="w-full" disabled={pending}>
      <Save size={14} />
      {pending ? "Guardando..." : "Guardar"}
    </Button>
  );
}
