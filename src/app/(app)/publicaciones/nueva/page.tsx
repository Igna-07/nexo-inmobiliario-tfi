import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { requireStaff } from "@/backend/auth/auth";
import { listStaffAgents, listUnitsForListing } from "@/backend/services/sales/listings";
import { PageHeader } from "@/frontend/components/ui";
import { ListingForm } from "../listing-form";
import { emptyListing } from "../form-values";

export const metadata: Metadata = { title: "Nueva publicacion" };

export default async function NuevaPublicacionPage() {
  const session = await requireStaff();

  const [units, agents] = await Promise.all([
    listUnitsForListing(session.orgId),
    listStaffAgents(session.orgId),
  ]);

  return (
    <div className="mx-auto max-w-2xl">
      <Link
        href="/publicaciones"
        className="mb-4 inline-flex items-center gap-1.5 text-xs font-medium"
        style={{ color: "var(--text-muted)" }}
      >
        <ArrowLeft size={14} />
        Publicaciones
      </Link>

      <PageHeader
        title="Nueva publicacion"
        subtitle="Una unidad en venta o alquiler"
      />

      <ListingForm
        mode="create"
        initial={emptyListing()}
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
