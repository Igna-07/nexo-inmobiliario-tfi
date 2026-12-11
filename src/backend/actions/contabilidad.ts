"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/backend/auth/auth";
import { db } from "@/backend/database/db";
import { fromDateInput, today } from "@/shared/utils/dates";
import { parseAmount, type Cents } from "@/shared/utils/money";
import { ACCOUNT_TYPES } from "@/shared/domain/enums";
import { ACCOUNTS, postEntry, reverseEntry } from "@/backend/services/finance/accounting";

/**
 * Acciones del modulo de contabilidad: plan de cuentas y asiento manual.
 *
 * Solo ADMIN y ACCOUNTANT pueden escribir aca (ver ROADMAP 3.2/3.4): son los
 * unicos roles con `requireRole` en el resto del sistema para tocar dinero de
 * estructura (ver decision 45, configuracion). El resto del staff solo puede
 * leer, y eso ya lo cubre `requireStaff` en las paginas.
 */

export interface ActionState {
  ok?: boolean;
  error?: string;
  message?: string;
  fieldErrors?: Record<string, string>;
}

const CODE_RE = /^\d\.\d\.\d{2}$/;

// --- Plan de cuentas ---------------------------------------------------------

const accountSchema = z.object({
  code: z.string().regex(CODE_RE, "Formato invalido. Usa N.N.NN, por ejemplo 5.1.03."),
  name: z.string().trim().min(2, "Falta el nombre.").max(120),
  type: z.enum(ACCOUNT_TYPES),
  isTrust: z.coerce.boolean(),
});

function fieldErrorsOf(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? "_");
    if (!out[key]) out[key] = issue.message;
  }
  return out;
}

export async function createAccountAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const session = await requireRole("ADMIN", "ACCOUNTANT");

  const parsed = accountSchema.safeParse({
    code: String(formData.get("code") ?? "").trim(),
    name: String(formData.get("name") ?? ""),
    type: String(formData.get("type") ?? ""),
    isTrust: formData.get("isTrust") === "on",
  });

  if (!parsed.success) {
    return { error: "Revisa los campos marcados.", fieldErrors: fieldErrorsOf(parsed.error) };
  }

  const existing = await db.account.findFirst({
    where: { orgId: session.orgId, code: parsed.data.code },
    select: { id: true },
  });
  if (existing) {
    return {
      error: "Ya existe una cuenta con ese codigo.",
      fieldErrors: { code: "Codigo ya usado." },
    };
  }

  await db.account.create({
    data: {
      orgId: session.orgId,
      code: parsed.data.code,
      name: parsed.data.name,
      type: parsed.data.type,
      isTrust: parsed.data.isTrust,
    },
  });

  revalidatePath("/contabilidad/cuentas");
  return { ok: true, message: `Cuenta ${parsed.data.code} creada.` };
}

/**
 * Edita una cuenta existente. El codigo y el tipo solo se pueden tocar si la
 * cuenta todavia no tiene movimientos: cambiarlos despues descuadraria el
 * historico (un saldo que empezo como activo y paso a ser pasivo no tiene
 * lectura contable posible).
 */
export async function editAccountAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const session = await requireRole("ADMIN", "ACCOUNTANT");

  const id = String(formData.get("id") ?? "");
  const account = await db.account.findFirst({
    where: { id, orgId: session.orgId },
    select: { id: true, code: true, type: true },
  });
  if (!account) return { error: "No existe la cuenta." };

  const parsed = accountSchema.safeParse({
    code: String(formData.get("code") ?? "").trim(),
    name: String(formData.get("name") ?? ""),
    type: String(formData.get("type") ?? ""),
    isTrust: formData.get("isTrust") === "on",
  });
  if (!parsed.success) {
    return { error: "Revisa los campos marcados.", fieldErrors: fieldErrorsOf(parsed.error) };
  }

  const codeOrTypeChanged =
    parsed.data.code !== account.code || parsed.data.type !== account.type;

  if (codeOrTypeChanged) {
    const movements = await db.journalLine.count({ where: { accountId: account.id } });
    if (movements > 0) {
      return {
        error:
          "Esta cuenta ya tiene movimientos: no se puede cambiar el codigo ni el tipo, solo el nombre.",
      };
    }
    if (parsed.data.code !== account.code) {
      const clash = await db.account.findFirst({
        where: { orgId: session.orgId, code: parsed.data.code, id: { not: account.id } },
        select: { id: true },
      });
      if (clash) {
        return {
          error: "Ya existe otra cuenta con ese codigo.",
          fieldErrors: { code: "Codigo ya usado." },
        };
      }
    }
  }

  await db.account.update({
    where: { id: account.id },
    data: {
      code: parsed.data.code,
      name: parsed.data.name,
      type: parsed.data.type,
      isTrust: parsed.data.isTrust,
    },
  });

  revalidatePath("/contabilidad/cuentas");
  return { ok: true, message: "Cuenta actualizada." };
}

/** Activa o desactiva una cuenta. Las que usa el motor contable no se pueden apagar. */
export async function toggleAccountActiveAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const session = await requireRole("ADMIN", "ACCOUNTANT");

  const id = String(formData.get("id") ?? "");
  const account = await db.account.findFirst({
    where: { id, orgId: session.orgId },
    select: { id: true, code: true, isActive: true },
  });
  if (!account) return { error: "No existe la cuenta." };

  const engineCodes: readonly string[] = Object.values(ACCOUNTS);
  if (account.isActive && engineCodes.includes(account.code)) {
    return {
      error: `La cuenta ${account.code} la usa el motor contable y no se puede desactivar.`,
    };
  }

  await db.account.update({
    where: { id: account.id },
    data: { isActive: !account.isActive },
  });

  revalidatePath("/contabilidad/cuentas");
  return { ok: true, message: account.isActive ? "Cuenta desactivada." : "Cuenta reactivada." };
}

// --- Asiento manual -----------------------------------------------------------

/**
 * Registra un asiento manual.
 *
 * `postEntry` ya rechaza un asiento descuadrado o con cuentas inexistentes,
 * pero NO chequea que la cuenta este activa, que cada renglon tenga debe O
 * haber (no los dos), ni el minimo de dos renglones: esas tres reglas viven
 * aca, en la Server Action, para no tocar el motor (ver instrucciones del
 * modulo: la logica de accounting.ts no se modifica).
 */
export async function createManualEntryAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const session = await requireRole("ADMIN", "ACCOUNTANT");

  const dateRaw = String(formData.get("date") ?? "");
  const description = String(formData.get("description") ?? "").trim();
  const entryDate = fromDateInput(dateRaw) ?? today();

  if (description.length < 3) {
    return { error: "Falta la descripcion del asiento." };
  }

  const codes = formData.getAll("accountCode").map((v) => String(v).trim());
  const debits = formData.getAll("debit").map((v) => String(v).trim());
  const credits = formData.getAll("credit").map((v) => String(v).trim());
  const details = formData.getAll("detail").map((v) => String(v).trim());

  type Row = { accountCode: string; debitCents: Cents; creditCents: Cents; memo: string };
  const rows: Row[] = [];

  for (let i = 0; i < codes.length; i++) {
    const accountCode = codes[i] ?? "";
    const debitCents = debits[i] ? (parseAmount(debits[i]!) ?? 0) : 0;
    const creditCents = credits[i] ? (parseAmount(credits[i]!) ?? 0) : 0;
    // Renglon completamente vacio: el formulario siempre tiene alguna fila de
    // sobra para completar comodo, no cuenta como error.
    if (!accountCode && debitCents === 0 && creditCents === 0) continue;

    if (!accountCode) return { error: `Falta la cuenta en el renglon ${rows.length + 1}.` };
    if (debitCents !== 0 && creditCents !== 0) {
      return { error: `El renglon de ${accountCode} tiene debe y haber a la vez. Va en uno solo.` };
    }
    if (debitCents === 0 && creditCents === 0) {
      return { error: `Falta el importe en el renglon de ${accountCode}.` };
    }
    if (debitCents < 0 || creditCents < 0) {
      return { error: `Importe invalido en el renglon de ${accountCode}.` };
    }

    rows.push({ accountCode, debitCents, creditCents, memo: details[i] || "" });
  }

  if (rows.length < 2) {
    return { error: "El asiento necesita al menos dos renglones." };
  }

  const totalDebit = rows.reduce((acc, r) => acc + r.debitCents, 0);
  const totalCredit = rows.reduce((acc, r) => acc + r.creditCents, 0);
  if (totalDebit !== totalCredit) {
    return {
      error: `El asiento no cuadra: debe ${(totalDebit / 100).toFixed(2)} contra haber ${(totalCredit / 100).toFixed(2)}.`,
    };
  }

  const accounts = await db.account.findMany({
    where: { orgId: session.orgId, code: { in: [...new Set(rows.map((r) => r.accountCode))] } },
    select: { code: true, isActive: true },
  });
  const byCode = new Map(accounts.map((a) => [a.code, a]));

  for (const r of rows) {
    const account = byCode.get(r.accountCode);
    if (!account) return { error: `No existe la cuenta ${r.accountCode}.` };
    if (!account.isActive) return { error: `La cuenta ${r.accountCode} esta inactiva.` };
  }

  try {
    await db.$transaction((tx) =>
      postEntry(tx, {
        orgId: session.orgId,
        entryDate,
        description,
        sourceType: "MANUAL",
        sourceId: null,
        lines: rows.map((r) => ({
          accountCode: r.accountCode,
          debitCents: r.debitCents,
          creditCents: r.creditCents,
          memo: r.memo || undefined,
        })),
      }),
    );
  } catch (error) {
    return { error: error instanceof Error ? error.message : "No se pudo registrar el asiento." };
  }

  revalidatePath("/contabilidad");
  return { ok: true, message: "Asiento registrado." };
}

/** Anula un asiento MANUAL. Los automaticos se anulan anulando el documento que los origino. */
export async function voidManualEntryAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const session = await requireRole("ADMIN", "ACCOUNTANT");

  const entryId = String(formData.get("entryId") ?? "");
  const reason = String(formData.get("reason") ?? "").trim();

  if (reason.length < 3) return { error: "Indica el motivo de la anulacion." };

  const entry = await db.journalEntry.findFirst({
    where: { id: entryId, orgId: session.orgId },
    select: { id: true, sourceType: true, status: true },
  });
  if (!entry) return { error: "No existe el asiento." };
  if (entry.sourceType !== "MANUAL") {
    return { error: "Este asiento es automatico: se anula anulando el documento que lo genero." };
  }
  if (entry.status !== "POSTED") return { error: "El asiento ya estaba anulado." };

  try {
    await db.$transaction((tx) => reverseEntry(tx, session.orgId, entryId, reason));
  } catch (error) {
    return { error: error instanceof Error ? error.message : "No se pudo anular." };
  }

  revalidatePath("/contabilidad");
  return { ok: true, message: "Asiento anulado." };
}
