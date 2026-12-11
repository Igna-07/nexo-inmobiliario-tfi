"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/backend/auth/auth";
import { FINANCE_ROLES } from "@/shared/domain/enums";
import { db } from "@/backend/database/db";
import {
  findUnreconciledPayments,
  matchStatement,
  parseStatement,
} from "@/backend/services/finance/reconciliation";

const MAX_BYTES = 5 * 1024 * 1024;

export interface ReconRow {
  row: number;
  date: string;
  amountCents: number;
  description: string;
  paymentId?: string;
  receiptNumber?: string | null;
  paymentDate?: string;
}

export interface ReconState {
  error?: string;
  parseErrors?: string[];
  matches?: ReconRow[];
  unmatchedLines?: ReconRow[];
  unmatchedPayments?: { id: string; receiptNumber: string | null; date: string; amountCents: number }[];
  confirmed?: number;
}

/** Lee el extracto y propone el emparejamiento. No escribe nada. */
export async function previewReconciliationAction(
  _prev: ReconState,
  formData: FormData,
): Promise<ReconState> {
  const session = await requireRole(...FINANCE_ROLES);

  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "Elegi el archivo del extracto." };
  if (file.size > MAX_BYTES) return { error: "El archivo pesa mas de 5 MB." };

  const { lines, errors } = parseStatement(await file.text());
  if (lines.length === 0) {
    return {
      error: "No se encontro ninguna acreditacion. Hacen falta columnas de fecha e importe.",
      parseErrors: errors,
    };
  }

  const times = lines.map((l) => l.date.getTime());
  const payments = await findUnreconciledPayments(
    session.orgId,
    new Date(Math.min(...times)),
    new Date(Math.max(...times)),
  );
  const result = matchStatement(lines, payments);
  const iso = (d: Date) => d.toISOString().slice(0, 10);

  return {
    parseErrors: errors,
    matches: result.matches.map((m) => ({
      row: m.line.row,
      date: iso(m.line.date),
      amountCents: m.line.amountCents,
      description: m.line.description,
      paymentId: m.payment.id,
      receiptNumber: m.payment.receiptNumber,
      paymentDate: iso(m.payment.paymentDate),
    })),
    unmatchedLines: result.unmatchedLines.map((l) => ({
      row: l.row,
      date: iso(l.date),
      amountCents: l.amountCents,
      description: l.description,
    })),
    unmatchedPayments: result.unmatchedPayments.map((p) => ({
      id: p.id,
      receiptNumber: p.receiptNumber,
      date: iso(p.paymentDate),
      amountCents: p.amountCents,
    })),
  };
}

/** Marca como conciliados los recibos que el operador confirmo. */
export async function confirmReconciliationAction(
  _prev: ReconState,
  formData: FormData,
): Promise<ReconState> {
  const session = await requireRole(...FINANCE_ROLES);
  const ids = formData.getAll("paymentId").filter((v): v is string => typeof v === "string");
  if (ids.length === 0) return { error: "No elegiste ningun recibo." };

  // Filtra por organizacion y estado: un id ajeno, anulado o ya conciliado no
  // se toca aunque venga en el formulario.
  const result = await db.payment.updateMany({
    where: { id: { in: ids }, orgId: session.orgId, status: { in: ["RECEIVED", "DEPOSITED"] } },
    data: { status: "RECONCILED" },
  });

  revalidatePath("/cobranzas");
  return { confirmed: result.count };
}
