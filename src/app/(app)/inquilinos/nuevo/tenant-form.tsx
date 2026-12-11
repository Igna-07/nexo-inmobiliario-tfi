"use client";

import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";
import Link from "next/link";
import { Building2, Check, Copy, DoorOpen, Layers, UserPlus } from "lucide-react";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  Field,
  Input,
  LinkButton,
  Select,
} from "@/frontend/components/ui";
import { DOC_TYPES, DOC_TYPE_LABELS, type DocType } from "@/shared/domain/enums";
import type { PropertyChoice } from "@/backend/services/rentals/tenants";
import { createTenantAction, type TenantState } from "@/backend/actions/inquilinos";

/**
 * Alta de inquilino en tres bloques separados: quien es, donde va a vivir y
 * como entra al portal.
 *
 * El departamento se elige en cascada (edificio -> piso -> puerta) porque asi
 * es como lo piensa quien atiende: "el 3 B de Gorriti". Las unidades ocupadas
 * se ven pero no se pueden elegir, y dicen quien vive ahi: es la respuesta a
 * la pregunta que viene despues.
 */
export function TenantForm({ properties }: { properties: PropertyChoice[] }) {
  const [state, formAction] = useActionState<TenantState, FormData>(createTenantAction, {});
  const [propertyId, setPropertyId] = useState("");
  const [floor, setFloor] = useState("");

  const property = properties.find((p) => p.id === propertyId);
  const floors = property?.floors ?? [];
  const units = floors.find((f) => (f.floor ?? "") === floor)?.units ?? [];

  if (state.ok) return <Created state={state} />;

  const v = (name: string) => state.values?.[name] ?? "";
  const err = (name: string) => state.fieldErrors?.[name];

  return (
    <form action={formAction} className="space-y-6">
      {state.error ? <Alert tone="danger">{state.error}</Alert> : null}

      {/* 1. Quien es ------------------------------------------------------ */}
      <Card>
        <CardHeader
          title="Datos del inquilino"
          subtitle="Con el documento entra despues al portal"
        />
        <CardBody className="grid gap-4 sm:grid-cols-2">
          <Field label="Nombre" error={err("firstName")}>
            <Input name="firstName" defaultValue={v("firstName")} required autoFocus />
          </Field>
          <Field label="Apellido" error={err("lastName")}>
            <Input name="lastName" defaultValue={v("lastName")} required />
          </Field>
          <Field label="Tipo de documento" error={err("docType")}>
            <Select name="docType" defaultValue={v("docType") || "DNI"}>
              {DOC_TYPES.map((d) => (
                <option key={d} value={d}>
                  {DOC_TYPE_LABELS[d as DocType]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Numero de documento" error={err("docNumber")}>
            <Input
              name="docNumber"
              inputMode="numeric"
              defaultValue={v("docNumber")}
              placeholder="20123456"
              required
            />
          </Field>
          <Field label="Telefono" error={err("phone")}>
            <Input name="phone" defaultValue={v("phone")} placeholder="11 5555-1234" />
          </Field>
          <Field label="Email" error={err("email")} hint="Necesario para darle acceso al portal">
            <Input
              name="email"
              type="email"
              defaultValue={v("email")}
              placeholder="nombre@mail.com"
            />
          </Field>
        </CardBody>
      </Card>

      {/* 2. Donde va a vivir ---------------------------------------------- */}
      <Card>
        <CardHeader
          title="Donde va a vivir"
          subtitle="Elegi el edificio, el piso y el departamento"
        />
        <CardBody className="space-y-4">
          {properties.length === 0 ? (
            <Alert tone="warn">
              Todavia no hay inmuebles cargados.{" "}
              <Link href="/inmuebles/nuevo" className="underline underline-offset-4">
                Carga el primero
              </Link>{" "}
              y despues volve.
            </Alert>
          ) : (
            <>
              <div className="grid gap-4 sm:grid-cols-3">
                <Field label="Edificio">
                  <Select
                    value={propertyId}
                    onChange={(e) => {
                      setPropertyId(e.target.value);
                      setFloor("");
                    }}
                  >
                    <option value="">Elegi un edificio</option>
                    {properties.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                        {p.neighborhood ? ` · ${p.neighborhood}` : ""}
                      </option>
                    ))}
                  </Select>
                </Field>

                <Field label="Piso">
                  <Select
                    value={floor}
                    onChange={(e) => setFloor(e.target.value)}
                    disabled={!property}
                  >
                    <option value="">
                      {property ? "Elegi un piso" : "Primero el edificio"}
                    </option>
                    {floors.map((f) => (
                      <option key={f.floor ?? "sin"} value={f.floor ?? ""}>
                        {f.floor ? `Piso ${f.floor}` : "Sin piso"} · {f.units.length}{" "}
                        {f.units.length === 1 ? "unidad" : "unidades"}
                      </option>
                    ))}
                  </Select>
                </Field>

                <Field label="Departamento" error={err("unitId")}>
                  <Select name="unitId" disabled={!property} required>
                    <option value="">
                      {property ? "Elegi el departamento" : "Primero el edificio"}
                    </option>
                    {units.map((u) => (
                      <option key={u.id} value={u.id} disabled={u.occupied}>
                        {u.number ?? u.label}
                        {u.occupied ? ` · ocupado por ${u.tenantName ?? "otro inquilino"}` : ""}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>

              {property ? (
                <div
                  className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-lg px-4 py-3 text-xs"
                  style={{ background: "var(--surface-2)", color: "var(--text-muted)" }}
                >
                  <span className="inline-flex items-center gap-1.5">
                    <Building2 size={13} />
                    {property.name}
                    {property.addressLine ? ` · ${property.addressLine}` : ""}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Layers size={13} />
                    {floors.length} {floors.length === 1 ? "piso" : "pisos"}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <DoorOpen size={13} />
                    {floors.reduce((n, f) => n + f.units.filter((u) => !u.occupied).length, 0)}{" "}
                    libres
                  </span>
                </div>
              ) : null}
            </>
          )}
        </CardBody>
      </Card>

      {/* 3. Como entra ----------------------------------------------------- */}
      <Card>
        <CardHeader title="Acceso al portal" subtitle="Para que vea su saldo sin llamar" />
        <CardBody className="space-y-3">
          <label className="flex items-start gap-3 text-sm">
            <input
              type="checkbox"
              name="portalAccess"
              defaultChecked
              className="mt-0.5 size-4 shrink-0 rounded"
              style={{ accentColor: "var(--accent)" }}
            />
            <span>
              Generarle un PIN ahora
              <span className="mt-0.5 block text-xs" style={{ color: "var(--text-muted)" }}>
                Entra en /ingresar con su documento y esos 6 numeros. Se muestra una sola vez:
                copialo y pasaselo. Despues no lo puede ver nadie, ni vos.
              </span>
            </span>
          </label>

          <Field label="Notas" hint="Opcional: garante, mascota, lo que haga falta recordar">
            <Input name="notes" defaultValue={v("notes")} />
          </Field>
        </CardBody>
      </Card>

      <div className="flex items-center gap-3">
        <SubmitButton />
        <LinkButton href="/inquilinos" variant="secondary">
          Cancelar
        </LinkButton>
      </div>
    </form>
  );
}

function SubmitButton() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" size="lg" disabled={pending}>
      <UserPlus size={15} />
      {pending ? "Creando..." : "Crear inquilino"}
    </Button>
  );
}

/**
 * Lo que queda despues de crear: el PIN (una sola vez) y el camino al
 * contrato, que es donde se cargan el alquiler y las fechas.
 */
function Created({ state }: { state: TenantState }) {
  const [copied, setCopied] = useState(false);

  return (
    <div className="space-y-6">
      <Alert tone="ok">Inquilino creado{state.unitName ? ` para ${state.unitName}` : ""}.</Alert>

      {state.pin ? (
        <Card>
          <CardHeader title="Su PIN" subtitle="Se muestra una sola vez" />
          <CardBody className="space-y-3">
            <div className="flex flex-wrap items-center gap-4">
              <p className="tnum font-serif text-4xl tracking-[0.2em]">
                {state.pin.slice(0, 3)} {state.pin.slice(3)}
              </p>
              <Button
                variant="secondary"
                onClick={() => {
                  void navigator.clipboard?.writeText(state.pin ?? "");
                  setCopied(true);
                }}
              >
                {copied ? <Check size={14} /> : <Copy size={14} />}
                {copied ? "Copiado" : "Copiar"}
              </Button>
              <Badge tone="warn">Pasaselo por WhatsApp</Badge>
            </div>
            <p className="text-xs" style={{ color: "var(--text-subtle)" }}>
              Entra en <strong>/ingresar</strong> con su documento y este PIN. La primera vez el
              sistema le pide que elija uno propio.
            </p>
          </CardBody>
        </Card>
      ) : null}

      <Card>
        <CardHeader
          title="Lo que falta"
          subtitle="El contrato define el alquiler, el ajuste y la cobranza"
        />
        <CardBody className="flex flex-wrap gap-3">
          <LinkButton
            href={state.unitId ? `/contratos/nuevo?unidad=${state.unitId}` : "/contratos/nuevo"}
          >
            Cargar el contrato
          </LinkButton>
          <LinkButton href="/inquilinos" variant="secondary">
            Ver inquilinos
          </LinkButton>
          <LinkButton href="/inquilinos/nuevo" variant="secondary">
            Cargar otro
          </LinkButton>
        </CardBody>
      </Card>
    </div>
  );
}
