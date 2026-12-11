import type { Metadata } from "next";
import Link from "next/link";
import { ListTree, PlusCircle } from "lucide-react";
import { requireStaff } from "@/backend/auth/auth";
import { PageHeader, LinkButton, cn } from "@/frontend/components/ui";
import { FondosView } from "./fondos-view";
import { BalanceView } from "./balance-view";
import { ResultadosView } from "./resultados-view";
import { DiarioView } from "./diario-view";

export const metadata: Metadata = { title: "Contabilidad" };

const VISTAS = [
  { key: "fondos", label: "Fondos de terceros" },
  { key: "balance", label: "Balance de sumas y saldos" },
  { key: "resultados", label: "Estado de resultados" },
  { key: "diario", label: "Libro diario" },
] as const;

type Vista = (typeof VISTAS)[number]["key"];

/**
 * Pantalla de contabilidad (ROADMAP 3.1). Pestanas por query param, sin JS de
 * cliente: cada una es un link normal, asi que funciona con el boton "atras"
 * del navegador y se puede compartir por URL.
 *
 * "Fondos de terceros" es la vista por defecto a proposito: es el control mas
 * importante para quien administra plata ajena, no el mas tecnico (el balance
 * de sumas y saldos es el que le importa a un contador, no al dueño de la
 * inmobiliaria).
 */
export default async function ContabilidadPage({
  searchParams,
}: PageProps<"/contabilidad">) {
  const session = await requireStaff();
  const params = await searchParams;

  const vistaParam = typeof params.vista === "string" ? params.vista : "";
  const vista: Vista = VISTAS.some((v) => v.key === vistaParam)
    ? (vistaParam as Vista)
    : "fondos";

  return (
    <>
      <PageHeader
        title="Contabilidad"
        subtitle="Partida doble de la organizacion y control de fondos de terceros"
        action={
          <div className="flex gap-2">
            <LinkButton href="/contabilidad/cuentas" variant="secondary">
              <ListTree size={14} />
              Plan de cuentas
            </LinkButton>
            <LinkButton href="/contabilidad/asientos/nuevo">
              <PlusCircle size={14} />
              Asiento manual
            </LinkButton>
          </div>
        }
      />

      <nav
        className="mb-6 flex gap-1 border-b"
        style={{ borderColor: "var(--border)" }}
        aria-label="Vistas de contabilidad"
      >
        {VISTAS.map((v) => (
          <Link
            key={v.key}
            href={`/contabilidad?vista=${v.key}`}
            className={cn(
              "-mb-px border-b-2 px-3 py-2.5 text-sm font-medium",
              v.key === vista
                ? "border-[var(--accent)] text-[var(--text)]"
                : "border-transparent text-[var(--text-muted)] hover:text-[var(--text)]",
            )}
          >
            {v.label}
          </Link>
        ))}
      </nav>

      {vista === "fondos" ? (
        <FondosView orgId={session.orgId} />
      ) : vista === "balance" ? (
        <BalanceView orgId={session.orgId} params={params} />
      ) : vista === "resultados" ? (
        <ResultadosView orgId={session.orgId} params={params} />
      ) : (
        <DiarioView orgId={session.orgId} params={params} role={session.role} />
      )}
    </>
  );
}
