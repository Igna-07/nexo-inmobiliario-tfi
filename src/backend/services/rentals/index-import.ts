import { db } from "@/backend/database/db";
import { civilDate } from "@/shared/utils/dates";
import type { IndexKind } from "@/shared/domain/enums";

/**
 * IMPORTACION DE SERIES DE INDICES
 *
 * Los valores de ICL y UVA se traen de la API publica del BCRA. No se calculan
 * ni se estiman: el ajuste de un alquiler tiene que poder cruzarse contra la
 * publicacion oficial, porque si un inquilino discute el aumento, la fuente es
 * la prueba.
 *
 * API: https://api.bcra.gob.ar/estadisticas/v4.0/monetarias/{idVariable}
 * (las versiones v2 y v3 estan deprecadas y responden 410).
 *
 * IPC lo publica el INDEC, no el BCRA, y no expone una API equivalente: se
 * carga por importacion manual (ver `importIndexValues`).
 */

/** Variables del BCRA que alimentan el motor de ajuste. */
export const BCRA_VARIABLES: Partial<Record<IndexKind, number>> = {
  /** Indice para Contratos de Locacion, Ley 27.551. Base 30/6/2020 = 1. Diario. */
  ICL: 40,
  /** Unidad de Valor Adquisitivo. Base 31/3/2016 = 14,05. Diario. */
  UVA: 31,
};

const BCRA_BASE = "https://api.bcra.gob.ar/estadisticas/v4.0/monetarias";

interface BcraResponse {
  status: number;
  metadata?: { resultset?: { count: number; offset: number; limit: number } };
  results?: { idVariable: number; detalle: { fecha: string; valor: number }[] }[];
  errorMessages?: string[];
}

export interface ImportResult {
  kind: IndexKind;
  fetched: number;
  inserted: number;
  from: string | null;
  to: string | null;
}

/**
 * Descarga una serie del BCRA y la guarda.
 *
 * Usa `createMany` con `skipDuplicates` contra la clave (pais, indice, fecha):
 * volver a correr la importacion es seguro y solo agrega lo que falta, que es
 * el uso normal (una corrida diaria que trae los ultimos dias).
 */
export async function importBcraSeries(params: {
  kind: IndexKind;
  from?: Date;
  to?: Date;
  countryCode?: string;
}): Promise<ImportResult> {
  const { kind, countryCode = "AR" } = params;

  const variableId = BCRA_VARIABLES[kind];
  if (!variableId) {
    throw new Error(
      `El indice ${kind} no se publica en la API del BCRA. Usa importIndexValues para cargarlo.`,
    );
  }

  // Por defecto, desde el origen de la serie del ICL (Ley 27.551).
  const from = params.from ?? civilDate(2020, 6, 30);
  const to = params.to ?? new Date();

  const iso = (d: Date) => d.toISOString().slice(0, 10);

  const collected: { fecha: string; valor: number }[] = [];
  const LIMIT = 3000;
  let offset = 0;

  for (;;) {
    const url = `${BCRA_BASE}/${variableId}?desde=${iso(from)}&hasta=${iso(to)}&limit=${LIMIT}&offset=${offset}`;

    const response = await fetch(url, {
      headers: { Accept: "application/json" },
      cache: "no-store",
    });

    if (!response.ok) {
      throw new Error(
        `El BCRA respondio ${response.status} al pedir ${kind}. Reintenta mas tarde.`,
      );
    }

    const payload = (await response.json()) as BcraResponse;
    if (payload.status !== 200) {
      throw new Error(
        `El BCRA rechazo la consulta de ${kind}: ${payload.errorMessages?.join("; ") ?? "sin detalle"}`,
      );
    }

    const detalle = payload.results?.[0]?.detalle ?? [];
    collected.push(...detalle);

    const count = payload.metadata?.resultset?.count ?? detalle.length;
    offset += LIMIT;
    if (offset >= count || detalle.length === 0) break;
  }

  if (collected.length === 0) {
    return { kind, fetched: 0, inserted: 0, from: null, to: null };
  }

  const rows = collected
    .filter((d) => Number.isFinite(d.valor) && d.valor > 0)
    .map((d) => {
      const [y, m, day] = d.fecha.split("-").map(Number);
      return {
        countryCode,
        kind,
        date: civilDate(y!, m!, day!),
        value: d.valor,
        source: `BCRA v4.0 var ${variableId}`,
      };
    })
    .sort((a, b) => a.date.getTime() - b.date.getTime());

  const inserted = await insertMissing(rows);

  return {
    kind,
    fetched: rows.length,
    inserted,
    from: rows[0]!.date.toISOString().slice(0, 10),
    to: rows[rows.length - 1]!.date.toISOString().slice(0, 10),
  };
}

interface IndexRow {
  countryCode: string;
  kind: string;
  date: Date;
  value: number;
  source: string;
}

/**
 * Inserta solo los valores que todavia no estan cargados.
 *
 * No se usa `skipDuplicates` de `createMany` porque SQLite no lo soporta (es
 * exclusivo de PostgreSQL y MySQL). Filtrar contra lo existente funciona igual
 * en los tres motores, que es justamente lo que necesita un proyecto que se
 * desarrolla en SQLite y se despliega en Postgres.
 */
async function insertMissing(rows: IndexRow[]): Promise<number> {
  if (rows.length === 0) return 0;

  const countryCode = rows[0]!.countryCode;
  const kind = rows[0]!.kind;

  const existing = await db.indexValue.findMany({
    where: {
      countryCode,
      kind,
      date: { gte: rows[0]!.date, lte: rows[rows.length - 1]!.date },
    },
    select: { date: true },
  });

  const known = new Set(existing.map((e) => e.date.getTime()));
  const missing = rows.filter((r) => !known.has(r.date.getTime()));
  if (missing.length === 0) return 0;

  // Se inserta por lotes: SQLite limita la cantidad de parametros por sentencia.
  const BATCH = 500;
  let inserted = 0;
  for (let i = 0; i < missing.length; i += BATCH) {
    const result = await db.indexValue.createMany({
      data: missing.slice(i, i + BATCH),
    });
    inserted += result.count;
  }

  return inserted;
}

/**
 * Carga manual de valores. Es la via para el IPC del INDEC y para cualquier
 * indice de otro pais cuando se active el multi-pais.
 */
export async function importIndexValues(params: {
  kind: IndexKind;
  countryCode?: string;
  source?: string;
  values: { date: Date; value: number }[];
}): Promise<{ inserted: number }> {
  const { kind, countryCode = "AR", source = "Carga manual", values } = params;

  const rows = values
    .map((v) => ({ countryCode, kind, date: v.date, value: v.value, source }))
    .sort((a, b) => a.date.getTime() - b.date.getTime());

  return { inserted: await insertMissing(rows) };
}

/** Estado de todas las series: para avisar en el tablero si alguna se atraso. */
export async function getSeriesStatus(countryCode = "AR") {
  const grouped = await db.indexValue.groupBy({
    by: ["kind"],
    where: { countryCode },
    _count: { _all: true },
    _max: { date: true },
    _min: { date: true },
  });

  return grouped.map((g) => ({
    kind: g.kind as IndexKind,
    count: g._count._all,
    firstDate: g._min.date,
    lastDate: g._max.date,
    /** Dias transcurridos desde el ultimo valor publicado. */
    staleDays: g._max.date
      ? Math.floor((Date.now() - g._max.date.getTime()) / 86_400_000)
      : null,
  }));
}

// --- Carga, correccion y baja de un valor puntual --------------------------
//
// La importacion del BCRA solo agrega lo que falta: no corrige ni borra. Estas
// tres funciones son la via para el IPC (que el INDEC publica como un numero en
// una pagina, sin API) y para arreglar un valor cargado mal, que antes era un
// dato imposible de tocar desde el sistema.

/** El valor cargado para una fecha exacta, o null si no hay. */
export async function findIndexValue(params: {
  kind: IndexKind;
  date: Date;
  countryCode?: string;
}) {
  const { kind, date, countryCode = "AR" } = params;
  return db.indexValue.findUnique({
    where: { countryCode_kind_date: { countryCode, kind, date } },
    select: { id: true, value: true, source: true, date: true, kind: true },
  });
}

/** Alta o correccion de un valor. La clave es (pais, indice, fecha). */
export async function upsertIndexValue(params: {
  kind: IndexKind;
  date: Date;
  value: number;
  countryCode?: string;
  source?: string;
}): Promise<{ created: boolean }> {
  const { kind, date, value, countryCode = "AR", source = "Carga manual" } = params;

  const existing = await findIndexValue({ kind, date, countryCode });
  if (existing) {
    await db.indexValue.update({ where: { id: existing.id }, data: { value, source } });
    return { created: false };
  }

  await db.indexValue.create({
    data: { countryCode, kind, date, value, source },
  });
  return { created: true };
}

export async function deleteIndexValue(id: string, countryCode = "AR"): Promise<boolean> {
  // El id ya identifica la fila; el countryCode se exige igual para que una
  // organizacion de otro pais no pueda borrar la serie ajena por id.
  const { count } = await db.indexValue.deleteMany({ where: { id, countryCode } });
  return count > 0;
}

/**
 * Cuantos ajustes YA APLICADOS usaron un valor puntual de la serie.
 *
 * `LeaseAdjustment` guarda el valor del indice que uso (`indexFrom`/`indexTo`)
 * como copia exacta del Float de la serie, asi que la igualdad alcanza para
 * encontrarlos sin recalcular nada. No se filtra por organizacion a proposito:
 * la serie es global por pais, y si se toca el valor hay que avisar por todos
 * los ajustes que dependieron de el, no solo por los de quien esta mirando.
 */
export async function countAdjustmentsUsingValue(params: {
  kind: IndexKind;
  value: number;
}): Promise<number> {
  return db.leaseAdjustment.count({
    where: {
      indexKind: params.kind,
      status: "APPLIED",
      OR: [{ indexFrom: params.value }, { indexTo: params.value }],
    },
  });
}
