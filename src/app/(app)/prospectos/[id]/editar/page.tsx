import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { requireStaff } from "@/backend/auth/auth";
import { getLead, listAvailableUnits } from "@/backend/services/sales/crm";
import { listActiveListingOptions, listStaffAgents } from "@/backend/services/sales/listings";
import { formatMoney, toCents } from "@/shared/utils/money";
import { PageHeader } from "@/frontend/components/ui";
import { LeadForm } from "../../nuevo/lead-form";

export const metadata: Metadata = { title: "Editar prospecto" };

export default async function EditarProspectoPage({
  params,
}: PageProps<"/prospectos/[id]/editar">) {
  const session = await requireStaff();
  const { id } = await params;

  const [lead, units, listings, agents] = await Promise.all([
    getLead(session.orgId, id),
    listAvailableUnits(session.orgId),
    listActiveListingOptions(session.orgId),
    listStaffAgents(session.orgId),
  ]);
  if (!lead) notFound();

  return (
    <div className="mx-auto max-w-2xl">
      <Link
        href={`/prospectos/${lead.id}`}
        className="mb-4 inline-flex items-center gap-1.5 text-xs font-medium"
        style={{ color: "var(--text-muted)" }}
      >
        <ArrowLeft size={14} />
        {lead.fullName}
      </Link>

      <PageHeader title="Editar prospecto" subtitle={lead.fullName} />

      <LeadForm
        mode="edit"
        initial={{
          id: lead.id,
          fullName: lead.fullName,
          email: lead.email ?? "",
          phone: lead.phone ?? "",
          source: lead.source,
          interest: lead.interest,
          unitId: lead.unitId ?? "",
          budget: lead.budgetCents !== null ? String(toCents(lead.budgetCents) / 100) : "",
          budgetCurrency: lead.budgetCurrency,
          searchKinds: lead.searchKinds ? lead.searchKinds.split(",") : [],
          searchZones: lead.searchZones ?? "",
          minBedrooms: lead.minBedrooms !== null ? String(lead.minBedrooms) : "",
          listingId: lead.listingId ?? "",
          assignedToId: lead.assignedToId ?? "",
          message: lead.message ?? "",
        }}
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
