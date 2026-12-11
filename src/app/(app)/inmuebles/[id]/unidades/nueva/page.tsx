import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { requireStaff } from "@/backend/auth/auth";
import { db } from "@/backend/database/db";
import { PageHeader } from "@/frontend/components/ui";
import { UnitForm } from "../../../unit-form";
import { emptyUnit } from "../../../form-values";

export const metadata: Metadata = { title: "Nueva unidad" };

export default async function NuevaUnidadPage({
  params,
}: PageProps<"/inmuebles/[id]/unidades/nueva">) {
  const session = await requireStaff();
  const { id } = await params;

  const [property, owners] = await Promise.all([
    db.property.findFirst({
      where: { id, orgId: session.orgId },
      select: { id: true, name: true },
    }),
    db.contact.findMany({
      where: { orgId: session.orgId, isOwner: true },
      select: { id: true, displayName: true },
      orderBy: { displayName: "asc" },
    }),
  ]);

  if (!property) notFound();

  return (
    <div className="mx-auto max-w-3xl">
      <Link
        href={`/inmuebles/${property.id}`}
        className="mb-4 inline-flex items-center gap-1.5 text-xs font-medium"
        style={{ color: "var(--text-muted)" }}
      >
        <ArrowLeft size={14} />
        {property.name}
      </Link>

      <PageHeader title="Nueva unidad" subtitle={property.name} />

      <UnitForm
        mode="create"
        initial={emptyUnit(property.id)}
        owners={owners}
        propertyName={property.name}
      />
    </div>
  );
}
