import { db } from "@/backend/database/db";
import { SERIES_DEFAULT_PREFIX, type SeriesKind } from "@/shared/domain/enums";

/**
 * Numeradores correlativos por organizacion.
 *
 * Los recibos y las liquidaciones no pueden tener huecos ni repetidos: son los
 * comprobantes que respaldan movimientos de fondos de terceros. Por eso el
 * contador vive en la base (no en memoria) y se incrementa DENTRO de la misma
 * transaccion que crea el documento. Si la creacion falla, el numero vuelve
 * atras solo, porque el rollback lo alcanza tambien.
 */

/** Cliente Prisma o el handle de una transaccion en curso. */
type Executor = typeof db | Parameters<Parameters<typeof db.$transaction>[0]>[0];

/**
 * Reserva el siguiente numero de una serie y lo devuelve ya formateado.
 *
 * DEBE llamarse con el `tx` de la transaccion que crea el documento. Llamarlo
 * con el cliente suelto reserva un numero que se pierde si despues algo falla.
 */
export async function nextNumber(
  tx: Executor,
  orgId: string,
  kind: SeriesKind,
): Promise<string> {
  const series = await tx.numberSeries.upsert({
    where: { orgId_kind: { orgId, kind } },
    create: {
      orgId,
      kind,
      prefix: SERIES_DEFAULT_PREFIX[kind],
      padding: 6,
      next: 2,
    },
    update: { next: { increment: 1 } },
    select: { prefix: true, padding: true, next: true },
  });

  // `upsert` devuelve el estado POSTERIOR al incremento, asi que el numero que
  // corresponde a este documento es el anterior. En el alta el registro nace
  // con next=2, de modo que el primer documento se lleva el 1.
  const assigned = series.next - 1;

  return `${series.prefix}${String(assigned).padStart(series.padding, "0")}`;
}

/** Crea los numeradores de una organizacion nueva. */
export async function initSeries(tx: Executor, orgId: string): Promise<void> {
  const kinds = Object.keys(SERIES_DEFAULT_PREFIX) as SeriesKind[];
  for (const kind of kinds) {
    await tx.numberSeries.upsert({
      where: { orgId_kind: { orgId, kind } },
      create: {
        orgId,
        kind,
        prefix: SERIES_DEFAULT_PREFIX[kind],
        padding: 6,
        next: 1,
      },
      update: {},
    });
  }
}
