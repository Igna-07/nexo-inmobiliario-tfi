import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { requireStaff } from "@/backend/auth/auth";
import { listAvailableUnits } from "@/backend/services/sales/crm";
import { listActiveListingOptions, listStaffAgents } from "@/backend/services/sales/listings";
import { formatMoney } from "@/shared/utils/money";
import { PageHeader } from "@/frontend/components/ui";
import { LeadForm } from "./lead-form";
import { emptyLead } from "../form-values";

export const metadata: Metadata = { title: "Nuevo prospecto" };

export default async function NuevoProspectoPage({
  searchParams,
}: PageProps<"/prospectos/nuevo">) {
  const session = await requireStaff();
  const params = await searchParams;
  const unitId = typeof params.unidad === "string" ? params.unidad : "";

  const [units, listings, agents] = await Promise.all([
    listAvailableUnits(session.orgId),
    listActiveListingOptions(session.orgId),
    listStaffAgents(session.orgId),
  ]);

  return (
    <div className="mx-auto max-w-2xl">
      <Link
        href="/prospectos"
        className="mb-4 inline-flex items-center gap-1.5 text-xs font-medium"
        style={{ color: "var(--text-muted)" }}
      >
        <ArrowLeft size={14} />
        Prospectos
      </Link>

      <PageHeader
        title="Nuevo prospecto"
        subtitle="Alguien que pregunto por una unidad"
      />

      <LeadForm
        mode="create"
        initial={emptyLead(unitId)}
        units={units.map((u) => ({
          id: u.id,
          label:
            `${u.property.name} · ${u.label}` +
            (u.listPriceCents
              ? ` · ${formatMoney(Number(u.listPriceCents), { hideDecimals: true })}`
              : ""),
        }))}
        listings={listings.map((l) => ({ id: l.id, label: `${l.code} · ${l.title}` }))}
        agents={agents.map((a) => ({ id: a.id, fullName: a.fullName }))}
      />
    </div>
  );
}
