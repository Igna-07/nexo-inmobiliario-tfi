import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { requireStaff } from "@/lib/auth";
import { db } from "@/lib/db";
import { toDateInput } from "@/lib/dates";
import { Alert, PageHeader } from "@/components/ui";
import { LeaseForm } from "../../lease-form";

export const metadata: Metadata = { title: "Editar contrato" };

export default async function EditarContratoPage({
  params,
}: PageProps<"/contratos/[id]/editar">) {
  const session = await requireStaff();
  const { id } = await params;

  const [lease, units, contacts] = await Promise.all([
    db.lease.findFirst({
      where: { id, orgId: session.orgId },
      include: {
        parties: { select: { contactId: true, role: true, isPrimary: true } },
        recurringCharges: { where: { isActive: true } },
        _count: { select: { adjustments: true, invoices: true } },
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

  if (!lease) notFound();

  const money = (c: bigint | null) =>
    c === null ? "" : (Number(c) / 100).toString();

  return (
    <div className="mx-auto max-w-4xl">
      <Link
        href={`/contratos/${lease.id}`}
        className="mb-4 inline-flex items-center gap-1.5 text-xs font-medium"
        style={{ color: "var(--text-muted)" }}
      >
        <ArrowLeft size={14} />
        {lease.number}
      </Link>

      <PageHeader title="Editar contrato" subtitle={lease.number} />

      {lease._count.adjustments > 0 || lease._count.invoices > 0 ? (
        <div className="mb-6">
          <Alert tone="warn" title="Este contrato ya tiene movimientos">
            Tiene {lease._count.invoices} cuota(s) emitida(s) y{" "}
            {lease._count.adjustments} ajuste(s) aplicado(s). Cambiar el alquiler
            inicial o el indice NO recalcula lo ya facturado, y el ancla del
            proximo ajuste se conserva. Para corregir un importe ya cobrado hay
            que anular el cobro y la cuota.
          </Alert>
        </div>
      ) : null}

      <LeaseForm
        mode="edit"
        units={units.map((u) => ({
          id: u.id,
          label: u.label,
          propertyName: u.property.name,
          occupied: u.status === "OCCUPIED",
        }))}
        contacts={contacts}
        initial={{
          id: lease.id,
          unitId: lease.unitId,
          startDate: toDateInput(lease.startDate),
          endDate: toDateInput(lease.endDate),
          moveInDate: toDateInput(lease.moveInDate),
          rent: money(lease.currentRentCents),
          currency: lease.currency,
          adjustmentIndex: lease.adjustmentIndex,
          adjustmentMonths: String(lease.adjustmentMonths),
          adjustmentFixedPct:
            lease.adjustmentFixedPct !== null
              ? String(lease.adjustmentFixedPct * 100)
              : "",
          dueDay: String(lease.dueDay),
          graceDays: String(lease.graceDays),
          punitiveRatePct: String(lease.punitiveRate * 100),
          commissionRatePct: String(lease.commissionRate * 100),
          commissionMode: lease.commissionMode,
          commissionFixed: money(lease.commissionFixedCents),
          deposit: money(lease.depositCents),
          depositMonths: String(lease.depositMonths),
          guaranteeKind: lease.guaranteeKind ?? "SURETY_BOND",
          guaranteeNotes: lease.guaranteeNotes ?? "",
          rentIncludesExpensas: lease.rentIncludesExpensas,
          notes: lease.notes ?? "",
          parties: lease.parties.map((p) => ({
            contactId: p.contactId,
            role: p.role,
          })),
          charges: lease.recurringCharges.map((c) => ({
            kind: c.kind,
            label: c.label,
            amount: (Number(c.amountCents) / 100).toString(),
            payableTo: c.payableTo,
          })),
        }}
      />
    </div>
  );
}
