import { db } from "@/backend/database/db";
import { addDays, addMonths, startOfDayUTC, today } from "@/shared/utils/dates";
import { type Cents, sumBy } from "@/shared/utils/money";
import type { IndexKind } from "@/shared/domain/enums";

/**
 * Consultas de contratos para la interfaz.
 *
 * Viven separadas de `index-engine` y `billing`, que contienen las reglas de
 * negocio: aca solo se lee y se arma lo que la pantalla necesita mostrar. Esa
 * separacion evita que una consulta de listado termine disparando un calculo
 * con efectos.
 *
 * Al final del archivo vive la unica excepcion: las reglas del ciclo de vida
 * contrato <-> estado de la unidad. Estan aca porque las usan tres lugares
 * distintos (el formulario de unidad, el de contrato y la corrida diaria) y
 * duplicadas en cada uno se desincronizarian.
 */

export interface LeaseListItem {
  id: string;
  number: string;
  status: string;
  startDate: Date;
  endDate: Date;
  currentRentCents: Cents;
  baseRentCents: Cents;
  adjustmentIndex: IndexKind;
  adjustmentMonths: number;
  nextAdjustmentDate: Date | null;
  unitLabel: string;
  propertyName: string;
  propertyId: string;
  tenantName: string;
  tenantId: string | null;
  /** Deuda vencida acumulada. */
  overdueCents: Cents;
  /** Saldo total impago, vencido o no. */
  balanceCents: Cents;
}

export interface LeaseFilters {
  status?: string;
  /** "ajuste" = con ajuste pendiente; "vence" = vence en 90 dias; "deuda" = con mora. */
  focus?: string;
  search?: string;
}

/**
 * Listado de contratos con su situacion de cobranza.
 *
 * La deuda se calcula con una sola agregacion sobre las cuotas y despues se
 * cruza en memoria, en vez de una consulta por contrato. Con 400 contratos la
 * diferencia entre las dos formas es de dos consultas contra cuatrocientas.
 */
export async function listLeases(
  orgId: string,
  filters: LeaseFilters = {},
): Promise<LeaseListItem[]> {
  const now = today();

  const where: Record<string, unknown> = { orgId };

  if (filters.status && filters.status !== "TODOS") {
    where.status = filters.status;
  } else {
    where.status = { not: "DRAFT" };
  }

  if (filters.focus === "ajuste") {
    where.adjustmentIndex = { not: "NONE" };
    where.nextAdjustmentDate = { lte: addMonths(now, 1) };
  } else if (filters.focus === "vence") {
    where.endDate = { lte: addMonths(now, 3), gte: now };
  }

  if (filters.search) {
    const q = filters.search.trim();
    where.OR = [
      { number: { contains: q, mode: "insensitive" } },
      { unit: { label: { contains: q, mode: "insensitive" } } },
      { unit: { property: { name: { contains: q, mode: "insensitive" } } } },
      {
        parties: {
          some: { contact: { displayName: { contains: q, mode: "insensitive" } } },
        },
      },
    ];
  }

  const leases = await db.lease.findMany({
    where,
    select: {
      id: true,
      number: true,
      status: true,
      startDate: true,
      endDate: true,
      currentRentCents: true,
      baseRentCents: true,
      adjustmentIndex: true,
      adjustmentMonths: true,
      nextAdjustmentDate: true,
      unit: {
        select: {
          label: true,
          property: { select: { id: true, name: true } },
        },
      },
      parties: {
        where: { role: "TENANT" },
        orderBy: { isPrimary: "desc" },
        take: 1,
        select: { contact: { select: { id: true, displayName: true } } },
      },
      invoices: {
        where: { status: { in: ["ISSUED", "PARTIAL", "OVERDUE"] } },
        select: { totalCents: true, paidCents: true, dueDate: true },
      },
    },
    orderBy: [{ status: "asc" }, { number: "asc" }],
  });

  const items = leases.map((l): LeaseListItem => {
    const debts = l.invoices.map((i) => ({
      debt: Math.max(Number(i.totalCents) - Number(i.paidCents), 0),
      overdue: startOfDayUTC(i.dueDate) < now,
    }));

    return {
      id: l.id,
      number: l.number,
      status: l.status,
      startDate: l.startDate,
      endDate: l.endDate,
      currentRentCents: Number(l.currentRentCents),
      baseRentCents: Number(l.baseRentCents),
      adjustmentIndex: l.adjustmentIndex as IndexKind,
      adjustmentMonths: l.adjustmentMonths,
      nextAdjustmentDate: l.nextAdjustmentDate,
      unitLabel: l.unit.label,
      propertyName: l.unit.property.name,
      propertyId: l.unit.property.id,
      tenantName: l.parties[0]?.contact.displayName ?? "Sin inquilino",
      tenantId: l.parties[0]?.contact.id ?? null,
      balanceCents: sumBy(debts, (d) => d.debt),
      overdueCents: sumBy(debts, (d) => (d.overdue ? d.debt : 0)),
    };
  });

  return filters.focus === "deuda"
    ? items.filter((i) => i.overdueCents > 0)
    : items;
}

/** Ficha completa de un contrato. */
export async function getLease(orgId: string, leaseId: string) {
  return db.lease.findFirst({
    where: { id: leaseId, orgId },
    include: {
      unit: {
        include: {
          property: true,
          ownerships: {
            where: { OR: [{ endDate: null }, { endDate: { gt: today() } }] },
            include: { owner: true },
          },
        },
      },
      parties: {
        include: {
          contact: {
            include: {
              // Para dar o revisar el acceso al portal desde el contrato.
              user: { select: { id: true, email: true, role: true, isActive: true, lastLoginAt: true } },
            },
          },
        },
      },
      recurringCharges: { where: { isActive: true } },
      adjustments: { orderBy: { effectiveDate: "desc" } },
      invoices: {
        orderBy: [{ periodYear: "desc" }, { periodMonth: "desc" }],
        include: { items: { orderBy: { priority: "asc" } } },
      },
      // Incluye los anulados: la ficha tiene que poder mostrarlos como
      // anulados en vez de esconderlos, que es lo que permite auditar quien
      // anulo que y por que.
      payments: {
        orderBy: { paymentDate: "desc" },
        take: 20,
      },
      org: { select: { countryCode: true } },
    },
  });
}

/** Totales de la cartera, para las tarjetas del listado. */
export async function getLeaseTotals(orgId: string) {
  const items = await listLeases(orgId, { status: "TODOS" });
  const active = items.filter((i) => i.status === "ACTIVE" || i.status === "ENDING");
  const now = today();

  return {
    total: items.length,
    active: active.length,
    monthlyRentCents: sumBy(active, (i) => i.currentRentCents),
    overdueCents: sumBy(items, (i) => i.overdueCents),
    withDebt: items.filter((i) => i.overdueCents > 0).length,
    pendingAdjustments: active.filter(
      (i) => i.nextAdjustmentDate !== null && i.nextAdjustmentDate <= addMonths(now, 1),
    ).length,
    expiringSoon: active.filter(
      (i) => i.endDate <= addMonths(now, 3) && i.endDate >= now,
    ).length,
  };
}

// ---------------------------------------------------------------------------
//  CICLO DE VIDA: CONTRATO <-> ESTADO DE LA UNIDAD
// ---------------------------------------------------------------------------

/**
 * Estados en los que un contrato ocupa la unidad.
 *
 * DRAFT entra: un borrador con fechas ya reserva el inmueble (es el mismo
 * conjunto que usa el EXCLUDE `lease_sin_superposicion` en la base), asi que
 * mientras exista la unidad no esta libre para otro contrato.
 */
export const LIVE_LEASE_STATUSES = ["DRAFT", "ACTIVE", "ENDING"] as const;

export function isLiveLease(status: string): boolean {
  return (LIVE_LEASE_STATUSES as readonly string[]).includes(status);
}

/**
 * Mensaje de error si el estado elegido a mano para la unidad contradice a sus
 * contratos, o `null` si es coherente.
 *
 * `Unit.status` no es un comentario: es lo que lee el tablero, el selector de
 * "nuevo contrato" y el buscador de disponibles. Una unidad marcada
 * "Disponible" con un contrato vigente se ofrece dos veces; una marcada
 * "Ocupada" sin contrato no vuelve nunca a la lista de disponibles.
 *
 * MAINTENANCE e INACTIVE quedan accesibles en los dos casos A PROPOSITO: un
 * departamento alquilado que se inundo esta en refaccion de verdad, y sacar de
 * circulacion una unidad no borra el contrato que tiene. RESERVED tampoco se
 * bloquea: reservarle a alguien una unidad que se desocupa el mes que viene es
 * una operacion normal.
 */
export function unitStatusError(
  desired: string,
  hasLiveLease: boolean,
  leaseNumber?: string,
): string | null {
  if (desired === "AVAILABLE" && hasLiveLease) {
    return (
      `La unidad no puede quedar "Disponible": tiene el contrato ${leaseNumber ?? "vigente"} en curso. ` +
      'Si el inquilino ya se fue, rescindi el contrato; si la unidad no se puede alquilar, usa "En refaccion" o "Inactiva".'
    );
  }
  if (desired === "OCCUPIED" && !hasLiveLease) {
    return (
      'La unidad no puede quedar "Ocupada": no tiene ningun contrato vigente. ' +
      "Carga el contrato y la unidad pasa a ocupada sola."
    );
  }
  return null;
}

/**
 * Estado que le corresponde a la unidad cuando un contrato deja de ocuparla
 * (rescision, vencimiento, o mudanza del contrato a otra unidad), o `null` si
 * no hay que tocarla.
 *
 * Solo se deshace lo que puso el contrato, es decir OCCUPIED. Si la unidad
 * quedo en MAINTENANCE (inundada) o INACTIVE, el motivo por el que no se
 * alquila sigue ahi cuando el contrato termina, y publicarla como disponible
 * seria mentir; RESERVED es una decision comercial que tampoco pisamos. Y si
 * queda otro contrato vigente (la renovacion que arranca el mes que viene) la
 * unidad sigue ocupada.
 */
export function unitStatusAfterLeaseEnd(
  currentStatus: string,
  hasOtherLiveLease: boolean,
): "AVAILABLE" | null {
  if (currentStatus !== "OCCUPIED") return null;
  if (hasOtherLiveLease) return null;
  return "AVAILABLE";
}

type Tx = Parameters<Parameters<typeof db.$transaction>[0]>[0];

/**
 * Libera la unidad de un contrato que dejo de ocuparla. Devuelve si la toco.
 *
 * Va dentro de la transaccion que cambia el contrato: liberar la unidad y
 * cerrar el contrato son un solo hecho. No recibe `orgId` porque el `unitId`
 * sale de un contrato ya acotado a la organizacion por el que llama.
 */
export async function releaseUnit(
  tx: Tx,
  unitId: string,
  leaseId: string,
): Promise<boolean> {
  const unit = await tx.unit.findUnique({
    where: { id: unitId },
    select: { status: true },
  });
  if (!unit) return false;

  const other = await tx.lease.findFirst({
    where: {
      unitId,
      id: { not: leaseId },
      status: { in: [...LIVE_LEASE_STATUSES] },
    },
    select: { id: true },
  });

  const next = unitStatusAfterLeaseEnd(unit.status, other !== null);
  if (next === null) return false;

  await tx.unit.update({ where: { id: unitId }, data: { status: next } });
  return true;
}

export interface LeaseEndCandidate {
  id: string;
  status: string;
  endDate: Date;
}

/**
 * Que contratos tiene que cerrar o avisar la corrida de un dia dado.
 *
 * Sin esto un contrato que llego a su `endDate` se queda ACTIVE para siempre:
 * la unidad nunca vuelve al pool, el alquiler sigue sumando en "cartera
 * mensual" y el contrato sigue contando como vigente.
 *
 *   - toEnd:    ya vencio (endDate ANTERIOR a hoy; el ultimo dia del contrato
 *               todavia es un dia de contrato) -> ENDED y se libera la unidad.
 *               Incluye los ENDING, que si no se quedarian colgados ahi: el
 *               aviso de "por vencer" se pone 60 dias antes, y para cuando
 *               vence ya no esta en ACTIVE.
 *   - toEnding: vence dentro del horizonte -> ENDING, para que el panel avise.
 *
 * Idempotente por construccion: lo que ya quedo ENDED no vuelve a entrar, y
 * ENDING solo se pone sobre los ACTIVE.
 */
export function classifyLeaseEndings(
  leases: LeaseEndCandidate[],
  asOf: Date,
  horizonDays = 60,
): { toEnd: string[]; toEnding: string[] } {
  const horizon = addDays(asOf, horizonDays);
  const toEnd: string[] = [];
  const toEnding: string[] = [];

  for (const lease of leases) {
    // Un borrador no vence: todavia no empezo a correr.
    if (lease.status !== "ACTIVE" && lease.status !== "ENDING") continue;

    const end = startOfDayUTC(lease.endDate);
    if (end < startOfDayUTC(asOf)) toEnd.push(lease.id);
    else if (lease.status === "ACTIVE" && end <= horizon) toEnding.push(lease.id);
  }

  return { toEnd, toEnding };
}
