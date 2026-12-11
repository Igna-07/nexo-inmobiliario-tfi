import { civilDate } from "@/shared/utils/dates";

/**
 * TITULARIDAD CON HISTORIA
 *
 * Una unidad puede cambiar de dueno a mitad de mes. Si la titularidad se
 * reemplazara al editarla, la liquidacion de ese mes usaria al titular nuevo
 * para plata que se cobro cuando la unidad era del anterior. Por eso cada
 * reparto tiene vigencia: `startDate` inclusive, `endDate` EXCLUSIVO (es el dia
 * en que empieza el reparto siguiente).
 *
 * El reparto con el que nace una unidad vale "desde siempre": cualquier cobro
 * anterior a la carga en el sistema le corresponde a quien figuraba como dueno.
 */
export const SINCE_ALWAYS = civilDate(1970, 1, 1);

/** Filtro de Prisma para el reparto vigente hoy. */
export const CURRENT_OWNERSHIP = { endDate: null } as const;

export interface DatedOwnership {
  ownerId: string;
  share: number;
  startDate: Date;
  endDate: Date | null;
}

/**
 * Titulares vigentes en una fecha. Es la regla que decide de quien es cada peso
 * cobrado, y la usan la liquidacion y la lista de pendientes de rendir.
 */
export function ownersAt<T extends DatedOwnership>(
  ownerships: readonly T[],
  date: Date,
): T[] {
  const t = date.getTime();
  return ownerships.filter(
    (o) =>
      o.startDate.getTime() <= t && (o.endDate === null || o.endDate.getTime() > t),
  );
}
