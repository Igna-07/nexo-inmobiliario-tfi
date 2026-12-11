/**
 * Aritmetica monetaria.
 *
 * REGLA DE ORO DEL PROYECTO: el dinero NUNCA es un Float.
 * Todo importe circula como un entero de centavos (`Cents`). Los decimales
 * binarios de IEEE-754 no pueden representar 0,10 exactamente, y en un sistema
 * que liquida fondos de terceros ese error se acumula y termina en un descuadre
 * que hay que explicarle a un propietario.
 *
 * Rango seguro: Number.MAX_SAFE_INTEGER = 9.007e15 centavos ~= 90 billones de
 * ARS. Muy por encima de cualquier cartera real. En la base se guarda BigInt,
 * asi que la persistencia no tiene techo; el limite aplica solo en memoria.
 */

/** Importe entero expresado en la menor unidad de la moneda (centavos). */
export type Cents = number;

// --- Conversion ------------------------------------------------------------

/** Convierte el BigInt que devuelve Prisma a centavos usables en la app. */
export function toCents(value: bigint | number | null | undefined): Cents {
  if (value === null || value === undefined) return 0;
  if (typeof value === "number") return Math.round(value);
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new RangeError(
      `Importe fuera del rango seguro de JavaScript: ${value.toString()}`,
    );
  }
  return Number(value);
}

/** Convierte centavos al BigInt que espera Prisma. */
export function toBigInt(cents: Cents): bigint {
  if (!Number.isFinite(cents)) {
    throw new TypeError(`Importe invalido: ${cents}`);
  }
  return BigInt(Math.round(cents));
}

/** Pasa una cantidad en unidades (pesos) a centavos. */
export function fromUnits(units: number): Cents {
  return Math.round(units * 100);
}

/** Pasa centavos a unidades (pesos). Solo para mostrar o exportar, no para calcular. */
export function toUnits(cents: Cents): number {
  return cents / 100;
}

// --- Parseo de entrada del usuario ----------------------------------------

/**
 * Interpreta lo que un usuario argentino escribe en un campo de importe.
 *
 * Acepta "1.234,56", "1234,56", "1234.56", "$ 1.234,56", "1234".
 * La ambiguedad real es "1.234": puede ser mil doscientos treinta y cuatro
 * (separador de miles) o uno coma doscientos treinta y cuatro. Se resuelve asi:
 * si hay coma, la coma manda como decimal y el punto es miles. Si solo hay
 * punto, se lo toma como decimal unicamente cuando deja 1 o 2 digitos a la
 * derecha; con 3 digitos se asume separador de miles, que es el uso local.
 *
 * @returns centavos, o null si el texto no representa un numero.
 */
export function parseAmount(input: string): Cents | null {
  if (typeof input !== "string") return null;

  const cleaned = input.trim().replace(/[^\d,.-]/g, "");
  if (cleaned === "" || cleaned === "-") return null;

  const negative = cleaned.startsWith("-");
  const digits = cleaned.replace(/-/g, "");

  const hasComma = digits.includes(",");
  const hasDot = digits.includes(".");

  let normalized: string;

  if (hasComma) {
    // La coma es el decimal; los puntos son separadores de miles.
    normalized = digits.replace(/\./g, "").replace(",", ".");
  } else if (hasDot) {
    const parts = digits.split(".");
    const last = parts[parts.length - 1] ?? "";
    if (parts.length === 2 && last.length <= 2) {
      normalized = digits; // "1234.5" / "1234.56" -> decimal
    } else {
      normalized = digits.replace(/\./g, ""); // "1.234" / "1.234.567" -> miles
    }
  } else {
    normalized = digits;
  }

  const value = Number(normalized);
  if (!Number.isFinite(value)) return null;

  const cents = Math.round(value * 100);
  return negative ? -cents : cents;
}

// --- Formateo --------------------------------------------------------------

const FORMATTER_CACHE = new Map<string, Intl.NumberFormat>();

function formatter(currency: string, locale: string, decimals: number) {
  const key = `${currency}|${locale}|${decimals}`;
  let f = FORMATTER_CACHE.get(key);
  if (!f) {
    f = new Intl.NumberFormat(locale, {
      style: "currency",
      currency,
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
    FORMATTER_CACHE.set(key, f);
  }
  return f;
}

export interface FormatOptions {
  currency?: string;
  locale?: string;
  /** Oculta los centavos. Util en tableros donde los importes son grandes. */
  hideDecimals?: boolean;
  /** Antepone "+" a los positivos. Util en liquidaciones. */
  showSign?: boolean;
}

/** Formatea centavos como moneda. Por defecto ARS en formato local. */
export function formatMoney(cents: Cents, options: FormatOptions = {}): string {
  const {
    currency = "ARS",
    locale = "es-AR",
    hideDecimals = false,
    showSign = false,
  } = options;

  const decimals = hideDecimals ? 0 : 2;
  const text = formatter(currency, locale, decimals).format(toUnits(cents));

  if (showSign && cents > 0) return `+${text}`;
  return text;
}

/** Formatea sin simbolo de moneda: "1.234,56". Para tablas densas y CSV. */
export function formatNumber(cents: Cents, hideDecimals = false): string {
  return new Intl.NumberFormat("es-AR", {
    minimumFractionDigits: hideDecimals ? 0 : 2,
    maximumFractionDigits: hideDecimals ? 0 : 2,
  }).format(toUnits(cents));
}

/** Formatea una tasa (0.085) como porcentaje ("8,5%"). */
export function formatRate(rate: number, decimals = 2): string {
  return new Intl.NumberFormat("es-AR", {
    style: "percent",
    minimumFractionDigits: 0,
    maximumFractionDigits: decimals,
  }).format(rate);
}

// --- Operaciones -----------------------------------------------------------

/**
 * Aplica un porcentaje a un importe y redondea al centavo.
 *
 * Redondeo half-away-from-zero (no el half-even de Math.round, que sesga los
 * negativos): es el criterio que usa la practica contable local y el que un
 * propietario espera ver si rehace la cuenta con una calculadora.
 */
export function percentOf(cents: Cents, rate: number): Cents {
  return roundCents(cents * rate);
}

/** Redondea al centavo entero, half-away-from-zero. */
export function roundCents(value: number): Cents {
  return value < 0 ? -Math.round(-value) : Math.round(value);
}

/** Suma una lista de importes. */
export function sum(amounts: readonly Cents[]): Cents {
  let total = 0;
  for (const a of amounts) total += a;
  return total;
}

/** Suma una propiedad monetaria de una lista de objetos. */
export function sumBy<T>(items: readonly T[], pick: (item: T) => Cents): Cents {
  let total = 0;
  for (const item of items) total += pick(item);
  return total;
}

/** Limita un importe a un minimo de cero. */
export function atLeastZero(cents: Cents): Cents {
  return cents < 0 ? 0 : cents;
}

/**
 * Reparte un importe entre varias partes segun sus fracciones, garantizando
 * que la suma de las partes sea EXACTAMENTE el importe original.
 *
 * Usa el metodo del resto mayor (largest remainder): reparte la parte entera y
 * despues asigna los centavos sobrantes, de a uno, a quienes tengan el resto
 * decimal mas alto. Sin esto, un alquiler de $100.000 entre tres condominos al
 * 33,33% deja un centavo huerfano que descuadra la liquidacion.
 *
 * @param total  importe a repartir, en centavos
 * @param shares fracciones por parte (no hace falta que sumen 1: se normalizan)
 * @returns un array de centavos de la misma longitud que `shares`
 */
export function distribute(
  total: Cents,
  shares: readonly number[],
): Cents[] {
  if (shares.length === 0) return [];

  const totalShare = shares.reduce((acc, s) => acc + s, 0);
  if (totalShare <= 0) {
    // Sin fracciones validas: se reparte en partes iguales.
    return distribute(total, shares.map(() => 1));
  }

  const exact = shares.map((s) => (total * s) / totalShare);
  const floored = exact.map((v) => (v < 0 ? Math.ceil(v) : Math.floor(v)));

  let remainder = total - floored.reduce((acc, v) => acc + v, 0);

  // Se ordenan los indices por resto decimal descendente.
  const order = exact
    .map((v, i) => ({ i, frac: Math.abs(v - floored[i]!) }))
    .sort((a, b) => b.frac - a.frac);

  const step = remainder < 0 ? -1 : 1;
  let k = 0;
  while (remainder !== 0 && order.length > 0) {
    const target = order[k % order.length]!.i;
    floored[target] = floored[target]! + step;
    remainder -= step;
    k++;
  }

  return floored;
}

/**
 * Imputa un importe cobrado contra una lista de deudas ordenadas por prioridad.
 * Devuelve cuanto se aplica a cada deuda y cuanto queda sin imputar (a cuenta).
 *
 * Es el corazon de la cobranza parcial: si el inquilino paga $80.000 de una
 * cuota de $100.000, esta funcion decide que conceptos quedan cancelados.
 */
export function allocate(
  available: Cents,
  debts: readonly { id: string; amount: Cents; priority: number }[],
): { allocations: { id: string; amount: Cents }[]; leftover: Cents } {
  let remaining = atLeastZero(available);
  const allocations: { id: string; amount: Cents }[] = [];

  const ordered = [...debts]
    .filter((d) => d.amount > 0)
    .sort((a, b) => a.priority - b.priority);

  for (const debt of ordered) {
    if (remaining <= 0) break;
    const applied = Math.min(remaining, debt.amount);
    allocations.push({ id: debt.id, amount: applied });
    remaining -= applied;
  }

  return { allocations, leftover: remaining };
}
