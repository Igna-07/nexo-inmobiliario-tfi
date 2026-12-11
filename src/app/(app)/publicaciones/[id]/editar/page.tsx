import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { requireStaff } from "@/backend/auth/auth";
import {
  getListing,
  listStaffAgents,
  listUnitsForListing,
} from "@/backend/services/sales/listings";
import { toCents } from "@/shared/utils/money";
import { toDateInput } from "@/shared/utils/dates";
import { PageHeader } from "@/frontend/components/ui";
import { ListingForm } from "../../listing-form";

export const metadata: Metadata = { title: "Editar publicacion" };

export default async function EditarPublicacionPage({
  params,
}: PageProps<"/publicaciones/[id]/editar">) {
  const session = await requireStaff();
  const { id } = await params;

  const [listing, units, agents] = await Promise.all([
    getListing(session.orgId, id),
    listUnitsForListing(session.orgId),
    listStaffAgents(session.orgId),
  ]);
  if (!listing) notFound();

  return (
    <div className="mx-auto max-w-2xl">
      <Link
        href={`/publicaciones/${listing.id}`}
        className="mb-4 inline-flex items-center gap-1.5 text-xs font-medium"
        style={{ color: "var(--text-muted)" }}
      >
        <ArrowLeft size={14} />
        {listing.code}
      </Link>

      <PageHeader title="Editar publicacion" subtitle={listing.title} />

      <ListingForm
        mode="edit"
        initial={{
          id: listing.id,
          unitId: listing.unitId,
          operation: listing.operation,
          status: listing.status,
          price: String(toCents(listing.priceCents) / 100),
          currency: listing.currency,
          expenses:
            listing.expensesCents !== null
              ? String(toCents(listing.expensesCents) / 100)
              : "",
          title: listing.title,
          description: listing.description ?? "",
          photoUrls: listing.photoUrls ?? "",
          isPublic: listing.isPublic,
          exclusive: listing.exclusive,
          authorizationUntil: toDateInput(listing.authorizationUntil),
          commissionPct:
            listing.commissionPct !== null
              ? String(listing.commissionPct * 100)
              : "",
          agentId: listing.agentId ?? "",
        }}
        units={units.map((u) => ({
          id: u.id,
          label: u.label,
          propertyName: u.property.name,
          zone: u.property.neighborhood ?? u.property.city,
        }))}
        agents={agents.map((a) => ({ id: a.id, fullName: a.fullName }))}
      />
    </div>
  );
}
