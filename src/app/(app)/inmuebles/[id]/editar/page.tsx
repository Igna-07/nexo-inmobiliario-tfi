import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { requireStaff } from "@/backend/auth/auth";
import { db } from "@/backend/database/db";
import { PageHeader } from "@/frontend/components/ui";
import { PropertyForm } from "../../property-form";

export const metadata: Metadata = { title: "Editar inmueble" };

export default async function EditarInmueblePage({
  params,
}: PageProps<"/inmuebles/[id]/editar">) {
  const session = await requireStaff();
  const { id } = await params;

  const property = await db.property.findFirst({
    where: { id, orgId: session.orgId },
  });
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

      <PageHeader title="Editar inmueble" subtitle={property.name} />

      <PropertyForm
        mode="edit"
        initial={{
          id: property.id,
          name: property.name,
          kind: property.kind,
          addressLine: property.addressLine,
          addressNumber: property.addressNumber ?? "",
          neighborhood: property.neighborhood ?? "",
          city: property.city,
          province: property.province ?? "",
          postalCode: property.postalCode ?? "",
          latitude: property.latitude?.toString() ?? "",
          longitude: property.longitude?.toString() ?? "",
          hoaName: property.hoaName ?? "",
          hoaContact: property.hoaContact ?? "",
          notes: property.notes ?? "",
        }}
      />
    </div>
  );
}
