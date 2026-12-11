import { db } from "@/backend/database/db";
import { parseAmount, type Cents } from "@/shared/utils/money";
import { addDays, civilDate, daysBetween, fromDateInput } from "@/shared/utils/dates";
import { parseCsv, pick } from "@/backend/services/system/csv";

/**
 * CONCILIACION BANCARIA (ROADMAP 3.4)
 *
 * El extracto del banco de la cuenta de terceros contra los recibos emitidos.
 * Sin guardar el extracto: se sube, se empareja, se confirma y los recibos
 * emparejados quedan RECONCILED. ponytail: sin historial de extractos; se
 * agrega un modelo si hace falta auditar conciliaciones pasadas linea por linea.
 *
 * Lo valioso es lo que NO empareja:
 *   - una acreditacion sin recibo es plata en el banco que nadie registro;
 *   - un recibo sin acreditacion es plata que se registro y no esta en el banco.
 */

export interface StatementLine {
  row: number;
  date: Date;
  amountCents: Cents;
  description: string;
}

export interface CandidatePayment {
  id: string;
  paymentDate: Date;
  amountCents: Cents;
  reference: string | null;
  receiptNumber: string | null;
}

export interface MatchResult {
  matches: { line: StatementLine; payment: CandidatePayment }[];
  unmatchedLines: StatementLine[];
  unmatchedPayments: CandidatePayment[];
}

/** Tolerancia de fechas: una transferencia se acredita hasta dos dias habiles despues. */
export const DATE_TOLERANCE_DAYS = 5;

/**
 * Empareja lineas con recibos: mismo importe exacto y fecha dentro de la
 * tolerancia. Si hay varios candidatos, gana el que la descripcion del banco
 * nombra (numero de recibo o referencia) y despues el de fecha mas cercana.
 * Cada recibo se usa una sola vez. Pura: la prueba tests/test-reconciliation.ts.
 */
export function matchStatement(
  lines: readonly StatementLine[],
  payments: readonly CandidatePayment[],
): MatchResult {
  const used = new Set<string>();
  const matches: MatchResult["matches"] = [];
  const unmatchedLines: StatementLine[] = [];

  const sorted = [...lines].sort((a, b) => a.date.getTime() - b.date.getTime());
  for (const line of sorted) {
    const text = line.description.toLowerCase();
    const candidates = payments
      .filter(
        (p) =>
          !used.has(p.id) &&
          p.amountCents === line.amountCents &&
          Math.abs(daysBetween(p.paymentDate, line.date)) <= DATE_TOLERANCE_DAYS,
      )
      .map((p) => {
        const named = [p.receiptNumber, p.reference].some(
          (r) => r && text.includes(r.toLowerCase()),
        );
        return { p, named, distance: Math.abs(daysBetween(p.paymentDate, line.date)) };
      })
      .sort((a, b) => Number(b.named) - Number(a.named) || a.distance - b.distance);

    const best = candidates[0];
    if (best) {
      used.add(best.p.id);
      matches.push({ line, payment: best.p });
    } else {
      unmatchedLines.push(line);
    }
  }

  return {
    matches,
    unmatchedLines,
    unmatchedPayments: payments.filter((p) => !used.has(p.id)),
  };
}

/** "31/12/2026", "31-12-2026" o "2026-12-31". */
function parseBankDate(value: string): Date | null {
  const dmy = value.trim().match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dmy) return civilDate(Number(dmy[3]), Number(dmy[2]), Number(dmy[1]));
  return fromDateInput(value.trim());
}

/**
 * Lee el extracto. Acepta los nombres de columna habituales de los bancos
 * argentinos y una columna de importe con signo, o columnas separadas de
 * credito/debito. Solo se devuelven los creditos: lo que entro.
 */
export function parseStatement(text: string): {
  lines: StatementLine[];
  errors: string[];
} {
  const table = parseCsv(text);
  const lines: StatementLine[] = [];
  const errors: string[] = [];

  table.rows.forEach((row, i) => {
    const rowNumber = i + 2; // +1 por el encabezado, +1 porque Excel cuenta desde 1
    const rawDate = pick(row, ["fecha", "fecha_valor", "fecha_movimiento", "date"]);
    const rawAmount = pick(row, ["credito", "creditos", "importe", "monto", "amount"]);
    const description = pick(row, ["descripcion", "concepto", "detalle", "referencia", "description"]);
    if (!rawDate && !rawAmount) return;

    const date = parseBankDate(rawDate);
    const amount = parseAmount(rawAmount.replace(/^\+/, ""));
    if (!date || amount === null) {
      errors.push(`Fila ${rowNumber}: fecha o importe ilegible.`);
      return;
    }
    if (amount <= 0) return; // debitos: no son cobros
    lines.push({ row: rowNumber, date, amountCents: amount, description });
  });

  return { lines, errors };
}

/** Recibos que todavia no se conciliaron, en el rango del extracto (con tolerancia). */
export async function findUnreconciledPayments(
  orgId: string,
  from: Date,
  to: Date,
): Promise<CandidatePayment[]> {
  const rows = await db.payment.findMany({
    where: {
      orgId,
      status: { in: ["RECEIVED", "DEPOSITED"] },
      paymentDate: {
        gte: addDays(from, -DATE_TOLERANCE_DAYS),
        lte: addDays(to, DATE_TOLERANCE_DAYS),
      },
    },
    select: { id: true, paymentDate: true, amountCents: true, reference: true, receiptNumber: true },
    orderBy: { paymentDate: "asc" },
  });
  return rows.map((r) => ({ ...r, amountCents: Number(r.amountCents) }));
}
