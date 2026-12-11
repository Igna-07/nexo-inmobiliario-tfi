import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { requireStaff } from "@/backend/auth/auth";
import { db } from "@/backend/database/db";
import { addMonths, toDateInput, today } from "@/shared/utils/dates";
import { PageHeader } from "@/frontend/components/ui";
import { LeaseForm } from "../lease-form";
import { emptyLease } from "../form-values";

export const metadata: Metadata = { title: "Nuevo contrato" };

export default async function NuevoContratoPage({
  searchParams,
}: PageProps<"/contratos/nuevo">) {
  const session = await requireStaff();
  const params = await searchParams;
  const unitId = typeof params.unidad === "string" ? params.unidad : "";

  const [org, units, contacts] = await Promise.all([
    db.organization.findUniqueOrThrow({
      where: { id: session.orgId },
      select: {
        defaultCommissionRate: true,
        defaultPunitiveRate: true,
        defaultGraceDays: true,
        defaultDueDay: true,
      },
    }),
    db.unit.findMany({
      where: { orgId: session.orgId, status: { not: "INACTIVE" } },
      select: {
        id: true,
        label: true,
        status: true,
        property: { select: { name: true } },
      },
      orderBy: [{ property: { name: "asc" } }, { label: "asc" }],
    }),
    db.contact.findMany({
      where: { orgId: session.orgId, isVendor: false },
      select: { id: true, displayName: true },
      orderBy: { displayName: "asc" },
    }),
  ]);

  const now = today();

  // El plazo por defecto es de 24 meses, que es el mas habitual desde el DNU
  // 70/2023. El operador lo cambia si el contrato es de 36.
  const initial = emptyLease({
    startDate: toDateInput(now),
    endDate: toDateInput(addMonths(now, 24)),
    commissionRatePct: org.defaultCommissionRate * 100,
    punitiveRatePct: org.defaultPunitiveRate * 100,
    graceDays: org.defaultGraceDays,
    dueDay: org.defaultDueDay,
  });

  return (
    <div className="mx-auto max-w-4xl">
      <Link
        href="/contratos"
        className="mb-4 inline-flex items-center gap-1.5 text-xs font-medium"
        style={{ color: "var(--text-muted)" }}
      >
        <ArrowLeft size={14} />
        Contratos
      </Link>

      <PageHeader
        title="Nuevo contrato"
        subtitle="Define el alquiler, el ajuste, la cobranza y los honorarios"
      />

      <LeaseForm
        mode="create"
        initial={{ ...initial, unitId: unitId || initial.unitId }}
        units={units.map((u) => ({
          id: u.id,
          label: u.label,
          propertyName: u.property.name,
          occupied: u.status === "OCCUPIED",
        }))}
        contacts={contacts}
      />
    </div>
  );
}
