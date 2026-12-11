/**
 * Utilidades de fecha y periodo.
 *
 * CONVENCION DEL PROYECTO: las fechas de negocio (vencimiento de una cuota,
 * inicio de un contrato, fecha de un indice) son fechas civiles, no instantes.
 * Se guardan como UTC medianoche para que no se corran un dia segun el huso del
 * servidor. Argentina es UTC-3: un `new Date("2026-01-10")` interpretado en
 * hora local daria 9 de enero a las 21:00, y una cuota vencida un dia antes de
 * lo pactado es un punitorio mal cobrado.
 */

/** Construye una fecha civil en UTC medianoche. `month` es 1-12. */
export function civilDate(year: number, month: number, day: number): Date {
  return new Date(Date.UTC(year, month - 1, day, 0, 0, 0, 0));
}

/** Normaliza cualquier Date a UTC medianoche del mismo dia civil. */
export function startOfDayUTC(date: Date): Date {
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
  );
}

/** Hoy, como fecha civil UTC. */
export function today(): Date {
  return startOfDayUTC(new Date());
}

/** Cantidad de dias del mes. `month` es 1-12. */
export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/**
 * Suma meses conservando el dia, con recorte al ultimo dia del mes destino.
 * El 31 de enero + 1 mes da 28/29 de febrero, no el 2 o 3 de marzo.
 */
export function addMonths(date: Date, months: number): Date {
  const y = date.getUTCFullYear();
  const m = date.getUTCMonth();
  const d = date.getUTCDate();

  const targetMonthIndex = m + months;
  const targetYear = y + Math.floor(targetMonthIndex / 12);
  const targetMonth = ((targetMonthIndex % 12) + 12) % 12;

  const maxDay = daysInMonth(targetYear, targetMonth + 1);
  return new Date(Date.UTC(targetYear, targetMonth, Math.min(d, maxDay)));
}

export function addDays(date: Date, days: number): Date {
  const copy = new Date(date.getTime());
  copy.setUTCDate(copy.getUTCDate() + days);
  return startOfDayUTC(copy);
}

/** Dias calendario enteros entre dos fechas civiles (b - a). */
export function daysBetween(a: Date, b: Date): number {
  const MS_PER_DAY = 86_400_000;
  return Math.round(
    (startOfDayUTC(b).getTime() - startOfDayUTC(a).getTime()) / MS_PER_DAY,
  );
}

/** Meses enteros transcurridos entre dos fechas. */
export function monthsBetween(a: Date, b: Date): number {
  const years = b.getUTCFullYear() - a.getUTCFullYear();
  const months = b.getUTCMonth() - a.getUTCMonth();
  const total = years * 12 + months;
  return b.getUTCDate() < a.getUTCDate() ? total - 1 : total;
}

// --- Periodos mensuales ----------------------------------------------------

/** Un periodo de devengo: un mes calendario de un contrato. */
export interface Period {
  year: number;
  /** 1-12. */
  month: number;
}

export function periodOf(date: Date): Period {
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1 };
}

export function currentPeriod(): Period {
  return periodOf(today());
}

/** Clave ordenable de un periodo: 2026 * 12 + mes. */
export function periodIndex(p: Period): number {
  return p.year * 12 + (p.month - 1);
}

export function periodFromIndex(index: number): Period {
  return { year: Math.floor(index / 12), month: (index % 12) + 1 };
}

export function addPeriods(p: Period, count: number): Period {
  return periodFromIndex(periodIndex(p) + count);
}

export function comparePeriods(a: Period, b: Period): number {
  return periodIndex(a) - periodIndex(b);
}

export function periodsBetween(from: Period, to: Period): Period[] {
  const out: Period[] = [];
  for (let i = periodIndex(from); i <= periodIndex(to); i++) {
    out.push(periodFromIndex(i));
  }
  return out;
}

/** Primer dia del periodo. */
export function periodStart(p: Period): Date {
  return civilDate(p.year, p.month, 1);
}

/** Ultimo dia del periodo. */
export function periodEnd(p: Period): Date {
  return civilDate(p.year, p.month, daysInMonth(p.year, p.month));
}

/**
 * Fecha de vencimiento de una cuota: el dia pactado dentro del periodo,
 * recortado si el mes es mas corto (dueDay 31 en febrero vence el 28).
 */
export function dueDateFor(p: Period, dueDay: number): Date {
  const clamped = Math.min(Math.max(dueDay, 1), daysInMonth(p.year, p.month));
  return civilDate(p.year, p.month, clamped);
}

// --- Formateo --------------------------------------------------------------

const MONTH_NAMES = [
  "enero",
  "febrero",
  "marzo",
  "abril",
  "mayo",
  "junio",
  "julio",
  "agosto",
  "septiembre",
  "octubre",
  "noviembre",
  "diciembre",
] as const;

/** "marzo 2026" */
export function formatPeriod(p: Period): string {
  return `${MONTH_NAMES[p.month - 1]} ${p.year}`;
}

/** "03/2026" */
export function formatPeriodShort(p: Period): string {
  return `${String(p.month).padStart(2, "0")}/${p.year}`;
}

/** "10/03/2026" */
export function formatDate(date: Date | null | undefined): string {
  if (!date) return "-";
  const d = startOfDayUTC(date);
  return `${String(d.getUTCDate()).padStart(2, "0")}/${String(
    d.getUTCMonth() + 1,
  ).padStart(2, "0")}/${d.getUTCFullYear()}`;
}

/** "10 de marzo de 2026" */
export function formatDateLong(date: Date | null | undefined): string {
  if (!date) return "-";
  const d = startOfDayUTC(date);
  return `${d.getUTCDate()} de ${MONTH_NAMES[d.getUTCMonth()]} de ${d.getUTCFullYear()}`;
}

/** Valor para un <input type="date">. */
export function toDateInput(date: Date | null | undefined): string {
  if (!date) return "";
  return startOfDayUTC(date).toISOString().slice(0, 10);
}

/** Lee un <input type="date"> como fecha civil UTC. */
export function fromDateInput(value: string): Date | null {
  if (!value) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) return null;
  return civilDate(Number(match[1]), Number(match[2]), Number(match[3]));
}

// --- Instantes en hora argentina ---------------------------------------------
// Para marcas de tiempo reales (un mensaje de chat), no para fechas civiles.
// Argentina es UTC-3 todo el año, sin horario de verano.

const AR_OFFSET_MS = 3 * 3_600_000;
const pad2 = (n: number) => String(n).padStart(2, "0");

/** Dia argentino de un instante, como fecha civil. */
export function arDay(instant: Date): Date {
  return startOfDayUTC(new Date(instant.getTime() - AR_OFFSET_MS));
}

/** Instante en que empezo el dia argentino de `now`. */
export function startOfTodayAR(now: Date = new Date()): Date {
  return new Date(arDay(now).getTime() + AR_OFFSET_MS);
}

/** "14:05", en hora argentina. */
export function formatClock(instant: Date): string {
  const d = new Date(instant.getTime() - AR_OFFSET_MS);
  return `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}`;
}

/** Como en una bandeja de chat: la hora si es de hoy, "Ayer", o la fecha. */
export function formatChatStamp(instant: Date, now: Date = new Date()): string {
  const days = daysBetween(arDay(instant), arDay(now));
  if (days <= 0) return formatClock(instant);
  if (days === 1) return "Ayer";
  return formatDate(arDay(instant));
}

/** "5 min", "2 h", "3 d": para "esperando hace...". */
export function formatWait(since: Date, now: Date = new Date()): string {
  const minutes = Math.max(0, Math.floor((now.getTime() - since.getTime()) / 60_000));
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 48 * 60) return `${Math.floor(minutes / 60)} h`;
  return `${Math.floor(minutes / 1440)} d`;
}
