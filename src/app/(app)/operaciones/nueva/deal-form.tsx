"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Save } from "lucide-react";
import { Alert, Button, Card, CardBody, CardHeader, Field, Input, Select } from "@/frontend/components/ui";
import { CURRENCIES } from "@/shared/domain/enums";
import { createDealAction, type DealState } from "@/backend/actions/operaciones";

export interface DealListingOption {
  id: string;
  code: string;
  title: string;
  priceCents: number;
  currency: string;
  commissionPct: number | null;
  unitLabel: string;
  propertyName: string;
  agentId: string | null;
}

export interface DealContactOption {
  id: string;
  displayName: string;
}

export interface DealAgentOption {
  id: string;
  fullName: string;
}

export interface DealLeadPrefill {
  id: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  contactId: string | null;
}

/** Formatea centavos sin depender de money.ts (evita el redondeo con moneda fija: aca la moneda es variable). */
function money(cents: number, currency: string) {
  return new Intl.NumberFormat("es-AR", { style: "currency", currency }).format(cents / 100);
}

export function DealForm({
  listings,
  contacts,
  agents,
  defaultListingId,
  lead,
  defaultCloserId,
  orgDefaults,
}: {
  listings: DealListingOption[];
  contacts: DealContactOption[];
  agents: DealAgentOption[];
  defaultListingId: string;
  lead: DealLeadPrefill | null;
  /** Closer precargado (el de "Pasar al closer" o el vendedor del prospecto). */
  defaultCloserId?: string;
  /** Comisiones internas por defecto de la organizacion, en porcentaje (8 = 8%), para mostrar como placeholder. */
  orgDefaults: { captorSharePct: number; closerSharePct: number };
}) {
  const router = useRouter();
  const [state, formAction] = useActionState<DealState, FormData>(createDealAction, {});

  const v = (key: string, fallback = "") => state.values?.[key] ?? fallback;
  const err = (key: string) => state.fieldErrors?.[key];

  const selectedListing = listings.find((l) => l.id === (v("listingId", defaultListingId) || defaultListingId));

  return (
    <form action={formAction} className="space-y-6">
      {state.error ? <Alert tone="danger">{state.error}</Alert> : null}
      {lead ? <input type="hidden" name="leadId" value={lead.id} /> : null}

      <Card>
        <CardHeader title="Publicacion" subtitle="Solo publicadas o en reserva sin operacion viva" />
        <CardBody className="space-y-4">
          <Field label="Publicacion" error={err("listingId")}>
            <Select
              name="listingId"
              defaultValue={v("listingId", defaultListingId)}
              // Navega con la nueva publicacion: el servidor recalcula precio,
              // moneda y comision por defecto y la pagina remonta el formulario
              // (key) para que los tome. Sin sincronizar campos con JS.
              onChange={(e) => {
                const params = new URLSearchParams();
                if (e.target.value) params.set("listingId", e.target.value);
                if (lead) params.set("leadId", lead.id);
                if (defaultCloserId) params.set("closer", defaultCloserId);
                router.push(`/operaciones/nueva?${params.toString()}`);
              }}
            >
              <option value="">Elegi una publicacion</option>
              {listings.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.code} · {l.propertyName} {l.unitLabel} · {money(l.priceCents, l.currency)}
                </option>
              ))}
            </Select>
          </Field>

          {listings.length === 0 ? (
            <Alert tone="warn">
              No hay publicaciones disponibles (publicadas, sin otra operacion en curso).
            </Alert>
          ) : null}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Comprador o inquilino" />
        <CardBody className="space-y-4">
          {lead ? (
            <Alert tone="info">
              Viene del prospecto <strong>{lead.fullName}</strong>
              {lead.contactId
                ? ": se usa su contacto ya cargado."
                : ": se va a crear un contacto con sus datos (nombre, email, telefono)."}
            </Alert>
          ) : null}

          <Field
            label={lead ? "O elegi otro contacto ya cargado" : "Contacto"}
            error={err("buyerId")}
            hint={lead ? "Dejalo en blanco para usar los datos del prospecto." : undefined}
          >
            <Select name="buyerId" defaultValue={v("buyerId")}>
              <option value="">{lead ? "Usar los datos del prospecto" : "Elegi un contacto"}</option>
              {contacts.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.displayName}
                </option>
              ))}
            </Select>
          </Field>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Condiciones" />
        <CardBody className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Precio"
              error={err("price")}
              hint={selectedListing ? `Publicado en ${money(selectedListing.priceCents, selectedListing.currency)}` : undefined}
            >
              <Input
                name="price"
                inputMode="decimal"
                defaultValue={v("price")}
                placeholder={
                  selectedListing ? String(selectedListing.priceCents / 100) : "0"
                }
              />
            </Field>
            <Field label="Moneda" error={err("currency")}>
              <Select name="currency" defaultValue={v("currency", selectedListing?.currency ?? "USD")}>
                {CURRENCIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Sena / reserva" error={err("deposit")} hint="Opcional">
              <Input name="deposit" inputMode="decimal" defaultValue={v("deposit")} placeholder="0" />
            </Field>
            <Field label="Fecha de la sena" error={err("depositDate")}>
              <Input type="date" name="depositDate" defaultValue={v("depositDate")} />
            </Field>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Honorarios comprador (%)" error={err("buyerCommissionPct")} hint="Opcional">
              <Input name="buyerCommissionPct" inputMode="decimal" defaultValue={v("buyerCommissionPct")} placeholder="3" />
            </Field>
            <Field
              label="Honorarios vendedor (%)"
              error={err("sellerCommissionPct")}
              hint={
                selectedListing?.commissionPct
                  ? `Por defecto de la publicacion: ${(selectedListing.commissionPct * 100).toString()}%`
                  : "Opcional"
              }
            >
              <Input
                name="sellerCommissionPct"
                inputMode="decimal"
                defaultValue={v(
                  "sellerCommissionPct",
                  selectedListing?.commissionPct ? String(selectedListing.commissionPct * 100) : "",
                )}
                placeholder="3"
              />
            </Field>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Closer (cerro la operacion)" error={err("agentId")}>
              <Select name="agentId" defaultValue={v("agentId", defaultCloserId ?? "")}>
                <option value="">Sin asignar</option>
                {agents.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.fullName}
                  </option>
                ))}
              </Select>
            </Field>
            <Field
              label="Captador (trajo la propiedad)"
              error={err("captorId")}
              hint="Por defecto, el agente de la publicacion"
            >
              <Select name="captorId" defaultValue={v("captorId", selectedListing?.agentId ?? "")}>
                <option value="">Sin asignar</option>
                {agents.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.fullName}
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Comision captador (%)"
              error={err("captorSharePct")}
              hint="Vacio = el default de la inmobiliaria"
            >
              <Input
                name="captorSharePct"
                inputMode="decimal"
                defaultValue={v("captorSharePct")}
                placeholder={String(orgDefaults.captorSharePct)}
              />
            </Field>
            <Field
              label="Comision closer (%)"
              error={err("closerSharePct")}
              hint="Vacio = el default de la inmobiliaria"
            >
              <Input
                name="closerSharePct"
                inputMode="decimal"
                defaultValue={v("closerSharePct")}
                placeholder={String(orgDefaults.closerSharePct)}
              />
            </Field>
          </div>

          <Field label="Notas" error={err("notes")}>
            <textarea
              name="notes"
              rows={3}
              defaultValue={v("notes")}
              className="block w-full rounded-lg border bg-[var(--surface)] px-3 py-2 text-sm placeholder:text-[var(--text-subtle)] focus:border-[var(--accent)] focus:outline-none"
              style={{ borderColor: "var(--border-strong)" }}
            />
          </Field>
        </CardBody>
      </Card>

      <div className="flex items-center justify-end gap-3">
        <Link href="/operaciones" className="text-sm font-medium" style={{ color: "var(--text-muted)" }}>
          Cancelar
        </Link>
        <SubmitButton />
      </div>
    </form>
  );
}

function SubmitButton() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" size="lg" disabled={pending}>
      <Save size={15} />
      {pending ? "Guardando..." : "Crear operacion"}
    </Button>
  );
}
