/**
 * REGLAS DE LA CARGA MANUAL DE VALORES DE INDICES
 *
 * Vive aparte de `actions.ts` y sin tocar la base por dos razones concretas:
 * el formulario es un componente cliente y no puede arrastrar `@/lib/db`, y
 * esta logica decide plata (un valor de indice es el divisor de un ajuste de
 * alquiler), asi que tiene que poder probarse sola, sin Postgres
 * (tests/test-index-values.ts).
 *
 * Por que existe la carga manual: el IPC lo publica el INDEC y no expone una
 * API como la del BCRA, igual que el CER y el CVS en la practica. Sin esta via
 * un contrato pactado en IPC queda congelado para siempre, porque el motor de
 * ajuste nunca encuentra un valor y falla (ver `resolveIndexValue`).
 */

import { daysBetween, formatDate, fromDateInput } from "@/shared/utils/dates";
import {
  INDEX_FREQUENCY,
  SERIES_INDEX_KINDS,
  type IndexKind,
} from "@/shared/domain/enums";

/**
 * Indices que admiten carga manual: los que el motor resuelve leyendo una
 * serie. FIXED_PCT y NONE quedan afuera a proposito: el porcentaje fijo se
 * pacta en el contrato (`Lease.adjustmentFixedPct`) y "sin ajuste" no tiene
 * valor posible. Guardar una fila para esos dos seria un dato que nadie lee
 * nunca, que es otra forma de callejon sin salida.
 */
export const MANUAL_INDEX_KINDS = SERIES_INDEX_KINDS;

/** Fecha mas vieja admitida: antes de eso no hay serie util en el sistema. */
const MIN_YEAR = 1990;

/** Techo de cordura: ningun indice real llega ahi; un pegado mal sale a la luz. */
const MAX_VALUE = 1_000_000_000;

/**
 * Interpreta lo que un operador escribe en el campo del valor.
 *
 * Un valor de indice NO es plata: no se guarda en centavos, es un Float en la
 * base (`IndexValue.value`) porque es un coeficiente, no un importe, y se usa
 * dividiendo. Por eso no se reusa `parseAmount` de `@/lib/money`.
 *
 * La ambiguedad se resuelve igual que en los campos de importe, para que el
 * operador no tenga que acordarse de dos reglas distintas: si hay coma, la
 * coma es el decimal y los puntos son miles ("1.234,56"). Si solo hay punto,
 * es decimal salvo que deje exactamente 3 digitos a la derecha, caso en que se
 * lee como separador de miles ("1.234" = mil doscientos treinta y cuatro).
 *
 * @returns el numero, o null si el texto no representa un valor valido.
 */
export function parseIndexValue(input: string): number | null {
  if (typeof input !== "string") return null;

  // Un signo menos no se limpia, se rechaza: ningun indice es negativo, y
  // tragarse el signo convertiria un -5 tipeado por error en un 5 valido.
  if (input.includes("-")) return null;

  const cleaned = input.trim().replace(/[^\d,.]/g, "");
  if (cleaned === "") return null;

  const hasComma = cleaned.includes(",");
  const dots = cleaned.split(".").length - 1;

  let normalized: string;
  if (hasComma) {
    normalized = cleaned.replace(/\./g, "").replace(",", ".");
  } else if (dots === 1 && !/\.\d{3}$/.test(cleaned)) {
    normalized = cleaned;
  } else {
    normalized = cleaned.replace(/\./g, "");
  }

  const value = Number(normalized);
  if (!Number.isFinite(value)) return null;
  if (value <= 0 || value >= MAX_VALUE) return null;

  // 6 decimales: mas precision que la que publica cualquier indice, y corta el
  // ruido binario de un 0,1 + 0,2 antes de que entre a la base.
  return Math.round(value * 1e6) / 1e6;
}

export interface IndexValueDraft {
  kind: IndexKind;
  date: Date;
  value: number;
}

/**
 * Valida la carga completa. Devuelve el error listo para mostrar o el dato ya
 * normalizado; nunca las dos cosas.
 *
 * `now` entra por parametro: la fecha de negocio se calcula en el servidor y
 * nunca se lee el reloj durante el render del cliente.
 */
export function parseIndexValueDraft(
  raw: { kind: string; date: string; value: string },
  now: Date,
): { error: string } | { draft: IndexValueDraft } {
  if (!(MANUAL_INDEX_KINDS as readonly string[]).includes(raw.kind)) {
    return {
      error:
        "Elegi un indice de serie (ICL, IPC, UVA, CER o CVS). El porcentaje fijo se pacta en el contrato, no se carga aca.",
    };
  }
  const kind = raw.kind as IndexKind;

  const date = fromDateInput(raw.date);
  if (!date) return { error: "Ingresa la fecha del valor." };
  if (date.getUTCFullYear() < MIN_YEAR) {
    return { error: `La fecha tiene que ser posterior a ${MIN_YEAR}.` };
  }
  if (date > now) {
    return {
      error: `No se puede cargar un valor con fecha futura (${formatDate(date)}): ningun organismo lo publico todavia.`,
    };
  }

  const value = parseIndexValue(raw.value);
  if (value === null) {
    return {
      error:
        "El valor tiene que ser un numero mayor a cero. Usa la coma para los decimales: 1.234,56",
    };
  }

  return { draft: { kind, date, value } };
}

/** Texto del choque contra la clave unica (pais, indice, fecha). */
export function duplicateMessage(
  kind: IndexKind,
  date: Date,
  currentValue: number,
): string {
  return `Ya hay un valor de ${kind} para el ${formatDate(date)}: ${formatIndexValue(currentValue)}. Marca "sobrescribir" si lo queres corregir.`;
}

/** Como se muestra un valor de indice: hasta 6 decimales, sin ceros de relleno. */
export function formatIndexValue(value: number): string {
  return value.toLocaleString("es-AR", { maximumFractionDigits: 6 });
}

/** Valor para un campo de texto editable (coma decimal, sin miles). */
export function toIndexValueInput(value: number): string {
  return String(value).replace(".", ",");
}

// --- Atraso de la serie ----------------------------------------------------

export interface StaleState {
  tone: "neutral" | "ok" | "warn" | "danger";
  /** Etiqueta corta para el badge de la tabla. */
  label: string;
  /** Explicacion de una linea; vacia si la serie esta al dia. */
  detail: string;
}

/**
 * Umbrales de atraso segun la periodicidad del indice.
 *
 * ICL, UVA y CER son diarios: dos dias de atraso es un fin de semana, cinco ya
 * es una importacion que dejo de correr. El motor directamente se niega a usar
 * una serie diaria con mas de 45 dias de atraso (`resolveIndexValue`).
 *
 * IPC y CVS son mensuales y el INDEC publica el dato del mes pasado a mediados
 * del siguiente: 40 dias de atraso es lo normal, no una alarma. Recien pasados
 * los 75 falta un mes entero.
 */
const STALE_THRESHOLDS: Record<"DAILY" | "MONTHLY" | "NONE", { ok: number; warn: number }> = {
  DAILY: { ok: 2, warn: 5 },
  MONTHLY: { ok: 45, warn: 75 },
  NONE: { ok: 45, warn: 75 },
};

/**
 * Estado visible de una serie.
 *
 * Un indice sin valor reciente congela en silencio todos los contratos que lo
 * usan: el ajuste no falla con un cartel, simplemente no se puede calcular. Por
 * eso el estado se muestra por indice y no solo como un numero global.
 */
export function indexStaleState(
  kind: IndexKind,
  lastDate: Date | null,
  now: Date,
): StaleState {
  if (!lastDate) {
    return {
      tone: "neutral",
      label: "sin valores",
      detail: `No hay ningun valor de ${kind} cargado: los contratos ajustados por ${kind} no se pueden ajustar hasta que cargues uno.`,
    };
  }

  const days = Math.max(0, daysBetween(lastDate, now));
  const { ok, warn } = STALE_THRESHOLDS[INDEX_FREQUENCY[kind]];

  if (days <= ok) return { tone: "ok", label: "al dia", detail: "" };

  const label = `ultimo valor hace ${days} dias`;
  const detail = `El ultimo valor de ${kind} es del ${formatDate(lastDate)}. Los ajustes que se calculen ahora van a usar ese valor, no el de hoy.`;

  return { tone: days <= warn ? "warn" : "danger", label, detail };
}
