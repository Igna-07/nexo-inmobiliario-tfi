import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { requireStaff } from "@/backend/auth/auth";
import { db } from "@/backend/database/db";
import { toDateInput, today } from "@/shared/utils/dates";
import { PageHeader } from "@/frontend/components/ui";
import { UnitForm } from "../../../../unit-form";

export const metadata: Metadata = { title: "Editar unidad" };

export default async function EditarUnidadPage({
  params,
}: PageProps<"/inmuebles/[id]/unidades/[unitId]/editar">) {
  const session = await requireStaff();
  const { id, unitId } = await params;

  const [unit, owners] = await Promise.all([
    db.unit.findFirst({
      where: { id: unitId, propertyId: id, orgId: session.orgId },
      include: {
        property: { select: { id: true, name: true } },
        ownerships: {
          where: { endDate: null },
          select: { ownerId: true, share: true },
        },
      },
    }),
    db.contact.findMany({
      where: { orgId: session.orgId, isOwner: true },
      select: { id: true, displayName: true },
      orderBy: { displayName: "asc" },
    }),
  ]);

  if (!unit) notFound();

  return (
    <div className="mx-auto max-w-3xl">
      <Link
        href={`/inmuebles/${unit.property.id}`}
        className="mb-4 inline-flex items-center gap-1.5 text-xs font-medium"
        style={{ color: "var(--text-muted)" }}
      >
        <ArrowLeft size={14} />
        {unit.property.name}
      </Link>

      <PageHeader
        title={`Unidad ${unit.label}`}
        subtitle={unit.property.name}
      />

      <UnitForm
        mode="edit"
        propertyName={unit.property.name}
        owners={owners}
        initial={{
          id: unit.id,
          propertyId: unit.property.id,
          label: unit.label,
          kind: unit.kind,
          status: unit.status,
          rooms: unit.rooms?.toString() ?? "",
          bedrooms: unit.bedrooms?.toString() ?? "",
          bathrooms: unit.bathrooms?.toString() ?? "",
          floor: unit.floor ?? "",
          areaTotalM2: unit.areaTotalM2?.toString() ?? "",
          areaCoveredM2: unit.areaCoveredM2?.toString() ?? "",
          hasGarage: unit.hasGarage,
          furnished: unit.furnished,
          petsAllowed: unit.petsAllowed,
          amenities: unit.amenities ?? "",
          listPrice: unit.listPriceCents
            ? (Number(unit.listPriceCents) / 100).toString()
            : "",
          cadastralId: unit.cadastralId ?? "",
          notes: unit.notes ?? "",
          ownerships: unit.ownerships.map((o) => ({
            ownerId: o.ownerId,
            sharePct: (o.share * 100).toString(),
          })),
          ownershipFrom: toDateInput(today()),
        }}
      />
    </div>
  );
}
