"use client";

import { useActionState, useState } from "react";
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
  cn,
} from "@/frontend/components/ui";
import {
  CONTACT_KIND_LABELS,
  CONTACT_KINDS,
  DOC_TYPES,
  DOC_TYPE_LABELS,
  TAX_STATUSES,
  TAX_STATUS_LABELS,
} from "@/shared/domain/enums";
import {
  createContactAction,
  updateContactAction,
  type ContactFormState,
} from "@/backend/actions/contactos";

export interface ContactFormValues {
  id?: string;
  kind: string;
  firstName: string;
  lastName: string;
  companyName: string;
  docType: string;
  docNumber: string;
  taxStatus: string;
  email: string;
  phone: string;
  altPhone: string;
  addressLine: string;
  city: string;
  province: string;
  postalCode: string;
  isOwner: boolean;
  isTenant: boolean;
  isGuarantor: boolean;
  isVendor: boolean;
  bankName: string;
  bankCbu: string;
  bankAlias: string;
  bankHolder: string;
  notes: string;
}

export const EMPTY_CONTACT: ContactFormValues = {
  kind: "PERSON",
  firstName: "",
  lastName: "",
  companyName: "",
  docType: "DNI",
  docNumber: "",
  taxStatus: "",
  email: "",
  phone: "",
  altPhone: "",
  addressLine: "",
  city: "",
  province: "",
  postalCode: "",
  isOwner: false,
  isTenant: false,
  isGuarantor: false,
  isVendor: false,
  bankName: "",
  bankCbu: "",
  bankAlias: "",
  bankHolder: "",
  notes: "",
};

/**
 * Formulario de contacto, compartido entre el alta y la edicion.
 *
 * Los campos de persona y de empresa se alternan segun el tipo elegido, en vez
 * de mostrarse todos: una ficha con "nombre", "apellido" Y "razon social" al
 * mismo tiempo invita a llenar los tres y a que despues el listado muestre
 * cualquier cosa.
 *
 * Los datos bancarios solo aparecen si el contacto es propietario o proveedor,
 * que son los unicos a los que se les transfiere plata.
 */
export function ContactForm({
  initial,
  mode,
}: {
  initial: ContactFormValues;
  mode: "create" | "edit";
}) {
  const [state, formAction] = useActionState<ContactFormState, FormData>(
    mode === "create" ? createContactAction : updateContactAction,
    {},
  );

  // Si la accion rechazo el envio, se repuebla con lo que el operador escribio.
  const v = (key: keyof ContactFormValues): string =>
    state.values?.[key] ?? String(initial[key] ?? "");

  const [kind, setKind] = useState(v("kind") || "PERSON");
  const [isOwner, setIsOwner] = useState(
    state.values ? state.values.isOwner === "on" : initial.isOwner,
  );
  const [isVendor, setIsVendor] = useState(
    state.values ? state.values.isVendor === "on" : initial.isVendor,
  );

  const err = (key: string) => state.fieldErrors?.[key];
  const showBank = isOwner || isVendor;

  return (
    <form action={formAction} className="space-y-6">
      {initial.id ? (
        <input type="hidden" name="contactId" value={initial.id} />
      ) : null}

      {state.error ? <Alert tone="danger">{state.error}</Alert> : null}

      <Card>
        <CardHeader
          title="Identificacion"
          subtitle="Como figura en el contrato y en los comprobantes"
        />
        <CardBody className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Tipo">
              <Select
                name="kind"
                value={kind}
                onChange={(e) => setKind(e.target.value)}
              >
                {CONTACT_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {CONTACT_KIND_LABELS[k]}
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          {kind === "COMPANY" ? (
            <Field label="Razon social" error={err("companyName")}>
              <Input
                name="companyName"
                defaultValue={v("companyName")}
                placeholder="Plomeria del Norte SRL"
              />
            </Field>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Apellido" error={err("lastName")}>
                <Input name="lastName" defaultValue={v("lastName")} placeholder="Ferreyra" />
              </Field>
              <Field label="Nombre" error={err("firstName")}>
                <Input name="firstName" defaultValue={v("firstName")} placeholder="Roberto" />
              </Field>
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Tipo de documento">
              <Select name="docType" defaultValue={v("docType") || "DNI"}>
                {DOC_TYPES.map((d) => (
                  <option key={d} value={d}>
                    {DOC_TYPE_LABELS[d]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field
              label="Numero"
              error={err("docNumber")}
              hint="El CUIT se valida con su digito verificador"
            >
              <Input
                name="docNumber"
                defaultValue={v("docNumber")}
                inputMode="numeric"
                placeholder="20123456789"
              />
            </Field>
            <Field label="Condicion IVA" error={err("taxStatus")}>
              <Select name="taxStatus" defaultValue={v("taxStatus")}>
                <option value="">Sin especificar</option>
                {TAX_STATUSES.map((t) => (
                  <option key={t} value={t}>
                    {TAX_STATUS_LABELS[t]}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title="Roles"
          subtitle="Una misma persona puede ser propietaria de una unidad e inquilina de otra"
        />
        <CardBody>
          {err("isOwner") ? (
            <div className="mb-3">
              <Alert tone="danger">{err("isOwner")}</Alert>
            </div>
          ) : null}
          <div className="grid gap-2 sm:grid-cols-2">
            <RoleToggle
              name="isOwner"
              label="Propietario"
              description="Es titular de unidades y recibe liquidaciones"
              checked={isOwner}
              onChange={setIsOwner}
            />
            <RoleToggle
              name="isTenant"
              label="Inquilino"
              description="Firma contratos de locacion"
              defaultChecked={
                state.values ? state.values.isTenant === "on" : initial.isTenant
              }
            />
            <RoleToggle
              name="isGuarantor"
              label="Garante"
              description="Garantiza el cumplimiento de un contrato"
              defaultChecked={
                state.values
                  ? state.values.isGuarantor === "on"
                  : initial.isGuarantor
              }
            />
            <RoleToggle
              name="isVendor"
              label="Proveedor"
              description="Presta servicios de mantenimiento"
              checked={isVendor}
              onChange={setIsVendor}
            />
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Contacto" />
        <CardBody className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Email" error={err("email")}>
              <Input
                name="email"
                type="email"
                defaultValue={v("email")}
                placeholder="nombre@mail.com"
              />
            </Field>
            <Field label="Telefono" error={err("phone")}>
              <Input name="phone" defaultValue={v("phone")} placeholder="+54 11 5555-5555" />
            </Field>
            <Field label="Telefono alternativo" error={err("altPhone")}>
              <Input name="altPhone" defaultValue={v("altPhone")} />
            </Field>
          </div>

          <Field label="Domicilio" error={err("addressLine")}>
            <Input
              name="addressLine"
              defaultValue={v("addressLine")}
              placeholder="Av. Cabildo 1875, Piso 3"
            />
          </Field>

          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Ciudad" error={err("city")}>
              <Input name="city" defaultValue={v("city")} />
            </Field>
            <Field label="Provincia" error={err("province")}>
              <Input name="province" defaultValue={v("province")} />
            </Field>
            <Field label="Codigo postal" error={err("postalCode")}>
              <Input name="postalCode" defaultValue={v("postalCode")} />
            </Field>
          </div>
        </CardBody>
      </Card>

      {showBank ? (
        <Card>
          <CardHeader
            title="Datos bancarios"
            subtitle={
              isOwner
                ? "Donde se transfieren las liquidaciones"
                : "Donde se pagan las ordenes de trabajo"
            }
          />
          <CardBody className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Banco" error={err("bankName")}>
                <Input name="bankName" defaultValue={v("bankName")} />
              </Field>
              <Field label="Titular de la cuenta" error={err("bankHolder")}>
                <Input name="bankHolder" defaultValue={v("bankHolder")} />
              </Field>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="CBU" error={err("bankCbu")} hint="22 digitos">
                <Input
                  name="bankCbu"
                  defaultValue={v("bankCbu")}
                  inputMode="numeric"
                  placeholder="0170099220000012345678"
                />
              </Field>
              <Field label="Alias" error={err("bankAlias")}>
                <Input name="bankAlias" defaultValue={v("bankAlias")} placeholder="mi.alias.cbu" />
              </Field>
            </div>
          </CardBody>
        </Card>
      ) : null}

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
              placeholder="No las ve el contacto."
            />
          </Field>
        </CardBody>
      </Card>

      <div className="flex items-center justify-end gap-3">
        <Link
          href={initial.id ? `/contactos/${initial.id}` : "/contactos"}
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

function RoleToggle({
  name,
  label,
  description,
  checked,
  defaultChecked,
  onChange,
}: {
  name: string;
  label: string;
  description: string;
  checked?: boolean;
  defaultChecked?: boolean;
  onChange?: (v: boolean) => void;
}) {
  const controlled = checked !== undefined;

  return (
    <label
      className={cn(
        "flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors",
        "hover:bg-[var(--surface-2)]",
      )}
      style={{
        borderColor:
          (controlled ? checked : defaultChecked)
            ? "var(--accent)"
            : "var(--border-strong)",
      }}
    >
      <input
        type="checkbox"
        name={name}
        className="mt-0.5 size-4 shrink-0 accent-[var(--accent)]"
        {...(controlled
          ? { checked, onChange: (e) => onChange?.(e.target.checked) }
          : { defaultChecked })}
      />
      <span className="min-w-0">
        <span className="block text-[13px] font-medium">{label}</span>
        <span className="block text-xs" style={{ color: "var(--text-muted)" }}>
          {description}
        </span>
      </span>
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
          ? "Crear contacto"
          : "Guardar cambios"}
    </Button>
  );
}
