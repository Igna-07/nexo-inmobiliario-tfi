import { db, lockFor } from "@/backend/database/db";
import {
  type Period,
  formatPeriod,
  periodEnd,
  periodStart,
  startOfDayUTC,
  today,
} from "@/shared/utils/dates";
import { type Cents, distribute, formatMoney, percentOf, sumBy } from "@/shared/utils/money";
import type { CommissionMode } from "@/shared/domain/enums";
import { nextNumber } from "@/backend/services/organization/numbering";
import {
  postSettlement,
  postSettlementPayment,
  reverseSource,
} from "@/backend/services/finance/accounting";
import {
  findDeductibleWorkOrders,
  type DeductibleWorkOrder,
} from "@/backend/services/properties/maintenance";
import { ownersAt } from "@/backend/services/properties/ownership";
import { emitEvent } from "@/backend/services/messaging/automation";

/**
 * LIQUIDACION AL PROPIETARIO
 *
 * Es el entregable mensual mas visible de una inmobiliaria: el papel que
 * demuestra que lo que se cobro se rindio. La cuenta es:
 *
 *     bruto cobrado (lo que era del propietario)
 *   - honorarios de administracion
 *   - descuentos (reparaciones, adelantos, retenciones)
 *   = neto a transferir
 *
 * Dos decisiones que hacen la diferencia frente a un sistema improvisado:
 *
 * 1. Se liquida sobre lo COBRADO, no sobre lo devengado. Si el inquilino no
 *    pago, no hay nada que girar. El sistema jamas le promete al propietario
 *    plata que no entro.
 *
 * 2. Se liquida a partir de las imputaciones marcadas `payableTo = OWNER`, y
 *    la parte de cada titular se sella con una fila `SettledShare` (unica por
 *    imputacion y propietario). Es imposible liquidar dos veces el mismo peso,
 *    y en un condominio liquidarle a un condomino no toca la parte del otro.
 *    `settledAt` en la imputacion marca que ya se rindio a TODOS sus titulares.
 *
 * 3. Cada peso es de quien era titular el DIA DEL COBRO (ver ownership.ts): si
 *    la unidad se vende a mitad de mes, lo cobrado antes es del vendedor.
 *
 * 4. UNA LIQUIDACION POR MONEDA. Un propietario puede tener una unidad alquilada
 *    en pesos y otra en dolares: sumar los dos cobros daria un numero que no
 *    existe en ninguna moneda y que se le transferiria a una persona real. Cada
 *    liquidacion declara su `currency` y solo toma las cobranzas de contratos en
 *    esa moneda; si hay pendientes en varias, se emite una por cada una.
 */

/**
 * Decide que moneda se rinde y cuales quedan para otra liquidacion.
 *
 * Pura y exportada para poder probar la regla sin base: es la que impide que un
 * propietario con una unidad en pesos y otra en dolares reciba un total que
 * suma las dos.
 *
 * @param pending  monedas de las cobranzas pendientes del periodo
 * @param requested moneda pedida por el llamador, si pidio una
 * @param fallback  moneda de la organizacion, para cuando no hay cobranzas
 */
export function pickCurrency(
  pending: readonly string[],
  requested: string | undefined,
  fallback: string,
): { currency: string; otherCurrencies: string[] } {
  // Orden alfabetico para que la primera sea siempre la misma: con ARS y USD
  // arranca por ARS, que es donde van los descuentos de reparaciones.
  const unique = [...new Set(pending)].sort();
  const currency = requested ?? unique[0] ?? fallback;
  return { currency, otherCurrencies: unique.filter((c) => c !== currency) };
}

export interface SettlementPreviewLine {
  leaseId: string;
  leaseNumber: string;
  unitLabel: string;
  propertyName: string;
  /** Fraccion de titularidad del propietario en esa unidad. */
  share: number;
  /** Bruto cobrado que le toca a este propietario. */
  grossCents: Cents;
  commissionCents: Cents;
  commissionMode: CommissionMode;
  commissionRate: number;
  /** Parte de cada imputacion que se le rinde a este propietario. */
  shares: {
    allocationId: string;
    cents: Cents;
    /** Con esta parte, la imputacion queda rendida a todos sus titulares. */
    completes: boolean;
  }[];
}

export interface SettlementPreview {
  ownerId: string;
  ownerName: string;
  period: Period;
  /** Moneda de esta liquidacion. Todos los importes estan en ella. */
  currency: string;
  /**
   * Otras monedas en las que el propietario tiene cobranzas pendientes del
   * periodo y que NO entran en esta vista previa. Cada una necesita su propia
   * liquidacion.
   */
  otherCurrencies: string[];
  lines: SettlementPreviewLine[];
  /** Reparaciones a descontar, ya filtradas de las que se descontaron antes. */
  workOrders: DeductibleWorkOrder[];
  grossCents: Cents;
  commissionCents: Cents;
  workOrderCents: Cents;
  netBeforeDeductionsCents: Cents;
}

/**
 * Calcula la liquidacion de un propietario para un periodo, sin persistir nada.
 *
 * El criterio de corte es la FECHA DE COBRO, no el periodo devengado: en la
 * liquidacion de marzo entra todo lo que ingreso en marzo, aunque corresponda a
 * la cuota de enero. Es como funciona una rendicion de fondos y es lo que el
 * propietario puede cruzar contra su resumen bancario.
 *
 * `currency` elige la moneda a rendir. Si no se indica, se toma la primera de
 * las pendientes (orden alfabetico: ARS antes que USD) y las demas se informan
 * en `otherCurrencies`: nunca se mezclan en un mismo total.
 */
export async function previewSettlement(params: {
  orgId: string;
  ownerId: string;
  period: Period;
  currency?: string;
}): Promise<SettlementPreview> {
  const { orgId, ownerId, period } = params;

  const owner = await db.contact.findFirst({
    where: { id: ownerId, orgId },
    // La moneda de la organizacion es el unico valor razonable cuando no hay
    // ninguna cobranza que la determine (liquidacion solo con descuentos).
    select: { id: true, displayName: true, org: { select: { currency: true } } },
  });
  if (!owner) throw new Error("No existe el propietario indicado.");

  const from = periodStart(period);
  const to = periodEnd(period);

  // Imputaciones cobradas en el periodo, que son del propietario y que todavia
  // no se le rindieron A EL, sobre unidades donde fue titular en algun momento
  // del periodo. Cual es exactamente su parte se decide despues, con la fecha
  // de cada cobro.
  const allocations = await db.paymentAllocation.findMany({
    where: {
      payableTo: "OWNER",
      settledShares: { none: { ownerId } },
      payment: {
        orgId,
        status: { not: "VOID" },
        paymentDate: { gte: from, lte: to },
      },
      invoice: {
        lease: {
          unit: {
            ownerships: {
              some: {
                ownerId,
                startDate: { lte: to },
                OR: [{ endDate: null }, { endDate: { gt: from } }],
              },
            },
          },
        },
      },
    },
    select: {
      id: true,
      amountCents: true,
      payment: { select: { paymentDate: true } },
      settledShares: { select: { ownerId: true } },
      invoice: {
        select: {
          lease: {
            select: {
              id: true,
              number: true,
              currency: true,
              commissionRate: true,
              commissionMode: true,
              commissionFixedCents: true,
              currentRentCents: true,
              unit: {
                select: {
                  label: true,
                  property: { select: { name: true } },
                  ownerships: {
                    where: {
                      startDate: { lte: to },
                      OR: [{ endDate: null }, { endDate: { gt: from } }],
                    },
                    select: { ownerId: true, share: true, startDate: true, endDate: true },
                    orderBy: { ownerId: "asc" },
                  },
                },
              },
            },
          },
        },
      },
    },
  });

  // Se parte por moneda ANTES de sumar nada. Sin esto, un propietario con una
  // unidad en pesos y otra en dolares recibia un bruto que era la suma de las
  // dos, un numero que no existe en ninguna moneda.
  const { currency, otherCurrencies } = pickCurrency(
    allocations.map((a) => a.invoice.lease.currency),
    params.currency,
    owner.org.currency,
  );
  const inCurrency = allocations.filter(
    (a) => a.invoice.lease.currency === currency,
  );

  // Se agrupa por contrato. Cada imputacion se reparte entre los titulares
  // vigentes el dia de SU cobro; `distribute` garantiza que las partes de los
  // condominos sumen exactamente lo cobrado, sin centavos huerfanos.
  type Bucket = {
    lease: (typeof allocations)[number]["invoice"]["lease"];
    total: Cents;
    share: number;
    shares: SettlementPreviewLine["shares"];
  };
  const buckets = new Map<string, Bucket>();

  for (const alloc of inCurrency) {
    const lease = alloc.invoice.lease;
    const owners = ownersAt(lease.unit.ownerships, alloc.payment.paymentDate);
    const index = owners.findIndex((o) => o.ownerId === ownerId);
    if (index === -1) continue;

    const parts = distribute(
      Number(alloc.amountCents),
      owners.map((o) => o.share),
    );
    const cents = parts[index] ?? 0;

    // Queda completa si todos los demas titulares de ESE dia ya cobraron.
    const settledOthers = new Set(alloc.settledShares.map((s) => s.ownerId));
    const completes = owners.every(
      (o) => o.ownerId === ownerId || settledOthers.has(o.ownerId),
    );

    const bucket = buckets.get(lease.id) ?? {
      lease,
      total: 0,
      share: owners[index]!.share,
      shares: [],
    };
    bucket.total += cents;
    bucket.shares.push({ allocationId: alloc.id, cents, completes });
    buckets.set(lease.id, bucket);
  }

  const lines: SettlementPreviewLine[] = [];

  for (const bucket of buckets.values()) {
    const { lease, share } = bucket;
    const grossCents = bucket.total;
    if (grossCents === 0 && bucket.shares.length === 0) continue;

    const mode = lease.commissionMode as CommissionMode;
    let commissionCents: Cents;

    switch (mode) {
      case "PERCENT_OF_COLLECTED":
        commissionCents = percentOf(grossCents, lease.commissionRate);
        break;
      case "PERCENT_OF_RENT":
        // Sobre el alquiler devengado, proporcional a la titularidad.
        commissionCents = percentOf(
          percentOf(Number(lease.currentRentCents), share),
          lease.commissionRate,
        );
        break;
      case "FIXED":
        commissionCents = percentOf(
          Number(lease.commissionFixedCents ?? BigInt(0)),
          share,
        );
        break;
    }

    // Los honorarios nunca pueden superar lo cobrado: si el contrato pacta un
    // fijo y el mes se cobro poco, se topea. Girar un neto negativo convertiria
    // la liquidacion en una factura al propietario, que es otra operacion.
    commissionCents = Math.min(commissionCents, grossCents);

    lines.push({
      leaseId: lease.id,
      leaseNumber: lease.number,
      unitLabel: lease.unit.label,
      propertyName: lease.unit.property.name,
      share,
      grossCents,
      commissionCents,
      commissionMode: mode,
      commissionRate: lease.commissionRate,
      shares: bucket.shares,
    });
  }

  lines.sort((a, b) => a.leaseNumber.localeCompare(b.leaseNumber));

  const grossCents = sumBy(lines, (l) => l.grossCents);
  const commissionCents = sumBy(lines, (l) => l.commissionCents);

  /**
   * Reparaciones que corresponde descontarle a este propietario.
   *
   * Se traen automaticamente y no se cargan a mano: una orden de trabajo ya
   * incluida en otra liquidacion queda excluida por el vinculo
   * `SettlementLine.workOrderId`, asi que es imposible descontar dos veces la
   * misma reparacion aunque se rehaga la liquidacion.
   */
  const workOrders = await findDeductibleWorkOrders({
    orgId,
    ownerId,
    upTo: to,
  });

  const workOrderCents = sumBy(workOrders, (w) => w.ownerShareCents);

  return {
    ownerId,
    ownerName: owner.displayName,
    period,
    currency,
    otherCurrencies,
    lines,
    workOrders,
    grossCents,
    commissionCents,
    workOrderCents,
    netBeforeDeductionsCents: grossCents - commissionCents - workOrderCents,
  };
}

export interface DeductionInput {
  label: string;
  /** Positivo. Se resta del neto. */
  amountCents: Cents;
}

export interface IssueSettlementResult {
  settlementId: string;
  number: string;
  /** Moneda de la liquidacion: todos los importes de este resultado estan en ella. */
  currency: string;
  grossCents: Cents;
  commissionCents: Cents;
  deductionCents: Cents;
  netCents: Cents;
  lineCount: number;
  /**
   * Liquidaciones de las OTRAS monedas que tenia pendientes el propietario,
   * emitidas en la misma corrida. Vacio en el caso normal (una sola moneda).
   */
  alsoIssued: IssueSettlementResult[];
}

/**
 * Emite la liquidacion y sella las imputaciones incluidas.
 *
 * El sellado (`settledAt`) ocurre en la misma transaccion que la creacion. Es
 * la garantia de que un peso cobrado se rinde una sola vez, aunque dos
 * operadores corran el proceso al mismo tiempo.
 *
 * Si no se indica `currency` y el propietario cobro en mas de una moneda, se
 * emite una liquidacion por cada una y las extra vuelven en `alsoIssued`. Los
 * descuentos (reparaciones y los cargados a mano) van en la primera: la mas
 * vieja de las monedas por orden alfabetico, que en la practica es ARS, la
 * moneda en la que se pagan las reparaciones.
 */
export async function issueSettlement(params: {
  orgId: string;
  ownerId: string;
  period: Period;
  currency?: string;
  deductions?: DeductionInput[];
  issueDate?: Date;
  notes?: string | null;
}): Promise<IssueSettlementResult> {
  const { orgId, ownerId, period, deductions = [], notes = null } = params;

  const preview = await previewSettlement({
    orgId,
    ownerId,
    period,
    currency: params.currency,
  });

  if (
    preview.lines.length === 0 &&
    preview.workOrders.length === 0 &&
    deductions.length === 0
  ) {
    throw new Error(
      `No hay cobranzas pendientes de rendir a ${preview.ownerName} en ${formatPeriod(period)}.`,
    );
  }

  // Los descuentos manuales se suman a las reparaciones detectadas solas.
  const manualCents = sumBy(deductions, (d) => Math.abs(d.amountCents));
  const deductionCents = manualCents + preview.workOrderCents;
  const netCents =
    preview.grossCents - preview.commissionCents - deductionCents;

  const issueDate = startOfDayUTC(params.issueDate ?? today());
  const shares = preview.lines.flatMap((l) => l.shares);

  const settlement = await db.$transaction(async (tx) => {
    // Dos emisiones a la vez para el mismo propietario: la segunda espera y
    // no vuelve a descontar las reparaciones que ya tomo la primera.
    await lockFor(tx, `settlement:${ownerId}`);
    if (preview.workOrders.length > 0) {
      const taken = await tx.settlementLine.count({
        where: {
          workOrderId: { in: preview.workOrders.map((w) => w.id) },
          settlement: { ownerId, status: { not: "VOID" } },
        },
      });
      if (taken > 0) throw new Error("Esa liquidacion se acaba de emitir. Recarga la pantalla.");
    }
    const number = await nextNumber(tx, orgId, "SETTLEMENT");

    const created = await tx.ownerSettlement.create({
      data: {
        orgId,
        ownerId,
        number,
        periodYear: period.year,
        periodMonth: period.month,
        issueDate,
        // Explicito: antes se dejaba el default ARS del esquema y una
        // liquidacion en dolares se guardaba como si fuera en pesos.
        currency: preview.currency,
        grossCents: BigInt(preview.grossCents),
        commissionCents: BigInt(preview.commissionCents),
        deductionCents: BigInt(deductionCents),
        netCents: BigInt(netCents),
        status: "ISSUED",
        notes,
        lines: {
          create: [
            ...preview.lines.map((line) => ({
              kind: "COLLECTED",
              label: `${line.propertyName} - ${line.unitLabel} (${line.leaseNumber})`,
              amountCents: BigInt(line.grossCents),
              leaseId: line.leaseId,
            })),
            ...preview.lines
              .filter((line) => line.commissionCents > 0)
              .map((line) => ({
                kind: "COMMISSION",
                label: `Honorarios ${line.unitLabel} (${(line.commissionRate * 100).toFixed(2)}%)`,
                amountCents: BigInt(-line.commissionCents),
                leaseId: line.leaseId,
              })),
            ...preview.workOrders.map((w) => ({
              kind: "DEDUCTION",
              label:
                `${w.number} - ${w.description ?? "Reparacion"}` +
                (w.share < 1 ? ` (${(w.share * 100).toFixed(0)}%)` : ""),
              amountCents: BigInt(-w.ownerShareCents),
              workOrderId: w.id,
            })),
            ...deductions.map((d) => ({
              kind: "DEDUCTION",
              label: d.label,
              amountCents: BigInt(-Math.abs(d.amountCents)),
            })),
          ],
        },
      },
      select: { id: true, number: true, _count: { select: { lines: true } } },
    });

    // Sellado por titular. Si otro operador liquido a este mismo propietario
    // mientras se armaba la vista previa, la unicidad (imputacion,
    // propietario) hace fallar la insercion y la transaccion entera vuelve
    // atras: la base, no el codigo, garantiza que no se rinde dos veces.
    try {
      await tx.settledShare.createMany({
        data: shares.map((sh) => ({
          allocationId: sh.allocationId,
          ownerId,
          settlementId: created.id,
          amountCents: BigInt(sh.cents),
        })),
      });
    } catch {
      throw new Error(
        "Parte de las cobranzas ya fue rendida por otro proceso. Volve a generar la vista previa.",
      );
    }

    const completed = shares.filter((sh) => sh.completes).map((sh) => sh.allocationId);
    if (completed.length > 0) {
      await tx.paymentAllocation.updateMany({
        where: { id: { in: completed } },
        data: { settledAt: issueDate },
      });
    }

    // Aca es donde los honorarios dejan de ser pasivo hacia el propietario y
    // pasan a ser ingreso de la inmobiliaria. El asiento toma los importes de
    // ESTA liquidacion, asi que esta en su misma moneda. El libro todavia no
    // tiene columna de moneda (`JournalEntry`): mientras no la tenga, los
    // honorarios de una liquidacion en dolares se registran como importe sin
    // moneda, igual que ya pasaba con los cobros en dolares.
    await postSettlement(tx, {
      orgId,
      settlementId: created.id,
      ownerId,
      number: created.number,
      issueDate,
      commissionCents: preview.commissionCents,
      deductionCents,
    });

    return created;
  });

  // Aviso al propietario (regla SETTLEMENT_ISSUED). No lanza.
  await emitEvent({
    orgId,
    event: "SETTLEMENT_ISSUED",
    contactId: ownerId,
    variables: {
      periodo: formatPeriod(period),
      importe: formatMoney(netCents, { currency: preview.currency }),
      numero: settlement.number,
    },
    dedupeSuffix: settlement.id,
  });

  // Las otras monedas, cada una con su propia liquidacion. Van despues de la
  // primera a proposito: las reparaciones ya quedaron tomadas por ella y
  // `findDeductibleWorkOrders` no las vuelve a ofrecer, asi que no se
  // descuentan dos veces. Solo si el llamador no pidio una moneda puntual.
  const alsoIssued: IssueSettlementResult[] = [];
  if (!params.currency) {
    for (const currency of preview.otherCurrencies) {
      alsoIssued.push(
        await issueSettlement({
          orgId,
          ownerId,
          period,
          currency,
          issueDate: params.issueDate,
          notes,
        }),
      );
    }
  }

  return {
    settlementId: settlement.id,
    number: settlement.number,
    currency: preview.currency,
    grossCents: preview.grossCents,
    commissionCents: preview.commissionCents,
    deductionCents,
    netCents,
    lineCount: settlement._count.lines,
    alsoIssued,
  };
}

/**
 * Anula una liquidacion y libera sus imputaciones para que puedan rendirse de
 * nuevo. No se borra: queda como VOID, igual que un recibo anulado.
 */
export async function voidSettlement(params: {
  orgId: string;
  settlementId: string;
  reason: string;
}): Promise<void> {
  const { orgId, settlementId, reason } = params;

  const settlement = await db.ownerSettlement.findFirst({
    where: { id: settlementId, orgId },
    select: { id: true, status: true },
  });
  if (!settlement) throw new Error("No existe la liquidacion indicada.");
  if (settlement.status === "VOID") {
    throw new Error("La liquidacion ya estaba anulada.");
  }
  if (settlement.status === "PAID") {
    throw new Error(
      "No se puede anular una liquidacion ya pagada al propietario.",
    );
  }

  // Se liberan exactamente las partes que rindio ESTA liquidacion: ni las de
  // otro condomino ni las de otra liquidacion del mismo propietario.
  await db.$transaction(async (tx) => {
    await reverseSource(tx, orgId, "SETTLEMENT", settlementId, reason);

    const released = await tx.settledShare.findMany({
      where: { settlementId },
      select: { allocationId: true },
    });
    await tx.settledShare.deleteMany({ where: { settlementId } });
    await tx.paymentAllocation.updateMany({
      where: { id: { in: released.map((r) => r.allocationId) } },
      data: { settledAt: null },
    });

    await tx.ownerSettlement.update({
      where: { id: settlementId },
      data: { status: "VOID", notes: `ANULADA: ${reason}` },
    });
  });
}

/** Marca una liquidacion como efectivamente transferida al propietario. */
export async function markSettlementPaid(params: {
  orgId: string;
  settlementId: string;
  payMethod: string;
  payReference?: string | null;
  paidAt?: Date;
}): Promise<void> {
  const settlement = await db.ownerSettlement.findFirst({
    where: { id: params.settlementId, orgId: params.orgId },
    select: { id: true, status: true },
  });
  if (!settlement) throw new Error("No existe la liquidacion indicada.");
  if (settlement.status !== "ISSUED") {
    throw new Error("Solo se puede pagar una liquidacion emitida.");
  }

  const paidAt = startOfDayUTC(params.paidAt ?? today());

  await db.$transaction(async (tx) => {
    const updated = await tx.ownerSettlement.update({
      where: { id: params.settlementId },
      data: {
        status: "PAID",
        paidAt,
        payMethod: params.payMethod,
        payReference: params.payReference ?? null,
      },
      select: { id: true, number: true, ownerId: true, netCents: true },
    });

    // Sale plata de la cuenta de terceros: se cancela el pasivo con el
    // propietario.
    await postSettlementPayment(tx, {
      orgId: params.orgId,
      settlementId: updated.id,
      ownerId: updated.ownerId,
      number: updated.number,
      paidAt,
      netCents: Number(updated.netCents),
    });
  });
}

/**
 * Propietarios con cobranzas pendientes de rendir en un periodo.
 * Es la lista de trabajo de la corrida mensual de liquidaciones.
 */
export async function findOwnersToSettle(params: {
  orgId: string;
  period: Period;
}): Promise<{ ownerId: string; ownerName: string; pendingCents: Cents }[]> {
  const from = periodStart(params.period);
  const to = periodEnd(params.period);

  const allocations = await db.paymentAllocation.findMany({
    where: {
      payableTo: "OWNER",
      settledAt: null,
      payment: {
        orgId: params.orgId,
        status: { not: "VOID" },
        paymentDate: { gte: from, lte: to },
      },
    },
    select: {
      amountCents: true,
      payment: { select: { paymentDate: true } },
      settledShares: { select: { ownerId: true } },
      invoice: {
        select: {
          lease: {
            select: {
              unit: {
                select: {
                  ownerships: {
                    where: {
                      startDate: { lte: to },
                      OR: [{ endDate: null }, { endDate: { gt: from } }],
                    },
                    orderBy: { ownerId: "asc" },
                    select: {
                      ownerId: true,
                      share: true,
                      startDate: true,
                      endDate: true,
                      owner: { select: { id: true, displayName: true } },
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
  });

  const totals = new Map<string, { ownerName: string; pendingCents: Cents }>();

  for (const alloc of allocations) {
    const owners = ownersAt(
      alloc.invoice.lease.unit.ownerships,
      alloc.payment.paymentDate,
    );
    if (owners.length === 0) continue;

    const parts = distribute(
      Number(alloc.amountCents),
      owners.map((o) => o.share),
    );
    const settled = new Set(alloc.settledShares.map((s) => s.ownerId));

    owners.forEach((ownership, i) => {
      if (settled.has(ownership.ownerId)) return;
      const entry = totals.get(ownership.owner.id) ?? {
        ownerName: ownership.owner.displayName,
        pendingCents: 0,
      };
      entry.pendingCents += parts[i] ?? 0;
      totals.set(ownership.owner.id, entry);
    });
  }

  return [...totals.entries()]
    .map(([ownerId, v]) => ({ ownerId, ...v }))
    .filter((o) => o.pendingCents > 0)
    .sort((a, b) => b.pendingCents - a.pendingCents);
}
