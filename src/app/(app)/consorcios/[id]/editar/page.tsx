import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { requireStaff } from "@/backend/auth/auth";
import { db } from "@/backend/database/db";
import { toCents } from "@/shared/utils/money";
import { PageHeader } from "@/frontend/components/ui";
import { ConsortiumForm } from "../../consortium-form";

export const metadata: Metadata = { title: "Editar consorcio" };

export default async function EditarConsorcioPage({
  params,
}: PageProps<"/consorcios/[id]/editar">) {
  const session = await requireStaff();
  const { id } = await params;

  const consortium = await db.consortium.findFirst({ where: { id, orgId: session.orgId } });
  if (!consortium) notFound();

  const issuedCount = await db.consortiumLiquidation.count({
    where: { consortiumId: id, status: "ISSUED" },
  });

  return (
    <div className="mx-auto max-w-2xl">
      <Link
        href={`/consorcios/${consortium.id}`}
        className="mb-4 inline-flex items-center gap-1.5 text-xs font-medium"
        style={{ color: "var(--text-muted)" }}
      >
        <ArrowLeft size={14} />
        {consortium.name}
      </Link>

      <PageHeader title="Editar consorcio" subtitle={consortium.name} />

      <ConsortiumForm
        mode="edit"
        openingBalancesLocked={issuedCount > 0}
        initial={{
          id: consortium.id,
          name: consortium.name,
          cuit: consortium.cuit ?? "",
          addressLine: consortium.addressLine,
          city: consortium.city,
          reservePct: String(consortium.reserveRate * 100),
          lateInterestPct: String(consortium.lateInterestRate * 100),
          dueDay: String(consortium.dueDay),
          bankCbu: consortium.bankCbu ?? "",
          bankAlias: consortium.bankAlias ?? "",
          openingCash: String(toCents(consortium.openingCashCents) / 100),
          openingReserve: String(toCents(consortium.openingReserveCents) / 100),
          notes: consortium.notes ?? "",
        }}
      />
    </div>
  );
}
