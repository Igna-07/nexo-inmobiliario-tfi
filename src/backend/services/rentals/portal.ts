import { db } from "@/backend/database/db";
import { startOfDayUTC, today } from "@/shared/utils/dates";
import { type Cents, sumBy } from "@/shared/utils/money";
import { getOpenItems } from "@/backend/services/finance/collections";

/**
 * PORTALES DE INQUILINO Y PROPIETARIO
 *
 * Estas consultas son las mas sensibles del sistema: las ejecuta gente de
 * afuera de la inmobiliaria. La regla es absoluta y no admite excepciones:
 *
 *   TODA consulta filtra por orgId Y por contactId, ambos tomados de la sesion
 *   firmada. Nunca de la URL, nunca de un parametro.
 *
 * Un portal donde el id del contrato viaja en la URL y se consulta sin
 * verificar de quien es, deja que cualquier inquilino lea la cuenta corriente
 * de cualquier otro cambiando un numero. Por eso las funciones de aca no
 * reciben ids de recursos: reciben la identidad y devuelven lo que le
 * corresponde.
 */

// ---------------------------------------------------------------------------
//  INQUILINO
// ---------------------------------------------------------------------------

export interface TenantPortalData {
  contactName: string;
  leases: {
    id: string;
    number: string;
    propertyName: string;
    unitLabel: string;
    address: string;
    startDate: Date;
    endDate: Date;
    currentRentCents: Cents;
    adjustmentIndex: string;
    nextAdjustmentDate: Date | null;
    dueDay: number;
    monthlyTotalCents: Cents;
    charges: { label: string; amountCents: Cents }[];
  }[];
  balanceCents: Cents;
  overdueCents: Cents;
  openItems: {
    label: string;
    balanceCents: Cents;
    dueDate: Date;
    invoiceNumber: string;
    isOverdue: boolean;
  }[];
  invoices: {
    id: string;
    number: string;
    periodYear: number;
    periodMonth: number;
    dueDate: Date;
    totalCents: Cents;
    paidCents: Cents;
    status: string;
  }[];
  payments: {
    id: string;
    receiptNumber: string | null;
    paymentDate: Date;
    amountCents: Cents;
    method: string;
  }[];
  requests: {
    id: string;
    number: string;
    title: string;
    status: string;
    priority: string;
    openedAt: Date;
    resolvedAt: Date | null;
  }[];
}

/**
 * Todo lo que ve un inquilino, en una consulta.
 *
 * Recibe `contactId` de la sesion. Si esa persona no tiene contratos, devuelve
 * listas vacias: no lanza, porque un inquilino cuyo contrato termino sigue
 * pudiendo entrar a ver su historial.
 */
export async function getTenantPortal(
  orgId: string,
  contactId: string,
): Promise<TenantPortalData | null> {
  const contact = await db.contact.findFirst({
    where: { id: contactId, orgId },
    select: { displayName: true },
  });
  if (!contact) return null;

  const leases = await db.lease.findMany({
    where: {
      orgId,
      parties: { some: { contactId, role: "TENANT" } },
    },
    include: {
      unit: { include: { property: true } },
      recurringCharges: { where: { isActive: true } },
    },
    orderBy: { startDate: "desc" },
  });

  const leaseIds = leases.map((l) => l.id);
  const now = today();

  const [invoices, payments, requests] = await Promise.all([
    leaseIds.length
      ? db.invoice.findMany({
          where: { leaseId: { in: leaseIds }, status: { not: "VOID" } },
          orderBy: [{ periodYear: "desc" }, { periodMonth: "desc" }],
          take: 24,
          select: {
            id: true,
            number: true,
            periodYear: true,
            periodMonth: true,
            dueDate: true,
            totalCents: true,
            paidCents: true,
            status: true,
          },
        })
      : [],

    leaseIds.length
      ? db.payment.findMany({
          where: { leaseId: { in: leaseIds }, status: { not: "VOID" } },
          orderBy: { paymentDate: "desc" },
          take: 24,
          select: {
            id: true,
            receiptNumber: true,
            paymentDate: true,
            amountCents: true,
            method: true,
          },
        })
      : [],

    // Reclamos de las unidades que alquila, no solo los que reporto el: si lo
    // cargo un operador por telefono, tambien le corresponde verlo.
    leaseIds.length
      ? db.maintenanceRequest.findMany({
          where: {
            orgId,
            unitId: { in: leases.map((l) => l.unitId) },
          },
          orderBy: { openedAt: "desc" },
          take: 20,
          select: {
            id: true,
            number: true,
            title: true,
            status: true,
            priority: true,
            openedAt: true,
            resolvedAt: true,
          },
        })
      : [],
  ]);

  // El saldo se calcula con el mismo motor que usa el panel interno: el
  // inquilino tiene que ver exactamente el mismo numero que la inmobiliaria.
  const allOpen = (
    await Promise.all(leaseIds.map((id) => getOpenItems(id)))
  ).flat();

  return {
    contactName: contact.displayName,
    leases: leases.map((l) => ({
      id: l.id,
      number: l.number,
      propertyName: l.unit.property.name,
      unitLabel: l.unit.label,
      address: `${l.unit.property.addressLine} ${l.unit.property.addressNumber ?? ""}${
        l.unit.property.neighborhood ? `, ${l.unit.property.neighborhood}` : ""
      }`,
      startDate: l.startDate,
      endDate: l.endDate,
      currentRentCents: Number(l.currentRentCents),
      adjustmentIndex: l.adjustmentIndex,
      nextAdjustmentDate: l.nextAdjustmentDate,
      dueDay: l.dueDay,
      monthlyTotalCents:
        Number(l.currentRentCents) +
        sumBy(l.recurringCharges, (c) => Number(c.amountCents)),
      charges: l.recurringCharges.map((c) => ({
        label: c.label,
        amountCents: Number(c.amountCents),
      })),
    })),
    balanceCents: sumBy(allOpen, (i) => i.balanceCents),
    overdueCents: sumBy(allOpen, (i) =>
      startOfDayUTC(i.dueDate) < now ? i.balanceCents : 0,
    ),
    openItems: allOpen.map((i) => ({
      label: i.label,
      balanceCents: i.balanceCents,
      dueDate: i.dueDate,
      invoiceNumber: i.invoiceNumber,
      isOverdue: startOfDayUTC(i.dueDate) < now,
    })),
    invoices: invoices.map((i) => ({
      ...i,
      totalCents: Number(i.totalCents),
      paidCents: Number(i.paidCents),
    })),
    payments: payments.map((p) => ({
      ...p,
      amountCents: Number(p.amountCents),
    })),
    requests,
  };
}

/** Verifica que un contrato pertenezca al inquilino, para el estado de cuenta. */
export async function tenantOwnsLease(
  orgId: string,
  contactId: string,
  leaseId: string,
): Promise<boolean> {
  const lease = await db.lease.findFirst({
    where: { id: leaseId, orgId, parties: { some: { contactId, role: "TENANT" } } },
    select: { id: true },
  });
  return lease !== null;
}

/** Verifica que un recibo pertenezca al inquilino antes de dejarlo imprimir. */
export async function tenantOwnsPayment(
  orgId: string,
  contactId: string,
  paymentId: string,
): Promise<boolean> {
  const payment = await db.payment.findFirst({
    where: {
      id: paymentId,
      orgId,
      lease: { parties: { some: { contactId, role: "TENANT" } } },
    },
    select: { id: true },
  });
  return payment !== null;
}

// ---------------------------------------------------------------------------
//  PROPIETARIO
// ---------------------------------------------------------------------------

export interface OwnerPortalData {
  contactName: string;
  units: {
    id: string;
    label: string;
    propertyName: string;
    address: string;
    status: string;
    share: number;
    leaseId: string | null;
    leaseNumber: string | null;
    tenantName: string | null;
    currentRentCents: Cents;
    ownerShareCents: Cents;
    leaseEndDate: Date | null;
    balanceCents: Cents;
  }[];
  monthlyCents: Cents;
  occupiedCount: number;
  settlements: {
    id: string;
    number: string;
    periodYear: number;
    periodMonth: number;
    issueDate: Date;
    grossCents: Cents;
    commissionCents: Cents;
    deductionCents: Cents;
    netCents: Cents;
    status: string;
    paidAt: Date | null;
  }[];
  /** Neto acumulado de las liquidaciones emitidas y pagadas. */
  totalNetCents: Cents;
  requests: {
    id: string;
    number: string;
    title: string;
    status: string;
    priority: string;
    openedAt: Date;
    unitLabel: string | null;
    /** Costo que se le va a descontar, si corre por su cuenta. */
    costCents: Cents;
  }[];
}

export async function getOwnerPortal(
  orgId: string,
  contactId: string,
): Promise<OwnerPortalData | null> {
  const contact = await db.contact.findFirst({
    where: { id: contactId, orgId },
    select: { displayName: true },
  });
  if (!contact) return null;

  const now = today();

  const ownerships = await db.ownership.findMany({
    where: {
      ownerId: contactId,
      OR: [{ endDate: null }, { endDate: { gte: now } }],
      unit: { orgId },
    },
    include: {
      unit: {
        include: {
          property: true,
          leases: {
            where: { status: { in: ["ACTIVE", "ENDING"] } },
            orderBy: { startDate: "desc" },
            take: 1,
            include: {
              parties: {
                where: { role: "TENANT" },
                orderBy: { isPrimary: "desc" },
                take: 1,
                include: { contact: { select: { displayName: true } } },
              },
              invoices: {
                where: { status: { in: ["ISSUED", "PARTIAL", "OVERDUE"] } },
                select: { totalCents: true, paidCents: true },
              },
            },
          },
        },
      },
    },
  });

  const unitIds = ownerships.map((o) => o.unitId);

  const [settlements, requests] = await Promise.all([
    db.ownerSettlement.findMany({
      where: { orgId, ownerId: contactId, status: { not: "VOID" } },
      orderBy: [{ periodYear: "desc" }, { periodMonth: "desc" }],
      take: 24,
      select: {
        id: true,
        number: true,
        periodYear: true,
        periodMonth: true,
        issueDate: true,
        grossCents: true,
        commissionCents: true,
        deductionCents: true,
        netCents: true,
        status: true,
        paidAt: true,
      },
    }),

    unitIds.length
      ? db.maintenanceRequest.findMany({
          where: { orgId, unitId: { in: unitIds } },
          orderBy: { openedAt: "desc" },
          take: 20,
          select: {
            id: true,
            number: true,
            title: true,
            status: true,
            priority: true,
            openedAt: true,
            unit: { select: { label: true } },
            workOrders: {
              where: { chargeToOwner: true },
              select: { actualCents: true, quotedCents: true },
            },
          },
        })
      : [],
  ]);

  const units = ownerships.map((o) => {
    const lease = o.unit.leases[0];
    const rent = lease ? Number(lease.currentRentCents) : 0;
    const balance = lease
      ? sumBy(lease.invoices, (i) =>
          Math.max(Number(i.totalCents) - Number(i.paidCents), 0),
        )
      : 0;

    return {
      id: o.unit.id,
      label: o.unit.label,
      propertyName: o.unit.property.name,
      address: `${o.unit.property.addressLine} ${o.unit.property.addressNumber ?? ""}`,
      status: o.unit.status,
      share: o.share,
      leaseId: lease?.id ?? null,
      leaseNumber: lease?.number ?? null,
      tenantName: lease?.parties[0]?.contact.displayName ?? null,
      currentRentCents: rent,
      // Lo que le corresponde a este propietario segun su fraccion.
      ownerShareCents: Math.round(rent * o.share),
      leaseEndDate: lease?.endDate ?? null,
      balanceCents: balance,
    };
  });

  return {
    contactName: contact.displayName,
    units,
    monthlyCents: sumBy(units, (u) => u.ownerShareCents),
    occupiedCount: units.filter((u) => u.leaseId !== null).length,
    settlements: settlements.map((s) => ({
      ...s,
      grossCents: Number(s.grossCents),
      commissionCents: Number(s.commissionCents),
      deductionCents: Number(s.deductionCents),
      netCents: Number(s.netCents),
    })),
    totalNetCents: sumBy(settlements, (s) => Number(s.netCents)),
    requests: requests.map((r) => ({
      id: r.id,
      number: r.number,
      title: r.title,
      status: r.status,
      priority: r.priority,
      openedAt: r.openedAt,
      unitLabel: r.unit?.label ?? null,
      costCents: sumBy(r.workOrders, (w) =>
        Number(w.actualCents ?? w.quotedCents ?? BigInt(0)),
      ),
    })),
  };
}

/** Verifica que una liquidacion pertenezca al propietario. */
export async function ownerOwnsSettlement(
  orgId: string,
  contactId: string,
  settlementId: string,
): Promise<boolean> {
  const settlement = await db.ownerSettlement.findFirst({
    where: { id: settlementId, orgId, ownerId: contactId },
    select: { id: true },
  });
  return settlement !== null;
}
