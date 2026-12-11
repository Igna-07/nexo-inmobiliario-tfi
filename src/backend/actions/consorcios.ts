"use server";

import { appUrl } from "@/backend/utils/app-url";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireRole } from "@/backend/auth/auth";
import { FINANCE_ROLES } from "@/shared/domain/enums";
import { db } from "@/backend/database/db";
import { formatMoney, parseAmount, toBigInt } from "@/shared/utils/money";
import { fromDateInput } from "@/shared/utils/dates";
import { formatCuit, isValidCuit } from "@/shared/validation/contact";
import { emailEnabled } from "@/backend/integrations/email";
import { dispatchPending } from "@/backend/services/messaging/dispatcher";
import {
  CONSORTIUM_EXPENSE_CATEGORIES,
  CONSORTIUM_EXPENSE_KINDS,
  CONSORTIUM_PAYMENT_METHODS,
} from "@/shared/domain/enums";
import {
  ConsortiumError,
  issueLiquidation,
  queueLiquidationEmails,
  registerPayment,
  voidLiquidation,
  voidPayment,
} from "@/backend/services/consortium/consortium";
import { issuePayslip, voidPayslip } from "@/backend/services/consortium/payroll";

/**
 * Server Actions de Consorcios.
 *
 * Un solo `ActionState` para todos los formularios de la seccion: la mayoria
 * son formularios chicos (un consorcio, una unidad, un gasto, un cobro) y
 * separar un tipo por accion no agrega nada, solo repite los mismos cuatro
 * campos opcionales una decena de veces.
 */
export interface ActionState {
  ok?: boolean;
  error?: string;
  message?: string;
  fieldErrors?: Record<string, string>;
  values?: Record<string, string>;
}

function keptValues(formData: FormData): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of formData.entries()) if (typeof v === "string") out[k] = v;
  return out;
}

/** Cliente Prisma o el handle de una transaccion en curso (ver numbering.ts). */
type Executor = typeof db | Parameters<Parameters<typeof db.$transaction>[0]>[0];

// --- Consorcio ---------------------------------------------------------------

const consortiumSchema = z.object({
  name: z.string().trim().min(2, "Cargá el nombre."),
  cuit: z.string().optional(),
  addressLine: z.string().trim().min(3, "Cargá la direccion."),
  city: z.string().optional(),
  reservePct: z.string().optional(),
  lateInterestPct: z.string().optional(),
  dueDay: z.string().optional(),
  bankCbu: z.string().optional(),
  bankAlias: z.string().optional(),
  openingCash: z.string().optional(),
  openingReserve: z.string().optional(),
  notes: z.string().optional(),
});

/** Valida y normaliza los campos del consorcio. Los porcentajes llegan en puntos (5 = 5%). */
function parseConsortiumFields(formData: FormData) {
  const raw: Record<string, unknown> = {};
  for (const [k, v] of formData.entries()) if (typeof v === "string") raw[k] = v;

  const parsed = consortiumSchema.safeParse(raw);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0] ?? "_");
      if (!fieldErrors[key]) fieldErrors[key] = issue.message;
    }
    return { ok: false as const, error: "Revisa los campos marcados.", fieldErrors };
  }
  const data = parsed.data;

  let cuit: string | null = null;
  if (data.cuit?.trim()) {
    if (!isValidCuit(data.cuit)) {
      return {
        ok: false as const,
        error: "El CUIT no es valido.",
        fieldErrors: { cuit: "Digito verificador incorrecto." },
      };
    }
    cuit = formatCuit(data.cuit);
  }

  const percent = (raw: string | undefined, fallback: number, field: string) => {
    if (!raw?.trim()) return { ok: true as const, value: fallback };
    const n = Number(raw.replace(",", "."));
    if (!Number.isFinite(n) || n < 0 || n > 100) {
      return { ok: false as const, field, message: "Tiene que ser un porcentaje entre 0 y 100." };
    }
    return { ok: true as const, value: n };
  };

  const reserve = percent(data.reservePct, 5, "reservePct");
  if (!reserve.ok) {
    return { ok: false as const, error: reserve.message, fieldErrors: { [reserve.field]: reserve.message } };
  }
  const lateInterest = percent(data.lateInterestPct, 3, "lateInterestPct");
  if (!lateInterest.ok) {
    return {
      ok: false as const,
      error: lateInterest.message,
      fieldErrors: { [lateInterest.field]: lateInterest.message },
    };
  }

  let dueDay = 10;
  if (data.dueDay?.trim()) {
    const n = Number(data.dueDay);
    if (!Number.isInteger(n) || n < 1 || n > 28) {
      return {
        ok: false as const,
        error: "El dia de vencimiento tiene que ser entre 1 y 28.",
        fieldErrors: { dueDay: "Entre 1 y 28." },
      };
    }
    dueDay = n;
  }

  const amount = (raw: string | undefined, field: string) => {
    if (!raw?.trim()) return { ok: true as const, cents: 0 };
    const cents = parseAmount(raw);
    if (cents === null || cents < 0) {
      return { ok: false as const, field, message: "Importe invalido." };
    }
    return { ok: true as const, cents };
  };

  const openingCash = amount(data.openingCash, "openingCash");
  if (!openingCash.ok) {
    return { ok: false as const, error: openingCash.message, fieldErrors: { [openingCash.field]: openingCash.message } };
  }
  const openingReserve = amount(data.openingReserve, "openingReserve");
  if (!openingReserve.ok) {
    return {
      ok: false as const,
      error: openingReserve.message,
      fieldErrors: { [openingReserve.field]: openingReserve.message },
    };
  }

  return {
    ok: true as const,
    data: {
      name: data.name,
      cuit,
      addressLine: data.addressLine,
      city: data.city?.trim() || "Ciudad Autonoma de Buenos Aires",
      reserveRate: reserve.value / 100,
      lateInterestRate: lateInterest.value / 100,
      dueDay,
      bankCbu: data.bankCbu?.trim() || null,
      bankAlias: data.bankAlias?.trim() || null,
      openingCashCents: toBigInt(openingCash.cents),
      openingReserveCents: toBigInt(openingReserve.cents),
      notes: data.notes?.trim() || null,
    },
  };
}

export async function createConsortiumAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const session = await requireRole(...FINANCE_ROLES);

  const result = parseConsortiumFields(formData);
  if (!result.ok) return { ...result, values: keptValues(formData) };

  const consortium = await db.consortium.create({
    data: { orgId: session.orgId, ...result.data },
    select: { id: true },
  });

  revalidatePath("/consorcios");
  redirect(`/consorcios/${consortium.id}`);
}

export async function updateConsortiumAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const session = await requireRole(...FINANCE_ROLES);

  const consortiumId = String(formData.get("consortiumId") ?? "");
  if (!consortiumId) return { error: "Falta el consorcio." };

  const existing = await db.consortium.findFirst({
    where: { id: consortiumId, orgId: session.orgId },
    select: { openingCashCents: true, openingReserveCents: true },
  });
  if (!existing) return { error: "No existe el consorcio." };

  const result = parseConsortiumFields(formData);
  if (!result.ok) return { ...result, values: keptValues(formData) };

  const hasIssued =
    (await db.consortiumLiquidation.count({
      where: { consortiumId, status: "ISSUED" },
    })) > 0;

  // Los saldos iniciales solo definen el arranque: una vez que la primera
  // liquidacion los tomo como saldo anterior, cambiarlos desde aca dejaria la
  // caja y el fondo de reserva ya emitidos sin relacion con el origen.
  const data = { ...result.data };
  if (hasIssued) {
    data.openingCashCents = existing.openingCashCents;
    data.openingReserveCents = existing.openingReserveCents;
  }

  await db.consortium.update({ where: { id: consortiumId }, data });

  revalidatePath("/consorcios");
  revalidatePath(`/consorcios/${consortiumId}`);
  redirect(`/consorcios/${consortiumId}`);
}

// --- Unidades funcionales ------------------------------------------------------

interface ParsedUnitLine {
  line: number;
  label: string;
  coefficientPct: number;
  ownerName: string | null;
  email: string | null;
}

/** Une el alta de unidades por texto: una linea "etiqueta; coeficiente; propietario; email". */
export async function addUnitsAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const session = await requireRole(...FINANCE_ROLES);

  const consortiumId = String(formData.get("consortiumId") ?? "");
  const consortium = await db.consortium.findFirst({
    where: { id: consortiumId, orgId: session.orgId },
    select: { id: true },
  });
  if (!consortium) return { error: "No existe el consorcio." };

  const raw = String(formData.get("lines") ?? "");
  const lines = raw
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length === 0) {
    return { error: "Pegá al menos una unidad.", values: keptValues(formData) };
  }

  const existingLabels = new Set(
    (
      await db.consortiumUnit.findMany({
        where: { consortiumId },
        select: { label: true },
      })
    ).map((u) => u.label),
  );

  const parsed: ParsedUnitLine[] = [];
  const seenLabels = new Set<string>();

  for (let i = 0; i < lines.length; i++) {
    const lineNumber = i + 1;
    const parts = lines[i]!.split(";").map((p) => p.trim());
    const [label, coefficientRaw, ownerName, email] = parts;

    if (!label) {
      return {
        error: `Linea ${lineNumber}: falta la etiqueta de la unidad.`,
        values: keptValues(formData),
      };
    }
    if (existingLabels.has(label) || seenLabels.has(label)) {
      return {
        error: `Linea ${lineNumber}: ya existe una unidad "${label}" en este consorcio.`,
        values: keptValues(formData),
      };
    }
    seenLabels.add(label);

    const coefficientPct = Number((coefficientRaw ?? "").replace(",", "."));
    if (!Number.isFinite(coefficientPct) || coefficientPct <= 0 || coefficientPct > 100) {
      return {
        error: `Linea ${lineNumber}: el coeficiente tiene que ser mayor a 0 y hasta 100.`,
        values: keptValues(formData),
      };
    }

    parsed.push({
      line: lineNumber,
      label,
      coefficientPct,
      ownerName: ownerName?.trim() || null,
      email: email?.trim() || null,
    });
  }

  try {
    const created = await db.$transaction(async (tx) => {
      let count = 0;
      for (const unit of parsed) {
        const ownerId = await resolveOwnerId(tx, session.orgId, unit.ownerName, unit.email);
        await tx.consortiumUnit.create({
          data: {
            orgId: session.orgId,
            consortiumId,
            label: unit.label,
            coefficientPct: unit.coefficientPct,
            ownerId,
          },
        });
        count++;
      }
      return count;
    });

    revalidatePath(`/consorcios/${consortiumId}`);
    revalidatePath("/consorcios");
    return { ok: true, message: `${created} unidad(es) cargada(s).` };
  } catch {
    return {
      error: "No se pudieron cargar las unidades. Revisa que las etiquetas no se repitan.",
      values: keptValues(formData),
    };
  }
}

/**
 * Encuentra al propietario por email (sin importar mayusculas) o por nombre
 * exacto; si no existe y se dio un nombre, lo da de alta.
 */
async function resolveOwnerId(
  tx: Executor,
  orgId: string,
  ownerName: string | null,
  email: string | null,
): Promise<string | null> {
  if (email) {
    const byEmail = await tx.contact.findFirst({
      where: { orgId, email: { equals: email, mode: "insensitive" } },
      select: { id: true },
    });
    if (byEmail) return byEmail.id;
  }
  if (ownerName) {
    const byName = await tx.contact.findFirst({
      where: { orgId, displayName: ownerName },
      select: { id: true },
    });
    if (byName) return byName.id;

    const created = await tx.contact.create({
      data: {
        orgId,
        kind: "PERSON",
        displayName: ownerName,
        lastName: ownerName,
        email,
        isOwner: true,
      },
      select: { id: true },
    });
    return created.id;
  }
  return null;
}

/** Quita una unidad sin movimientos: con cargos o cobros, se corrige anulando la liquidacion en vez de borrar. */
export async function removeUnitAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const session = await requireRole(...FINANCE_ROLES);

  const unitId = String(formData.get("unitId") ?? "");
  const unit = await db.consortiumUnit.findFirst({
    where: { id: unitId, orgId: session.orgId },
    select: {
      id: true,
      consortiumId: true,
      _count: { select: { charges: true, payments: true } },
    },
  });
  if (!unit) return { error: "No existe la unidad." };
  if (unit._count.charges > 0 || unit._count.payments > 0) {
    return { error: "No se puede quitar: la unidad ya tiene cargos o cobros." };
  }

  await db.consortiumUnit.delete({ where: { id: unitId } });
  revalidatePath(`/consorcios/${unit.consortiumId}`);
  revalidatePath("/consorcios");
  return { ok: true, message: "Unidad quitada." };
}

// --- Gastos --------------------------------------------------------------------

const expenseSchema = z.object({
  consortiumId: z.string().min(1),
  category: z.enum(CONSORTIUM_EXPENSE_CATEGORIES),
  kind: z.enum(CONSORTIUM_EXPENSE_KINDS),
  description: z.string().trim().min(2, "Describí el gasto."),
  vendorName: z.string().optional(),
  vendorCuit: z.string().optional(),
  invoiceNumber: z.string().optional(),
  date: z.string().min(1, "Cargá la fecha."),
  amount: z.string().min(1, "Cargá el importe."),
});

export async function addExpenseAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const session = await requireRole(...FINANCE_ROLES);

  const raw: Record<string, unknown> = {};
  for (const [k, v] of formData.entries()) if (typeof v === "string") raw[k] = v;

  const parsed = expenseSchema.safeParse(raw);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0] ?? "_");
      if (!fieldErrors[key]) fieldErrors[key] = issue.message;
    }
    return { error: "Revisa los campos marcados.", fieldErrors, values: keptValues(formData) };
  }
  const data = parsed.data;

  const consortium = await db.consortium.findFirst({
    where: { id: data.consortiumId, orgId: session.orgId },
    select: { id: true },
  });
  if (!consortium) return { error: "No existe el consorcio." };

  const date = fromDateInput(data.date);
  if (!date) return { error: "Fecha invalida.", fieldErrors: { date: "Fecha invalida." } };

  const amountCents = parseAmount(data.amount);
  if (amountCents === null || amountCents <= 0) {
    return { error: "El importe no es valido.", fieldErrors: { amount: "Importe invalido." } };
  }

  await db.consortiumExpense.create({
    data: {
      orgId: session.orgId,
      consortiumId: data.consortiumId,
      category: data.category,
      kind: data.kind,
      description: data.description,
      vendorName: data.vendorName?.trim() || null,
      vendorCuit: data.vendorCuit?.trim() || null,
      invoiceNumber: data.invoiceNumber?.trim() || null,
      date,
      amountCents: toBigInt(amountCents),
      paidFromReserve: formData.get("paidFromReserve") === "on",
    },
  });

  revalidatePath(`/consorcios/${data.consortiumId}`);
  return { ok: true, message: "Gasto cargado." };
}

/** Borra un gasto todavia sin liquidar. Uno ya liquidado se corrige anulando esa liquidacion. */
export async function deleteExpenseAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const session = await requireRole(...FINANCE_ROLES);

  const expenseId = String(formData.get("expenseId") ?? "");
  const deleted = await db.consortiumExpense.deleteMany({
    where: { id: expenseId, orgId: session.orgId, liquidationId: null },
  });
  if (deleted.count === 0) {
    return { error: "No se puede borrar: el gasto ya esta liquidado (o no existe)." };
  }

  revalidatePath("/consorcios", "layout");
  return { ok: true, message: "Gasto borrado." };
}

// --- Cobros ----------------------------------------------------------------

export async function registerPaymentAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const session = await requireRole(...FINANCE_ROLES);

  const unitId = String(formData.get("unitId") ?? "");
  const dateRaw = String(formData.get("date") ?? "");
  const amountRaw = String(formData.get("amount") ?? "");
  const method = String(formData.get("method") ?? "TRANSFER");
  const reference = String(formData.get("reference") ?? "").trim();

  if (!unitId) return { error: "Elegi una unidad." };
  const date = fromDateInput(dateRaw);
  if (!date) return { error: "Fecha invalida." };
  const amountCents = parseAmount(amountRaw);
  if (amountCents === null || amountCents <= 0) {
    return { error: "El importe no es valido." };
  }
  if (!(CONSORTIUM_PAYMENT_METHODS as readonly string[]).includes(method)) {
    return { error: "Medio de pago invalido." };
  }

  try {
    const payment = await registerPayment(session.orgId, {
      unitId,
      date,
      amountCents,
      method,
      reference: reference || null,
    });
    revalidatePath("/consorcios", "layout");
    return { ok: true, message: `Cobro ${payment.number} registrado por ${formatMoney(amountCents)}.` };
  } catch (error) {
    return { error: error instanceof ConsortiumError ? error.message : "No se pudo registrar el cobro." };
  }
}

export async function voidPaymentAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const session = await requireRole(...FINANCE_ROLES);
  const paymentId = String(formData.get("paymentId") ?? "");

  try {
    await voidPayment(session.orgId, paymentId);
    revalidatePath("/consorcios", "layout");
    return { ok: true, message: "Cobro anulado." };
  } catch (error) {
    return { error: error instanceof ConsortiumError ? error.message : "No se pudo anular." };
  }
}

// --- Liquidaciones -----------------------------------------------------------

export async function issueLiquidationAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const session = await requireRole(...FINANCE_ROLES);

  const consortiumId = String(formData.get("consortiumId") ?? "");
  const year = Number(formData.get("year"));
  const month = Number(formData.get("month"));
  if (!consortiumId || !Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
    return { error: "Periodo invalido." };
  }

  try {
    await issueLiquidation(session.orgId, consortiumId, { year, month });
  } catch (error) {
    return { error: error instanceof ConsortiumError ? error.message : "No se pudo emitir." };
  }

  revalidatePath("/consorcios");
  revalidatePath(`/consorcios/${consortiumId}`);
  redirect(`/consorcios/${consortiumId}`);
}

/** Anular una liquidacion mueve fondos de terceros ya entregados: reservado a roles de conduccion. */
export async function voidLiquidationAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const session = await requireRole("ADMIN", "MANAGER", "ACCOUNTANT");
  const liquidationId = String(formData.get("liquidationId") ?? "");
  const consortiumId = String(formData.get("consortiumId") ?? "");

  try {
    await voidLiquidation(session.orgId, liquidationId);
    revalidatePath("/consorcios");
    if (consortiumId) revalidatePath(`/consorcios/${consortiumId}`);
    return { ok: true, message: "Liquidacion anulada." };
  } catch (error) {
    return { error: error instanceof ConsortiumError ? error.message : "No se pudo anular." };
  }
}

/**
 * Manda por email a cada propietario lo que le toca pagar. Encola y despacha
 * en el momento: el operador lo aprieta a proposito, no hay franja horaria que
 * respetar. Repetirlo no duplica: la cola deduplica por liquidacion y unidad.
 */
export async function sendLiquidationEmailsAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const session = await requireRole(...FINANCE_ROLES);
  const liquidationId = String(formData.get("liquidationId") ?? "");

  if (!(await emailEnabled(session.orgId))) {
    return { error: "El email no esta configurado. Cargalo en Configuracion > Integraciones." };
  }

  const portalUrl = `${await appUrl()}/portal/propietario`;

  try {
    const r = await queueLiquidationEmails(session.orgId, liquidationId, portalUrl);
    // Se despacha siempre, aunque no haya nada nuevo: si un envio anterior fallo
    // (por ejemplo, con la clave mal cargada), apretar de nuevo lo reintenta.
    const sent = await dispatchPending({ orgId: session.orgId, limit: 200 });
    const parts = [
      sent.sent > 0 ? `${sent.sent} enviados` : null,
      sent.failed + sent.retrying > 0 ? `${sent.failed + sent.retrying} con error (ver Automatizaciones)` : null,
      r.alreadySent > 0 && sent.processed === 0 ? `${r.alreadySent} ya se habian enviado` : null,
      r.withoutEmail > 0 ? `${r.withoutEmail} unidades sin email del propietario` : null,
    ].filter(Boolean);
    return { ok: true, message: parts.join(" · ") || "No hay nada para enviar." };
  } catch (error) {
    return { error: error instanceof ConsortiumError ? error.message : "No se pudo enviar." };
  }
}

// --- Personal (sueldos, CCT 589/10) ------------------------------------------

const employeeSchema = z.object({
  consortiumId: z.string().min(1),
  fullName: z.string().trim().min(2, "Falta el nombre."),
  cuil: z.string().min(1, "Falta el CUIL."),
  category: z.string().trim().min(2, "Falta la categoria."),
  startDate: z.string().min(1, "Falta la fecha de ingreso."),
  basic: z.string().min(1, "Falta el basico."),
  seniorityPerYear: z.string().optional(),
  extras: z.string().optional(),
  pensionPct: z.string().optional(),
  pamiPct: z.string().optional(),
  healthPct: z.string().optional(),
  unionPct: z.string().optional(),
});

/** Valida el alta/edicion de un empleado. Los importes llegan como texto local y las tasas en puntos. */
function parseEmployeeFields(formData: FormData) {
  const raw: Record<string, unknown> = {};
  for (const [k, v] of formData.entries()) if (typeof v === "string") raw[k] = v;

  const parsed = employeeSchema.safeParse(raw);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0] ?? "_");
      if (!fieldErrors[key]) fieldErrors[key] = issue.message;
    }
    return { ok: false as const, error: "Revisa los campos marcados.", fieldErrors };
  }
  const data = parsed.data;

  if (!isValidCuit(data.cuil)) {
    return {
      ok: false as const,
      error: "El CUIL no es valido.",
      fieldErrors: { cuil: "Digito verificador incorrecto." },
    };
  }
  const cuil = formatCuit(data.cuil);

  const startDate = fromDateInput(data.startDate);
  if (!startDate) {
    return {
      ok: false as const,
      error: "Fecha de ingreso invalida.",
      fieldErrors: { startDate: "Fecha invalida." },
    };
  }

  const basicCents = parseAmount(data.basic);
  if (basicCents === null || basicCents <= 0) {
    return { ok: false as const, error: "El basico no es valido.", fieldErrors: { basic: "Importe invalido." } };
  }

  let seniorityPerYearCents = 0;
  if (data.seniorityPerYear?.trim()) {
    const n = parseAmount(data.seniorityPerYear);
    if (n === null || n < 0) {
      return {
        ok: false as const,
        error: "El adicional por antiguedad no es valido.",
        fieldErrors: { seniorityPerYear: "Importe invalido." },
      };
    }
    seniorityPerYearCents = n;
  }

  const extrasLines = (data.extras ?? "")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  const extras: { label: string; cents: number }[] = [];
  for (let i = 0; i < extrasLines.length; i++) {
    const [label, amountRaw] = extrasLines[i]!.split(";").map((p) => p.trim());
    if (!label || !amountRaw) {
      return {
        ok: false as const,
        error: `Adicionales fijos, linea ${i + 1}: usa el formato "concepto; importe".`,
        fieldErrors: { extras: "Revisa el formato de cada linea." },
      };
    }
    const cents = parseAmount(amountRaw);
    if (cents === null || cents < 0) {
      return {
        ok: false as const,
        error: `Adicionales fijos, linea ${i + 1}: importe invalido.`,
        fieldErrors: { extras: "Revisa los importes." },
      };
    }
    extras.push({ label, cents });
  }

  const percent = (rawPct: string | undefined, fallback: number, field: string) => {
    if (!rawPct?.trim()) return { ok: true as const, value: fallback };
    const n = Number(rawPct.replace(",", "."));
    if (!Number.isFinite(n) || n < 0 || n > 100) {
      return { ok: false as const, field, message: "Tiene que ser un porcentaje entre 0 y 100." };
    }
    return { ok: true as const, value: n };
  };

  const pension = percent(data.pensionPct, 11, "pensionPct");
  if (!pension.ok) return { ok: false as const, error: pension.message, fieldErrors: { [pension.field]: pension.message } };
  const pami = percent(data.pamiPct, 3, "pamiPct");
  if (!pami.ok) return { ok: false as const, error: pami.message, fieldErrors: { [pami.field]: pami.message } };
  const health = percent(data.healthPct, 3, "healthPct");
  if (!health.ok) return { ok: false as const, error: health.message, fieldErrors: { [health.field]: health.message } };
  const union = percent(data.unionPct, 2, "unionPct");
  if (!union.ok) return { ok: false as const, error: union.message, fieldErrors: { [union.field]: union.message } };

  return {
    ok: true as const,
    consortiumId: data.consortiumId,
    data: {
      fullName: data.fullName,
      cuil,
      category: data.category,
      startDate,
      basicCents: toBigInt(basicCents),
      seniorityPerYearCents: toBigInt(seniorityPerYearCents),
      extras: extras.length > 0 ? JSON.stringify(extras) : null,
      pensionRate: pension.value / 100,
      pamiRate: pami.value / 100,
      healthRate: health.value / 100,
      unionRate: union.value / 100,
    },
  };
}

export async function createEmployeeAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const session = await requireRole(...FINANCE_ROLES);

  const result = parseEmployeeFields(formData);
  if (!result.ok) return { ...result, values: keptValues(formData) };

  const consortium = await db.consortium.findFirst({
    where: { id: result.consortiumId, orgId: session.orgId },
    select: { id: true },
  });
  if (!consortium) return { error: "No existe el consorcio." };

  await db.consortiumEmployee.create({
    data: { orgId: session.orgId, consortiumId: consortium.id, ...result.data },
    select: { id: true },
  });

  revalidatePath(`/consorcios/${consortium.id}`);
  redirect(`/consorcios/${consortium.id}`);
}

/** Actualiza los datos del empleado. No toca los recibos ya emitidos: quedan congelados como se emitieron. */
export async function updateEmployeeAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const session = await requireRole(...FINANCE_ROLES);

  const employeeId = String(formData.get("employeeId") ?? "");
  const existing = await db.consortiumEmployee.findFirst({
    where: { id: employeeId, orgId: session.orgId },
    select: { id: true, consortiumId: true },
  });
  if (!existing) return { error: "No existe el empleado." };

  const result = parseEmployeeFields(formData);
  if (!result.ok) return { ...result, values: keptValues(formData) };

  await db.consortiumEmployee.update({ where: { id: existing.id }, data: result.data });

  revalidatePath(`/consorcios/${existing.consortiumId}`);
  redirect(`/consorcios/${existing.consortiumId}`);
}

export async function voidPayslipAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const session = await requireRole(...FINANCE_ROLES);
  const payslipId = String(formData.get("payslipId") ?? "");

  try {
    await voidPayslip(session.orgId, payslipId);
    revalidatePath("/consorcios", "layout");
    return { ok: true, message: "Recibo anulado." };
  } catch (error) {
    return { error: error instanceof ConsortiumError ? error.message : "No se pudo anular." };
  }
}

export async function issuePayslipAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const session = await requireRole(...FINANCE_ROLES);

  const employeeId = String(formData.get("employeeId") ?? "");
  const consortiumId = String(formData.get("consortiumId") ?? "");
  const year = Number(formData.get("year"));
  const month = Number(formData.get("month"));
  if (!employeeId || !Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
    return { error: "Periodo invalido." };
  }

  const chargesRaw = String(formData.get("employerCharges") ?? "").trim();
  let employerChargesCents = 0;
  if (chargesRaw) {
    const parsedCharges = parseAmount(chargesRaw);
    if (parsedCharges === null || parsedCharges < 0) {
      return { error: "Las contribuciones no son validas.", values: keptValues(formData) };
    }
    employerChargesCents = parsedCharges;
  }

  try {
    await issuePayslip(session.orgId, { employeeId, period: { year, month }, employerChargesCents });
  } catch (error) {
    return {
      error: error instanceof ConsortiumError ? error.message : "No se pudo emitir el recibo.",
      values: keptValues(formData),
    };
  }

  revalidatePath("/consorcios", "layout");
  redirect(`/consorcios/${consortiumId}`);
}
