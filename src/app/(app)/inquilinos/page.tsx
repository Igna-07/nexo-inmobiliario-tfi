import type { Metadata } from "next";
import Link from "next/link";
import { KeyRound, UserPlus, Users } from "lucide-react";
import { requireStaff } from "@/backend/auth/auth";
import { formatDate } from "@/shared/utils/dates";
import { formatMoney } from "@/shared/utils/money";
import { listTenants, tenantTotals } from "@/backend/services/rentals/tenants";
import {
  Badge,
  Card,
  CardHeader,
  EmptyState,
  Input,
  LinkButton,
  Money,
  PageHeader,
  Stat,
  Table,
  Td,
  Th,
  Tr,
  cn,
} from "@/frontend/components/ui";
import { PinButton } from "./pin-button";

export const metadata: Metadata = { title: "Inquilinos" };

const FILTERS = [
  { key: "todos", label: "Todos" },
  { key: "con-contrato", label: "Con contrato" },
  { key: "sin-contrato", label: "Sin contrato" },
  { key: "con-deuda", label: "Con deuda" },
  { key: "sin-acceso", label: "Sin acceso" },
] as const;

/**
 * La cartera vista desde la persona: quien vive donde, cuanto debe y si puede
 * entrar al portal. El resto del sistema mira lo mismo desde el contrato.
 */
export default async function InquilinosPage({
  searchParams,
}: PageProps<"/inquilinos">) {
  const session = await requireStaff();
  const params = await searchParams;
  const focus = typeof params.filtro === "string" ? params.filtro : "todos";
  const search = typeof params.q === "string" ? params.q : "";

  const tenants = await listTenants(session.orgId, { focus, search });
  const totals = tenantTotals(await listTenants(session.orgId));
  const canManagePin = session.role === "ADMIN" || session.role === "MANAGER";

  const href = (key: string) => {
    const p = new URLSearchParams();
    if (key !== "todos") p.set("filtro", key);
    if (search) p.set("q", search);
    const qs = p.toString();
    return qs ? `/inquilinos?${qs}` : "/inquilinos";
  };

  return (
    <>
      <PageHeader
        title="Inquilinos"
        subtitle="Quien vive en cada departamento"
        action={
          <LinkButton href="/inquilinos/nuevo">
            <UserPlus size={15} />
            Nuevo inquilino
          </LinkButton>
        }
      />

      <div className="stagger mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Inquilinos" value={totals.total} hint={`${totals.withLease} con contrato`} />
        <Stat
          label="Sin contrato"
          value={totals.withoutLease}
          hint={totals.withoutLease > 0 ? "Les falta cargarles el contrato" : "Todos tienen"}
          tone={totals.withoutLease > 0 ? "warn" : "ok"}
        />
        <Stat
          label="Con deuda vencida"
          value={totals.inDebt}
          hint={formatMoney(totals.overdueCents, { hideDecimals: true })}
          tone={totals.inDebt > 0 ? "danger" : "ok"}
        />
        <Stat
          label="Sin acceso al portal"
          value={totals.withoutAccess}
          hint={totals.withoutAccess > 0 ? "Generales un PIN" : "Todos pueden entrar"}
          tone={totals.withoutAccess > 0 ? "warn" : "ok"}
        />
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <nav className="flex flex-wrap gap-1.5">
          {FILTERS.map((f) => {
            const active = focus === f.key;
            return (
              <Link
                key={f.key}
                href={href(f.key)}
                className={cn(
                  "rounded-lg px-3 py-1.5 text-xs font-medium transition-colors",
                  !active && "hover:bg-[var(--surface-2)]",
                )}
                style={
                  active
                    ? { background: "var(--accent-soft)", color: "var(--accent-text)" }
                    : { color: "var(--text-muted)" }
                }
              >
                {f.label}
              </Link>
            );
          })}
        </nav>

        <form action="/inquilinos" className="ml-auto flex items-center gap-2">
          {focus !== "todos" ? <input type="hidden" name="filtro" value={focus} /> : null}
          <Input
            name="q"
            defaultValue={search}
            placeholder="Nombre, documento o departamento"
            className="w-64"
          />
        </form>
      </div>

      <Card>
        <CardHeader
          title="Cartera"
          subtitle={`${tenants.length} ${tenants.length === 1 ? "inquilino" : "inquilinos"}`}
        />
        {tenants.length === 0 ? (
          <EmptyState
            title="No hay inquilinos"
            description={
              search || focus !== "todos"
                ? "Proba con otro filtro o otra busqueda."
                : "Carga el primero y asignale su departamento."
            }
            icon={<Users size={28} />}
          />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Inquilino</Th>
                <Th>Departamento</Th>
                <Th>Contrato</Th>
                <Th align="right">Saldo</Th>
                <Th>Acceso</Th>
              </tr>
            </thead>
            <tbody>
              {tenants.map((t) => (
                <Tr key={t.contactId}>
                  <Td>
                    <Link
                      href={`/contactos/${t.contactId}`}
                      className="font-medium hover:underline"
                    >
                      {t.displayName}
                    </Link>
                    <span className="mt-0.5 block text-xs" style={{ color: "var(--text-muted)" }}>
                      {[t.docNumber, t.phone].filter(Boolean).join(" · ") || "Sin documento"}
                    </span>
                  </Td>

                  <Td>
                    {t.home ? (
                      <>
                        <span className="block">{t.home.propertyName}</span>
                        <span
                          className="mt-0.5 block text-xs"
                          style={{ color: "var(--text-muted)" }}
                        >
                          {t.home.floor ? `Piso ${t.home.floor}` : "Sin piso"}
                          {t.home.number ? ` · Depto ${t.home.number}` : ` · ${t.home.unitLabel}`}
                        </span>
                      </>
                    ) : (
                      <Badge tone="warn">Sin departamento</Badge>
                    )}
                  </Td>

                  <Td>
                    {t.home ? (
                      <>
                        <Link
                          href={`/contratos/${t.home.leaseId}`}
                          className="hover:underline"
                        >
                          {t.home.leaseNumber}
                        </Link>
                        <span
                          className="mt-0.5 block text-xs"
                          style={{ color: "var(--text-muted)" }}
                        >
                          hasta {formatDate(t.home.endDate)}
                        </span>
                      </>
                    ) : (
                      <LinkButton href="/contratos/nuevo" variant="secondary" size="sm">
                        Cargar contrato
                      </LinkButton>
                    )}
                  </Td>

                  <Td align="right">
                    {t.balanceCents > 0 ? (
                      <>
                        <Money tone={t.overdueCents > 0 ? "danger" : undefined}>
                          {formatMoney(t.balanceCents, { hideDecimals: true })}
                        </Money>
                        {t.overdueCents > 0 ? (
                          <span className="mt-0.5 block">
                            <Badge tone="danger">Vencido</Badge>
                          </span>
                        ) : null}
                      </>
                    ) : (
                      <span className="text-xs" style={{ color: "var(--text-subtle)" }}>
                        Al dia
                      </span>
                    )}
                  </Td>

                  <Td>
                    {canManagePin ? (
                      <PinButton
                        contactId={t.contactId}
                        hasPin={t.access.hasPin}
                        disabledReason={
                          t.docNumber ? null : "Cargale el documento para darle PIN"
                        }
                      />
                    ) : t.access.hasPin ? (
                      <span
                        className="inline-flex items-center gap-1.5 text-xs"
                        style={{ color: "var(--text-muted)" }}
                      >
                        <KeyRound size={13} />
                        Con PIN
                      </span>
                    ) : (
                      <Badge tone="warn">Sin acceso</Badge>
                    )}
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  );
}
