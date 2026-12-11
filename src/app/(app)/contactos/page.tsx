import type { Metadata } from "next";
import Link from "next/link";
import { Plus, Search, Users } from "lucide-react";
import { requireStaff } from "@/backend/auth/auth";
import {
  getContactTotals,
  listContacts,
  type ContactRoleFilter,
} from "@/backend/services/properties/portfolio";
import { formatMoney } from "@/shared/utils/money";
import {
  Badge,
  Card,
  EmptyState,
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

export const metadata: Metadata = { title: "Contactos" };

const FILTERS: { key: ContactRoleFilter; label: string }[] = [
  { key: "todos", label: "Todos" },
  { key: "propietarios", label: "Propietarios" },
  { key: "inquilinos", label: "Inquilinos" },
  { key: "garantes", label: "Garantes" },
  { key: "proveedores", label: "Proveedores" },
];

export default async function ContactosPage({
  searchParams,
}: PageProps<"/contactos">) {
  const session = await requireStaff();
  const params = await searchParams;

  const rol = (
    typeof params.rol === "string" &&
    FILTERS.some((f) => f.key === params.rol)
      ? params.rol
      : "todos"
  ) as ContactRoleFilter;
  const search = typeof params.q === "string" ? params.q : "";

  const [contacts, totals] = await Promise.all([
    listContacts(session.orgId, rol, search),
    getContactTotals(session.orgId),
  ]);

  const money = (c: number) => formatMoney(c, { hideDecimals: true });

  return (
    <>
      <PageHeader
        title="Contactos"
        subtitle="Propietarios, inquilinos, garantes y proveedores en una sola ficha"
        action={
          <LinkButton
            href={rol === "todos" ? "/contactos/nuevo" : `/contactos/nuevo?rol=${rol}`}
            variant="primary"
          >
            <Plus size={15} />
            Nuevo contacto
          </LinkButton>
        }
      />

      <div className="stagger mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Propietarios" value={totals.owners} tone="accent" />
        <Stat label="Inquilinos" value={totals.tenants} />
        <Stat label="Garantes" value={totals.guarantors} />
        <Stat label="Proveedores" value={totals.vendors} />
      </div>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <nav className="flex flex-wrap gap-1.5">
          {FILTERS.map((f) => {
            const active = rol === f.key;
            return (
              <Link
                key={f.key}
                href={f.key === "todos" ? "/contactos" : `/contactos?rol=${f.key}`}
                className={cn(
                  "rounded-lg px-3 py-1.5 text-xs font-medium transition-colors",
                  !active && "hover:bg-[var(--surface-2)]",
                )}
                style={
                  active
                    ? {
                        background: "var(--accent-soft)",
                        color: "var(--accent-text)",
                      }
                    : { color: "var(--text-muted)" }
                }
              >
                {f.label}
              </Link>
            );
          })}
        </nav>

        <form className="relative">
          {rol !== "todos" ? (
            <input type="hidden" name="rol" value={rol} />
          ) : null}
          <Search
            size={14}
            className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2"
            style={{ color: "var(--text-subtle)" }}
          />
          <input
            name="q"
            defaultValue={search}
            placeholder="Buscar por nombre, documento o email"
            className="h-9 w-72 rounded-lg border bg-[var(--surface)] pl-9 text-sm placeholder:text-[var(--text-subtle)] focus:border-[var(--accent)] focus:outline-none"
            style={{ borderColor: "var(--border-strong)" }}
          />
        </form>
      </div>

      <Card>
        {contacts.length === 0 ? (
          <EmptyState
            title="No hay contactos que coincidan"
            description={
              search || rol !== "todos"
                ? "Proba quitando el filtro o cambiando la busqueda."
                : "Todavia no se cargo ningun contacto."
            }
            icon={<Users size={28} />}
            action={
              <LinkButton href="/contactos/nuevo" variant="primary">
                <Plus size={15} />
                Crear el primero
              </LinkButton>
            }
          />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Nombre</Th>
                <Th>Documento</Th>
                <Th>Contacto</Th>
                <Th>Roles</Th>
                <Th align="center">Vinculos</Th>
                <Th align="right">Mensual</Th>
              </tr>
            </thead>
            <tbody>
              {contacts.map((c) => (
                <Tr key={c.id}>
                  <Td>
                    <Link
                      href={`/contactos/${c.id}`}
                      className="text-[13px] font-medium hover:underline"
                    >
                      {c.displayName}
                    </Link>
                    <p className="text-xs" style={{ color: "var(--text-subtle)" }}>
                      {c.kind === "COMPANY" ? "Empresa" : "Persona fisica"}
                    </p>
                  </Td>

                  <Td>
                    {c.docNumber ? (
                      <span className="tnum text-xs">
                        {c.docType} {c.docNumber}
                      </span>
                    ) : (
                      <span className="text-xs" style={{ color: "var(--text-subtle)" }}>
                        —
                      </span>
                    )}
                  </Td>

                  <Td>
                    <p className="text-xs">{c.email ?? "—"}</p>
                    <p className="tnum text-xs" style={{ color: "var(--text-muted)" }}>
                      {c.phone ?? ""}
                    </p>
                  </Td>

                  <Td>
                    <div className="flex flex-wrap gap-1">
                      {c.roles.owner ? <Badge tone="accent">Propietario</Badge> : null}
                      {c.roles.tenant ? <Badge tone="info">Inquilino</Badge> : null}
                      {c.roles.guarantor ? <Badge tone="warn">Garante</Badge> : null}
                      {c.roles.vendor ? <Badge tone="neutral">Proveedor</Badge> : null}
                    </div>
                  </Td>

                  <Td align="center">
                    <span className="tnum text-xs">
                      {c.ownedUnits > 0
                        ? `${c.ownedUnits} ${c.ownedUnits === 1 ? "unidad" : "unidades"}`
                        : c.activeLeases > 0
                          ? `${c.activeLeases} ${c.activeLeases === 1 ? "contrato" : "contratos"}`
                          : "—"}
                    </span>
                  </Td>

                  <Td align="right">
                    {c.monthlyCents > 0 ? (
                      <Money className="text-[13px] font-medium">
                        {money(c.monthlyCents)}
                      </Money>
                    ) : (
                      <span className="text-xs" style={{ color: "var(--text-subtle)" }}>
                        —
                      </span>
                    )}
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      <p className="mt-3 text-xs" style={{ color: "var(--text-subtle)" }}>
        {contacts.length} {contacts.length === 1 ? "contacto" : "contactos"}
      </p>
    </>
  );
}
