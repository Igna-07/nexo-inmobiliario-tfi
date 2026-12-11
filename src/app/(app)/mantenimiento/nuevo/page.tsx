import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { requireStaff } from "@/backend/auth/auth";
import { db } from "@/backend/database/db";
import { PageHeader } from "@/frontend/components/ui";
import { RequestForm } from "./request-form";

export const metadata: Metadata = { title: "Nuevo reclamo" };

export default async function NuevoReclamoPage({
  searchParams,
}: PageProps<"/mantenimiento/nuevo">) {
  const session = await requireStaff();
  const params = await searchParams;
  const unitId = typeof params.unidad === "string" ? params.unidad : "";

  const units = await db.unit.findMany({
    where: { orgId: session.orgId, status: { not: "INACTIVE" } },
    select: {
      id: true,
      label: true,
      status: true,
      property: { select: { name: true } },
    },
    orderBy: [{ property: { name: "asc" } }, { label: "asc" }],
  });

  return (
    <div className="mx-auto max-w-2xl">
      <Link
        href="/mantenimiento"
        className="mb-4 inline-flex items-center gap-1.5 text-xs font-medium"
        style={{ color: "var(--text-muted)" }}
      >
        <ArrowLeft size={14} />
        Mantenimiento
      </Link>

      <PageHeader
        title="Nuevo reclamo"
        subtitle="Lo que reporto el inquilino o detecto el equipo"
      />

      <RequestForm
        units={units.map((u) => ({
          id: u.id,
          label: `${u.property.name} · ${u.label}`,
          occupied: u.status === "OCCUPIED",
        }))}
        defaultUnitId={unitId}
      />
    </div>
  );
}
