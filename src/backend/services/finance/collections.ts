import { db, lockFor } from "@/backend/database/db";
import { formatDate, startOfDayUTC, today } from "@/shared/utils/dates";
import { type Cents, allocate, atLeastZero, formatMoney, sumBy } from "@/shared/utils/money";
import {
  CHARGE_PRIORITY,
  type PayableTo,
  type PaymentMethod,
} from "@/shared/domain/enums";
import { nextNumber } from "@/backend/services/organization/numbering";
import { computePunitive } from "@/backend/services/finance/billing";
import { postPayment, reverseSource } from "@/backend/services/finance/accounting";
import { emitEvent } from "@/backend/services/messaging/automation";

/**
 * COBRANZA E IMPUTACION
 *
 * Un pago no se "aplica a una factura": se imputa renglon por renglon, en orden
 * de prioridad. Esa granularidad es lo que hace que la liquidacion al
 * propietario sea exacta en vez de aproximada.
 *
 * Ejemplo real: cuota de $500.000 = $400.000 de alquiler (del propietario) +
 * $100.000 de expensas (del consorcio). El inquilino paga $250.000. Un sistema
 * que imputa "a la factura" no sabe cuanto de eso es del propietario. Aca si:
 * las expensas se cancelan primero (hay que girarlas si o si), quedan $150.000
 * para el alquiler, y el propietario cobra sobre esos $150.000. Ni un peso mas
 * ni uno menos.
 */

// --- Deuda de un contrato --------------------------------------------------

/**
 * Cliente de base: el global o el de una transaccion en curso. Leer la deuda
 * DENTRO de la transaccion que la imputa es lo que evita que dos cobros
 * simultaneos planifiquen contra la misma foto de la deuda.
 */
type Executor = typeof db | Parameters<Parameters<typeof db.$transaction>[0]>[0];

export interface OpenItem {
  invoiceId: string;
  invoiceNumber: string;
  invoiceItemId: string | null;
  label: string;
  kind: string;
  payableTo: PayableTo;
  priority: number;
  /** Importe original del renglon. */
  amountCents: Cents;
  /** Ya imputado a este renglon. */
  paidCents: Cents;
  /** Lo que falta cobrar. */
  balanceCents: Cents;
  dueDate: Date;
}

/**
 * Todos los renglones impagos de un contrato, ya ordenados por como se deben
 * cancelar: primero la cuota mas vieja, y dentro de ella por prioridad de
 * concepto.
 */
export async function getOpenItems(
  leaseId: string,
  tx: Executor = db,
): Promise<OpenItem[]> {
  const invoices = await tx.invoice.findMany({
    where: {
      leaseId,
      status: { in: ["ISSUED", "PARTIAL", "OVERDUE"] },
    },
    select: {
      id: true,
      number: true,
      dueDate: true,
      punitiveCents: true,
      periodYear: true,
      periodMonth: true,
      items: {
        select: {
          id: true,
          kind: true,
          label: true,
          amountCents: true,
          payableTo: true,
          priority: true,
        },
      },
      allocations: {
        select: { invoiceItemId: true, amountCents: true },
      },
    },
    orderBy: [{ periodYear: "asc" }, { periodMonth: "asc" }],
  });

  const open: OpenItem[] = [];

  for (const invoice of invoices) {
    const paidByItem = new Map<string, number>();
    let punitivePaid = 0;

    for (const alloc of invoice.allocations) {
      if (alloc.invoiceItemId === null) {
        punitivePaid += Number(alloc.amountCents);
      } else {
        paidByItem.set(
          alloc.invoiceItemId,
          (paidByItem.get(alloc.invoiceItemId) ?? 0) + Number(alloc.amountCents),
        );
      }
    }

    for (const item of invoice.items) {
      const amount = Number(item.amountCents);
      const paid = paidByItem.get(item.id) ?? 0;
      const balance = atLeastZero(amount - paid);
      if (balance === 0) continue;

      open.push({
        invoiceId: invoice.id,
        invoiceNumber: invoice.number,
        invoiceItemId: item.id,
        label: item.label,
        kind: item.kind,
        payableTo: item.payableTo as PayableTo,
        priority: item.priority,
        amountCents: amount,
        paidCents: paid,
        balanceCents: balance,
        dueDate: invoice.dueDate,
      });
    }

    // Los punitorios viven en la cabecera de la cuota, no como renglon propio:
    // se recalculan a diario y crear/borrar un item cada vez ensuciaria el
    // historial. Se exponen aca como un renglon virtual, siempre el ultimo.
    const punitive = Number(invoice.punitiveCents);
    const punitiveBalance = atLeastZero(punitive - punitivePaid);
    if (punitiveBalance > 0) {
      open.push({
        invoiceId: invoice.id,
        invoiceNumber: invoice.number,
        invoiceItemId: null,
        label: "Intereses punitorios",
        kind: "PUNITIVE",
        payableTo: "AGENCY",
        priority: CHARGE_PRIORITY.PUNITIVE,
        amountCents: punitive,
        paidCents: punitivePaid,
        balanceCents: punitiveBalance,
        dueDate: invoice.dueDate,
      });
    }
  }

  return open;
}

/** Deuda total de un contrato al dia de hoy. */
export async function getLeaseBalance(leaseId: string): Promise<{
  totalCents: Cents;
  overdueCents: Cents;
  itemCount: number;
}> {
  const items = await getOpenItems(leaseId);
  const now = today();

  return {
    totalCents: sumBy(items, (i) => i.balanceCents),
    overdueCents: sumBy(items, (i) =>
      startOfDayUTC(i.dueDate) < now ? i.balanceCents : 0,
    ),
    itemCount: items.length,
  };
}

// --- Registro de un cobro --------------------------------------------------

export interface RegisterPaymentInput {
  orgId: string;
  leaseId: string;
  amountCents: Cents;
  paymentDate?: Date;
  method?: PaymentMethod;
  reference?: string | null;
  /**
   * Id del pago en la pasarela. Unico por organizacion en la base: si llega
   * dos veces el mismo webhook, el segundo registro falla en vez de duplicar.
   */
  externalId?: string | null;
  payerId?: string | null;
  notes?: string | null;
  /**
   * Imputacion manual. Si se omite, el motor imputa en cascada por antiguedad
   * y prioridad, que es lo correcto en el 95% de los casos.
   */
  manualAllocations?: { invoiceId: string; invoiceItemId: string | null; amountCents: Cents }[];
}

export interface RegisterPaymentResult {
  paymentId: string;
  receiptNumber: string;
  amountCents: Cents;
  allocatedCents: Cents;
  /** Pago a cuenta: lo que sobro despues de cancelar toda la deuda. */
  unallocatedCents: Cents;
  allocations: {
    invoiceNumber: string;
    label: string;
    amountCents: Cents;
    payableTo: PayableTo;
  }[];
  invoicesSettled: string[];
}

interface PlannedAllocation {
  invoiceId: string;
  invoiceItemId: string | null;
  amountCents: Cents;
  payableTo: PayableTo;
  label: string;
  invoiceNumber: string;
}

/**
 * Decide contra que renglones se imputa el cobro. Logica pura: recibe la deuda
 * ya leida y no toca la base, porque se la llama DENTRO de la transaccion, con
 * la deuda releida despues de tomar el lock del contrato.
 */
function planAllocations(
  openItems: OpenItem[],
  amountCents: Cents,
  manualAllocations: RegisterPaymentInput["manualAllocations"],
): { planned: PlannedAllocation[]; leftover: Cents } {
  if (manualAllocations && manualAllocations.length > 0) {
    const byKey = new Map(
      openItems.map((i) => [`${i.invoiceId}|${i.invoiceItemId ?? "PUNITIVE"}`, i]),
    );

    const planned: PlannedAllocation[] = [];
    for (const manual of manualAllocations) {
      if (manual.amountCents <= 0) continue;
      const key = `${manual.invoiceId}|${manual.invoiceItemId ?? "PUNITIVE"}`;
      const target = byKey.get(key);
      if (!target) {
        throw new Error(
          "Se intento imputar a un renglon que no esta pendiente de cobro.",
        );
      }
      if (manual.amountCents > target.balanceCents) {
        throw new Error(
          `No se puede imputar ${manual.amountCents} a "${target.label}": el saldo es ${target.balanceCents}.`,
        );
      }
      planned.push({
        invoiceId: target.invoiceId,
        invoiceItemId: target.invoiceItemId,
        amountCents: manual.amountCents,
        payableTo: target.payableTo,
        label: target.label,
        invoiceNumber: target.invoiceNumber,
      });
    }

    const allocated = sumBy(planned, (p) => p.amountCents);
    if (allocated > amountCents) {
      throw new Error("La imputacion manual supera el importe del cobro.");
    }
    return { planned, leftover: amountCents - allocated };
  }

  // Imputacion automatica: por antiguedad de cuota, y dentro de cada cuota
  // por prioridad de concepto. `allocate` respeta ese orden.
  const debts = openItems.map((item, index) => ({
    id: String(index),
    amount: item.balanceCents,
    // El indice preserva el orden de getOpenItems (cuota mas vieja primero)
    // y la prioridad desempata dentro de la misma cuota.
    priority: index,
  }));

  const result = allocate(amountCents, debts);

  return {
    leftover: result.leftover,
    planned: result.allocations.map((a) => {
      const item = openItems[Number(a.id)]!;
      return {
        invoiceId: item.invoiceId,
        invoiceItemId: item.invoiceItemId,
        amountCents: a.amount,
        payableTo: item.payableTo,
        label: item.label,
        invoiceNumber: item.invoiceNumber,
      };
    }),
  };
}

/**
 * Registra un cobro, lo imputa y emite el recibo, todo en una transaccion.
 *
 * Un cobro cargado a mano no puede superar la deuda: el excedente quedaria
 * como pago a cuenta sin forma de aplicarlo a cuotas futuras (deuda D30). Un
 * pago que ya entro por Mercado Pago (`externalId`) se registra igual y el
 * sobrante queda a cuenta, porque la plata esta.
 *
 * La deuda se lee DENTRO de la transaccion y despues de tomar el lock del
 * contrato. Antes se leia afuera: el webhook de Mercado Pago y el operador
 * cargando el mismo cobro a mano planificaban contra la misma foto, los dos
 * imputaban, y la cuota terminaba con el doble de `paidCents` y la parte del
 * propietario rendida dos veces (cada imputacion lleva su propio
 * `SettledShare`, asi que el sello anti-doble-liquidacion no se disparaba).
 */
export async function registerPayment(
  input: RegisterPaymentInput,
): Promise<RegisterPaymentResult> {
  const {
    orgId,
    leaseId,
    amountCents,
    method = "TRANSFER",
    reference = null,
    payerId = null,
    notes = null,
  } = input;

  if (amountCents <= 0) {
    throw new Error("El importe del cobro debe ser mayor a cero.");
  }

  const paymentDate = startOfDayUTC(input.paymentDate ?? today());

  const lease = await db.lease.findFirst({
    where: { id: leaseId, orgId },
    select: { id: true, currency: true },
  });
  if (!lease) throw new Error("No existe el contrato indicado.");

  const { payment, planned, leftover, touchedInvoiceIds } = await db.$transaction(async (tx) => {
    // Primero el lock del contrato: el segundo cobro simultaneo espera aca y
    // recien despues lee la deuda, asi ve lo que el primero ya imputo.
    await lockFor(tx, `lease:${leaseId}`);

    const openItems = await getOpenItems(leaseId, tx);
    const { planned, leftover } = planAllocations(
      openItems,
      amountCents,
      input.manualAllocations,
    );

    if (leftover > 0 && !input.externalId) {
      throw new Error(
        `El cobro supera lo adeudado en ${formatMoney(leftover)}. Registra solo lo que se debe.`,
      );
    }

    const touchedInvoiceIds = [...new Set(planned.map((p) => p.invoiceId))];

    const receiptNumber = await nextNumber(tx, orgId, "RECEIPT");

    const created = await tx.payment.create({
      data: {
        orgId,
        leaseId,
        payerId,
        receiptNumber,
        paymentDate,
        currency: lease.currency,
        amountCents: BigInt(amountCents),
        unallocatedCents: BigInt(leftover),
        method,
        reference,
        externalId: input.externalId ?? null,
        status: "RECEIVED",
        notes,
        allocations: {
          create: planned.map((p) => ({
            invoiceId: p.invoiceId,
            invoiceItemId: p.invoiceItemId,
            amountCents: BigInt(p.amountCents),
            payableTo: p.payableTo,
          })),
        },
      },
      select: { id: true, receiptNumber: true },
    });

    // Se recalcula el estado de cada cuota tocada.
    for (const invoiceId of touchedInvoiceIds) {
      const invoice = await tx.invoice.findUniqueOrThrow({
        where: { id: invoiceId },
        select: {
          subtotalCents: true,
          punitiveCents: true,
          dueDate: true,
          allocations: { select: { amountCents: true } },
          lease: { select: { graceDays: true, punitiveRate: true } },
        },
      });

      const paid = sumBy(invoice.allocations, (a) => Number(a.amountCents));
      const subtotal = Number(invoice.subtotalCents);

      // Al bajar el saldo, el punitorio devengado tambien baja: se recalcula
      // sobre el nuevo saldo en vez de arrastrar el importe viejo.
      const punitive = computePunitive({
        totalCents: subtotal,
        paidCents: Math.min(paid, subtotal),
        dueDate: invoice.dueDate,
        graceDays: invoice.lease.graceDays,
        dailyRate: invoice.lease.punitiveRate,
        asOf: paymentDate,
      });

      const total = subtotal + punitive.punitiveCents;
      const status =
        paid >= total
          ? "PAID"
          : paid > 0
            ? "PARTIAL"
            : startOfDayUTC(invoice.dueDate) < today()
              ? "OVERDUE"
              : "ISSUED";

      await tx.invoice.update({
        where: { id: invoiceId },
        data: {
          paidCents: BigInt(paid),
          punitiveCents: BigInt(punitive.punitiveCents),
          totalCents: BigInt(total),
          status,
        },
      });
    }

    // El asiento va dentro de la misma transaccion: un cobro sin asiento es
    // plata que entro y que el libro no registra.
    await postPayment(tx, {
      orgId,
      paymentId: created.id,
      leaseId,
      contactId: payerId,
      receiptNumber: created.receiptNumber ?? "",
      paymentDate,
      allocations: planned.map((p) => ({
        payableTo: p.payableTo,
        invoiceItemId: p.invoiceItemId,
        amountCents: p.amountCents,
      })),
      unallocatedCents: leftover,
    });

    return { payment: created, planned, leftover, touchedInvoiceIds };
  });

  const allocatedCents = sumBy(planned, (p) => p.amountCents);

  // Aviso de "recibimos tu pago" (regla PAYMENT_RECEIVED). Va despues de la
  // transaccion y no lanza: un aviso que falla no puede deshacer un cobro.
  const leaseInfo = await db.lease.findUnique({
    where: { id: leaseId },
    select: {
      number: true,
      unit: { select: { label: true, property: { select: { name: true } } } },
      parties: { where: { role: "TENANT" }, orderBy: { isPrimary: "desc" }, take: 1, select: { contactId: true } },
    },
  });
  const notify = payerId ?? leaseInfo?.parties[0]?.contactId;
  if (leaseInfo && notify) {
    await emitEvent({
      orgId,
      event: "PAYMENT_RECEIVED",
      contactId: notify,
      leaseId,
      variables: {
        importe: formatMoney(amountCents),
        recibo: payment.receiptNumber ?? "",
        fecha: formatDate(paymentDate),
        contrato: leaseInfo.number,
        propiedad: `${leaseInfo.unit.property.name} ${leaseInfo.unit.label}`,
      },
      dedupeSuffix: payment.id,
    });
  }

  return {
    paymentId: payment.id,
    receiptNumber: payment.receiptNumber ?? "",
    amountCents,
    allocatedCents,
    unallocatedCents: leftover,
    allocations: planned.map((p) => ({
      invoiceNumber: p.invoiceNumber,
      label: p.label,
      amountCents: p.amountCents,
      payableTo: p.payableTo,
    })),
    invoicesSettled: touchedInvoiceIds,
  };
}

/**
 * Anula un cobro: revierte sus imputaciones y recalcula las cuotas afectadas.
 * No se borra el registro, se marca VOID. En un sistema que mueve fondos de
 * terceros, un comprobante nunca desaparece: queda anulado y trazable.
 */
export async function voidPayment(params: {
  orgId: string;
  paymentId: string;
  reason: string;
}): Promise<void> {
  const { orgId, paymentId, reason } = params;

  const payment = await db.payment.findFirst({
    where: { id: paymentId, orgId },
    select: {
      id: true,
      status: true,
      allocations: {
        select: { invoiceId: true, _count: { select: { settledShares: true } } },
      },
    },
  });
  if (!payment) throw new Error("No existe el cobro indicado.");
  if (payment.status === "VOID") throw new Error("El cobro ya estaba anulado.");

  // Basta con que UN condomino haya cobrado su parte para bloquearlo.
  if (payment.allocations.some((a) => a._count.settledShares > 0)) {
    throw new Error(
      "No se puede anular: el cobro ya fue incluido en una liquidacion al propietario. Anula primero la liquidacion.",
    );
  }

  const invoiceIds = [...new Set(payment.allocations.map((a) => a.invoiceId))];

  await db.$transaction(async (tx) => {
    await reverseSource(tx, orgId, "PAYMENT", paymentId, reason);
    await tx.paymentAllocation.deleteMany({ where: { paymentId } });
    await tx.payment.update({
      where: { id: paymentId },
      data: {
        status: "VOID",
        unallocatedCents: BigInt(0),
        notes: `ANULADO: ${reason}`,
      },
    });

    for (const invoiceId of invoiceIds) {
      const invoice = await tx.invoice.findUniqueOrThrow({
        where: { id: invoiceId },
        select: {
          subtotalCents: true,
          dueDate: true,
          allocations: { select: { amountCents: true } },
          lease: { select: { graceDays: true, punitiveRate: true } },
        },
      });

      const paid = sumBy(invoice.allocations, (a) => Number(a.amountCents));
      const subtotal = Number(invoice.subtotalCents);
      const punitive = computePunitive({
        totalCents: subtotal,
        paidCents: Math.min(paid, subtotal),
        dueDate: invoice.dueDate,
        graceDays: invoice.lease.graceDays,
        dailyRate: invoice.lease.punitiveRate,
      });
      const total = subtotal + punitive.punitiveCents;

      await tx.invoice.update({
        where: { id: invoiceId },
        data: {
          paidCents: BigInt(paid),
          punitiveCents: BigInt(punitive.punitiveCents),
          totalCents: BigInt(total),
          status:
            paid >= total
              ? "PAID"
              : paid > 0
                ? "PARTIAL"
                : startOfDayUTC(invoice.dueDate) < today()
                  ? "OVERDUE"
                  : "ISSUED",
        },
      });
    }
  });
}
