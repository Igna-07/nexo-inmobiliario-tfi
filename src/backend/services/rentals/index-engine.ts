import { db } from "@/backend/database/db";
import { addMonths, startOfDayUTC } from "@/shared/utils/dates";
import { type Cents, roundCents } from "@/shared/utils/money";
import { INDEX_FREQUENCY, type IndexKind } from "@/shared/domain/enums";

/**
 * MOTOR DE AJUSTE POR INDICES
 *
 * Es la funcionalidad que ningun software internacional (AppFolio, Buildium,
 * DoorLoop, Yardi) implementa, porque asume mercados sin inflacion, y la que
 * cualquier inmobiliaria argentina necesita todos los meses.
 *
 * La formula del ajuste, para todo indice de serie:
 *
 *     coeficiente     = indice(fecha_de_ajuste) / indice(fecha_ancla)
 *     alquiler_nuevo  = alquiler_vigente * coeficiente
 *
 * La fecha ancla es el inicio del periodo de ajuste vigente: al firmar es la
 * fecha de inicio del contrato, y despues de cada ajuste pasa a ser la fecha de
 * ese ajuste. Encadenar asi (y no medir siempre contra el inicio del contrato)
 * es lo correcto: el alquiler vigente ya incorpora los ajustes anteriores, y
 * medir de nuevo desde el origen los aplicaria dos veces.
 *
 * Referencia: el ICL lo publica el BCRA a diario y combina IPC y RIPTE en
 * partes iguales. Desde el DNU 70/2023 el indice ya no es obligatorio: las
 * partes pactan libremente cual usar y cada cuanto, por eso el motor soporta
 * varios y una frecuencia configurable por contrato.
 */

// --- Resolucion de valores de la serie -------------------------------------

export interface IndexPoint {
  kind: IndexKind;
  date: Date;
  value: number;
}

export class IndexUnavailableError extends Error {
  constructor(
    readonly kind: IndexKind,
    readonly date: Date,
  ) {
    super(
      `No hay valor publicado de ${kind} para el ${date.toISOString().slice(0, 10)} ni antes.`,
    );
    this.name = "IndexUnavailableError";
  }
}

/**
 * Devuelve el valor del indice vigente a una fecha.
 *
 * Toma el ultimo valor publicado en o antes de la fecha pedida (`as-of`), que
 * es como funcionan las series financieras: si el BCRA no publico el domingo,
 * rige el valor del viernes. Nunca extrapola hacia adelante: si se pide una
 * fecha anterior al primer dato disponible, falla en vez de inventar un numero,
 * porque un ajuste mal calculado es peor que un ajuste que no se pudo calcular.
 */
export async function resolveIndexValue(
  kind: IndexKind,
  date: Date,
  countryCode = "AR",
): Promise<number> {
  const asOf = startOfDayUTC(date);

  const row = await db.indexValue.findFirst({
    where: { countryCode, kind, date: { lte: asOf } },
    orderBy: { date: "desc" },
    select: { value: true, date: true },
  });

  if (!row) throw new IndexUnavailableError(kind, asOf);

  // Para series mensuales el valor de un mes rige todo el mes: no hace falta
  // controlar la distancia. Para series diarias, un dato muy viejo indica que
  // la serie esta desactualizada y no se debe usar a ciegas.
  if (INDEX_FREQUENCY[kind] === "DAILY") {
    const staleDays = Math.round(
      (asOf.getTime() - row.date.getTime()) / 86_400_000,
    );
    if (staleDays > 45) throw new IndexUnavailableError(kind, asOf);
  }

  return row.value;
}

/** Fecha del ultimo valor cargado de una serie. Para avisar si esta atrasada. */
export async function latestIndexDate(
  kind: IndexKind,
  countryCode = "AR",
): Promise<Date | null> {
  const row = await db.indexValue.findFirst({
    where: { countryCode, kind },
    orderBy: { date: "desc" },
    select: { date: true },
  });
  return row?.date ?? null;
}

// --- Calculo del ajuste ----------------------------------------------------

export interface AdjustmentInput {
  /** Alquiler vigente antes del ajuste, en centavos. */
  currentRentCents: Cents;
  indexKind: IndexKind;
  /** Inicio del periodo de ajuste vigente. */
  anchorDate: Date;
  /** Fecha desde la que rige el alquiler nuevo. */
  effectiveDate: Date;
  /** Solo para FIXED_PCT: porcentaje por periodo (0.08 = 8%). */
  fixedPct?: number | null;
  countryCode?: string;
}

export interface AdjustmentResult {
  indexKind: IndexKind;
  anchorDate: Date;
  effectiveDate: Date;
  indexFrom: number | null;
  indexTo: number | null;
  /** Multiplicador aplicado al alquiler vigente. */
  coefficient: number;
  previousRentCents: Cents;
  newRentCents: Cents;
  /** Diferencia en centavos. */
  deltaCents: Cents;
  /** Variacion porcentual (0.152 = +15,2%). */
  variation: number;
}

/**
 * Calcula un ajuste sin persistir nada. Sirve tanto para simular en pantalla
 * como para aplicar: la misma funcion garantiza que lo que el usuario ve en la
 * simulacion es exactamente lo que se va a grabar.
 */
export async function computeAdjustment(
  input: AdjustmentInput,
): Promise<AdjustmentResult> {
  const {
    currentRentCents,
    indexKind,
    anchorDate,
    effectiveDate,
    fixedPct,
    countryCode = "AR",
  } = input;

  let indexFrom: number | null = null;
  let indexTo: number | null = null;
  let coefficient: number;

  if (indexKind === "NONE") {
    coefficient = 1;
  } else if (indexKind === "FIXED_PCT") {
    if (fixedPct === null || fixedPct === undefined) {
      throw new Error(
        "El contrato usa porcentaje fijo pero no tiene un porcentaje cargado.",
      );
    }
    coefficient = 1 + fixedPct;
  } else {
    indexFrom = await resolveIndexValue(indexKind, anchorDate, countryCode);
    indexTo = await resolveIndexValue(indexKind, effectiveDate, countryCode);

    if (indexFrom <= 0) {
      throw new Error(
        `El valor de ${indexKind} en la fecha ancla es ${indexFrom}; no se puede dividir por el.`,
      );
    }
    coefficient = indexTo / indexFrom;
  }

  const newRentCents = roundCents(currentRentCents * coefficient);

  return {
    indexKind,
    anchorDate: startOfDayUTC(anchorDate),
    effectiveDate: startOfDayUTC(effectiveDate),
    indexFrom,
    indexTo,
    coefficient,
    previousRentCents: currentRentCents,
    newRentCents,
    deltaCents: newRentCents - currentRentCents,
    variation: coefficient - 1,
  };
}

// --- Planificacion ---------------------------------------------------------

export interface AdjustmentScheduleEntry {
  /** Numero de ajuste dentro del contrato, empezando en 1. */
  ordinal: number;
  effectiveDate: Date;
}

/**
 * Arma el calendario completo de ajustes de un contrato.
 *
 * Los ajustes caen en el aniversario del inicio segun la frecuencia pactada
 * (trimestral, semestral, anual...). No se genera un ajuste que caiga en la
 * fecha de fin o despues: no tendria periodo al que aplicarse.
 */
export function buildAdjustmentSchedule(params: {
  startDate: Date;
  endDate: Date;
  adjustmentMonths: number;
  indexKind: IndexKind;
}): AdjustmentScheduleEntry[] {
  const { startDate, endDate, adjustmentMonths, indexKind } = params;

  if (indexKind === "NONE" || adjustmentMonths <= 0) return [];

  const entries: AdjustmentScheduleEntry[] = [];
  let ordinal = 1;

  for (;;) {
    const effectiveDate = addMonths(startDate, adjustmentMonths * ordinal);
    if (effectiveDate >= startOfDayUTC(endDate)) break;
    entries.push({ ordinal, effectiveDate });
    ordinal++;
    if (ordinal > 240) break; // corte de seguridad: 20 anios de ajustes mensuales
  }

  return entries;
}

/**
 * Proxima fecha de ajuste de un contrato a partir de su ancla.
 * Devuelve null si el contrato no ajusta o si el proximo ajuste cae fuera de
 * la vigencia.
 */
export function nextAdjustmentDate(params: {
  anchorDate: Date;
  endDate: Date;
  adjustmentMonths: number;
  indexKind: IndexKind;
}): Date | null {
  const { anchorDate, endDate, adjustmentMonths, indexKind } = params;
  if (indexKind === "NONE" || adjustmentMonths <= 0) return null;

  const next = addMonths(anchorDate, adjustmentMonths);
  return next < startOfDayUTC(endDate) ? next : null;
}

// --- Aplicacion ------------------------------------------------------------

/**
 * Aplica el ajuste que corresponda a un contrato y deja constancia.
 *
 * Todo ocurre dentro de una transaccion: se graba el registro historico, se
 * actualiza el alquiler vigente y se corre el ancla al nuevo periodo. Si algo
 * falla, no queda un contrato con el alquiler cambiado y sin historial que lo
 * justifique.
 *
 * @returns el resultado aplicado, o null si el contrato no tenia ajuste pendiente.
 */
export async function applyLeaseAdjustment(params: {
  /** La organizacion del usuario: un id de otra inmobiliaria no se toca. */
  orgId: string;
  leaseId: string;
  /** Fecha del ajuste. Por defecto, la que tiene agendada el contrato. */
  effectiveDate?: Date;
  notes?: string;
}): Promise<AdjustmentResult | null> {
  const { leaseId, notes } = params;

  const lease = await db.lease.findFirst({
    where: { id: leaseId, orgId: params.orgId },
    select: {
      id: true,
      orgId: true,
      currentRentCents: true,
      adjustmentIndex: true,
      adjustmentMonths: true,
      adjustmentFixedPct: true,
      adjustmentAnchorDate: true,
      nextAdjustmentDate: true,
      startDate: true,
      endDate: true,
      org: { select: { countryCode: true } },
    },
  });

  if (!lease) throw new Error(`No existe el contrato ${leaseId}.`);

  const indexKind = lease.adjustmentIndex as IndexKind;
  if (indexKind === "NONE") return null;

  const effectiveDate = startOfDayUTC(
    params.effectiveDate ?? lease.nextAdjustmentDate ?? new Date(),
  );
  const anchorDate = startOfDayUTC(
    lease.adjustmentAnchorDate ?? lease.startDate,
  );

  if (effectiveDate <= anchorDate) {
    throw new Error(
      "La fecha del ajuste debe ser posterior al inicio del periodo vigente.",
    );
  }

  const result = await computeAdjustment({
    currentRentCents: Number(lease.currentRentCents),
    indexKind,
    anchorDate,
    effectiveDate,
    fixedPct: lease.adjustmentFixedPct,
    countryCode: lease.org.countryCode,
  });

  const followingDate = nextAdjustmentDate({
    anchorDate: effectiveDate,
    endDate: lease.endDate,
    adjustmentMonths: lease.adjustmentMonths,
    indexKind,
  });

  await db.$transaction(async (tx) => {
    await tx.leaseAdjustment.create({
      data: {
        leaseId: lease.id,
        effectiveDate,
        indexKind,
        indexFrom: result.indexFrom,
        indexTo: result.indexTo,
        coefficient: result.coefficient,
        previousRentCents: BigInt(result.previousRentCents),
        newRentCents: BigInt(result.newRentCents),
        status: "APPLIED",
        notes: notes ?? null,
      },
    });

    await tx.lease.update({
      where: { id: lease.id },
      data: {
        currentRentCents: BigInt(result.newRentCents),
        adjustmentAnchorDate: effectiveDate,
        nextAdjustmentDate: followingDate,
      },
    });
  });

  return result;
}

/**
 * Contratos con un ajuste pendiente a una fecha dada.
 * Alimenta el aviso del tablero y la corrida mensual de ajustes.
 */
export async function findPendingAdjustments(params: {
  orgId: string;
  asOf?: Date;
}) {
  const asOf = startOfDayUTC(params.asOf ?? new Date());

  return db.lease.findMany({
    where: {
      orgId: params.orgId,
      status: "ACTIVE",
      adjustmentIndex: { not: "NONE" },
      nextAdjustmentDate: { lte: asOf },
    },
    select: {
      id: true,
      number: true,
      currentRentCents: true,
      adjustmentIndex: true,
      nextAdjustmentDate: true,
      adjustmentAnchorDate: true,
      startDate: true,
      unit: {
        select: {
          label: true,
          property: { select: { name: true, addressLine: true } },
        },
      },
    },
    orderBy: { nextAdjustmentDate: "asc" },
  });
}
