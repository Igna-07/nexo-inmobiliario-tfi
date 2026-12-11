import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { requireStaff } from "@/backend/auth/auth";
import { db } from "@/backend/database/db";
import { listListingsForDeal, listContactsForDeal, getLeadForDealPrefill } from "@/backend/services/sales/deals";
import { listStaffAgents } from "@/backend/services/sales/listings";
import { PageHeader } from "@/frontend/components/ui";
import { DealForm } from "./deal-form";

export const metadata: Metadata = { title: "Nueva operacion" };

export default async function NuevaOperacionPage({
  searchParams,
}: PageProps<"/operaciones/nueva">) {
  const session = await requireStaff();
  const params = await searchParams;
  const listingId = typeof params.listingId === "string" ? params.listingId : "";
  const leadIdParam = typeof params.leadId === "string" ? params.leadId : "";
  const closerParam = typeof params.closer === "string" ? params.closer : "";

  const [listings, contacts, agents, lead, org] = await Promise.all([
    listListingsForDeal(session.orgId),
    listContactsForDeal(session.orgId),
    listStaffAgents(session.orgId),
    leadIdParam ? getLeadForDealPrefill(session.orgId, leadIdParam) : Promise.resolve(null),
    db.organization.findUniqueOrThrow({
      where: { id: session.orgId },
      select: { defaultCaptorSharePct: true, defaultCloserSharePct: true },
    }),
  ]);

  // Si vino de un prospecto con una publicacion puntual asociada y no se paso
  // ?listingId=, se usa esa como default.
  const defaultListingId = listingId || lead?.listingId || "";
  // Closer por defecto: el elegido en "Pasar al closer" o, si no, el vendedor
  // que venia atendiendo al prospecto. Solo si es del equipo.
  const closerCandidate = closerParam || lead?.closerId || lead?.assignedToId || "";
  const defaultCloserId = agents.some((a) => a.id === closerCandidate) ? closerCandidate : "";

  return (
    <div className="mx-auto max-w-2xl">
      <Link
        href="/operaciones"
        className="mb-4 inline-flex items-center gap-1.5 text-xs font-medium"
        style={{ color: "var(--text-muted)" }}
      >
        <ArrowLeft size={14} />
        Operaciones
      </Link>

      <PageHeader title="Nueva operacion" subtitle="Reserva, boleto o venta sobre una publicacion" />

      <DealForm
        // Remonta el formulario al cambiar de publicacion: los campos no
        // controlados toman los valores por defecto de la nueva.
        key={defaultListingId}
        listings={listings}
        contacts={contacts}
        agents={agents}
        defaultListingId={defaultListingId}
        lead={lead}
        defaultCloserId={defaultCloserId}
        orgDefaults={{
          captorSharePct: org.defaultCaptorSharePct * 100,
          closerSharePct: org.defaultCloserSharePct * 100,
        }}
      />
    </div>
  );
}
