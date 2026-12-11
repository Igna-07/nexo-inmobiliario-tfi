"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/backend/auth/auth";
import { db } from "@/backend/database/db";
import { FINANCE_ROLES } from "@/shared/domain/enums";
import {
  countAdjustmentsUsingValue,
  deleteIndexValue,
  findIndexValue,
  importBcraSeries,
  upsertIndexValue,
} from "@/backend/services/rentals/index-import";
import { computeAdjustment } from "@/backend/services/rentals/index-engine";
import { formatMoney, parseAmount } from "@/shared/utils/money";
import { formatDate, fromDateInput, today } from "@/shared/utils/dates";
import { INDEX_KINDS, type IndexKind } from "@/shared/domain/enums";
import {
  duplicateMessage,
  formatIndexValue,
  parseIndexValueDraft,
} from "@/shared/validation/index-value";

export interface ActionState {
  ok?: boolean;
  error?: string;
  message?: string;
}

/** Actualiza las series del BCRA desde la interfaz. */
export async function importSeriesAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  await requireRole(...FINANCE_ROLES);

  const scope = String(formData.get("scope") ?? "recent");
  // "recent" trae los ultimos dos meses, que es el uso diario. "full" rehace la
  // serie completa desde 2020; se usa solo al montar el sistema o si se
  // sospecha que faltan valores viejos.
  const from =
    scope === "full"
      ? undefined
      : new Date(Date.now() - 60 * 86_400_000);

  const results: string[] = [];
  const failures: string[] = [];

  for (const kind of ["ICL", "UVA"] as const) {
    try {
      const r = await importBcraSeries({ kind, from });
      results.push(`${kind}: ${r.inserted} nuevos (hasta ${r.to ?? "—"})`);
    } catch (error) {
      failures.push(
        `${kind}: ${error instanceof Error ? error.message : "error"}`,
      );
    }
  }

  revalidatePath("/indices");
  revalidatePath("/tablero");

  if (failures.length > 0 && results.length === 0) {
    return { error: `No se pudo actualizar. ${failures.join(" · ")}` };
  }

  return {
    ok: true,
    message:
      results.join(" · ") +
      (failures.length > 0 ? ` · Con errores: ${failures.join(" · ")}` : ""),
  };
}

export interface CalcState extends ActionState {
  result?: {
    indexKind: string;
    fromDate: string;
    toDate: string;
    indexFrom: number | null;
    indexTo: number | null;
    coefficient: number;
    previous: string;
    next: string;
    delta: string;
    variationPct: string;
  };
}

/**
 * Calculadora de ajuste.
 *
 * Usa exactamente la misma funcion que aplica el ajuste a un contrato real
 * (`computeAdjustment`). Es deliberado: si la calculadora y el motor se
 * separaran, un operador podria prometerle un numero al inquilino y que el
 * sistema despues facture otro.
 */
export async function calculateAdjustmentAction(
  _prev: CalcState,
  formData: FormData,
): Promise<CalcState> {
  await requireRole(...FINANCE_ROLES);

  const kindRaw = String(formData.get("indexKind") ?? "ICL");
  if (!(INDEX_KINDS as readonly string[]).includes(kindRaw)) {
    return { error: "Indice invalido." };
  }
  const indexKind = kindRaw as IndexKind;

  const amountCents = parseAmount(String(formData.get("amount") ?? ""));
  if (amountCents === null || amountCents <= 0) {
    return { error: "Ingresa un alquiler valido." };
  }

  const anchorDate = fromDateInput(String(formData.get("fromDate") ?? ""));
  const effectiveDate = fromDateInput(String(formData.get("toDate") ?? ""));

  if (!anchorDate || !effectiveDate) {
    return { error: "Completa las dos fechas." };
  }
  if (effectiveDate <= anchorDate) {
    return { error: "La fecha de ajuste debe ser posterior a la de inicio." };
  }

  const fixedPctRaw = String(formData.get("fixedPct") ?? "").trim();
  const fixedPct =
    indexKind === "FIXED_PCT" && fixedPctRaw
      ? Number(fixedPctRaw.replace(",", ".")) / 100
      : null;

  if (indexKind === "FIXED_PCT" && (fixedPct === null || !Number.isFinite(fixedPct))) {
    return { error: "Ingresa el porcentaje pactado." };
  }

  try {
    const r = await computeAdjustment({
      currentRentCents: amountCents,
      indexKind,
      anchorDate,
      effectiveDate,
      fixedPct,
    });

    const iso = (d: Date) => d.toISOString().slice(0, 10);

    return {
      ok: true,
      result: {
        indexKind: r.indexKind,
        fromDate: iso(r.anchorDate),
        toDate: iso(r.effectiveDate),
        indexFrom: r.indexFrom,
        indexTo: r.indexTo,
        coefficient: r.coefficient,
        previous: formatMoney(r.previousRentCents),
        next: formatMoney(r.newRentCents),
        delta: formatMoney(r.deltaCents),
        variationPct: (r.variation * 100).toFixed(2),
      },
    };
  } catch (error) {
    return {
      error:
        error instanceof Error
          ? error.message
          : "No se pudo calcular el ajuste.",
    };
  }
}

// ---------------------------------------------------------------------------
//  CARGA MANUAL, CORRECCION Y BAJA DE VALORES
// ---------------------------------------------------------------------------

export interface ValueFormState extends ActionState {
  /** Hay un valor para esa fecha: el formulario tiene que ofrecer sobrescribir. */
  needsOverwrite?: boolean;
  /** El valor lo usaron ajustes ya aplicados: pide una segunda confirmacion. */
  needsAck?: boolean;
  /** Fila cuyo borrado quedo pendiente de confirmacion. */
  pendingDeleteId?: string;
}

/** El pais de la organizacion: la serie se guarda por pais, no por inmobiliaria. */
async function sessionCountryCode(orgId: string): Promise<string> {
  const org = await db.organization.findUnique({
    where: { id: orgId },
    select: { countryCode: true },
  });
  return org?.countryCode ?? "AR";
}

/**
 * Carga o corrige un valor de indice a mano.
 *
 * Es la unica via para el IPC, el CER y el CVS: el INDEC publica el IPC como un
 * numero en una pagina y no tiene una API como la del BCRA, asi que sin este
 * formulario un contrato pactado en IPC no se podia ajustar nunca.
 *
 * Dos frenos antes de tocar un valor que ya existe:
 *   1. hay que marcar "sobrescribir" (si no, se devuelve el valor actual);
 *   2. si ese valor ya lo usaron ajustes aplicados, hay que confirmar de nuevo.
 * Nada se recalcula solo: los ajustes ya aplicados quedan como estan, y el
 * aviso dice cuantos son para que alguien los revise a mano.
 */
export async function saveIndexValueAction(
  _prev: ValueFormState,
  formData: FormData,
): Promise<ValueFormState> {
  const session = await requireRole(...FINANCE_ROLES);
  const countryCode = await sessionCountryCode(session.orgId);

  const parsed = parseIndexValueDraft(
    {
      kind: String(formData.get("kind") ?? ""),
      date: String(formData.get("date") ?? ""),
      value: String(formData.get("value") ?? ""),
    },
    today(),
  );
  if ("error" in parsed) return { error: parsed.error };

  const { kind, date, value } = parsed.draft;
  const overwrite = formData.get("overwrite") != null;
  const ack = formData.get("ack") != null;
  const sourceRaw = String(formData.get("source") ?? "").trim();

  const existing = await findIndexValue({ kind, date, countryCode });

  if (existing && !overwrite) {
    return {
      error: duplicateMessage(kind, date, existing.value),
      needsOverwrite: true,
    };
  }

  let used = 0;
  if (existing && existing.value !== value) {
    used = await countAdjustmentsUsingValue({ kind, value: existing.value });
    if (used > 0 && !ack) {
      return {
        error: `Cuidado: ${used} ajuste(s) ya aplicados usaron el valor ${formatIndexValue(existing.value)} de ${kind} del ${formatDate(date)}. Cambiarlo no los recalcula ni corrige los alquileres que salieron de ahi. Confirma abajo si igual queres corregir la serie.`,
        needsOverwrite: true,
        needsAck: true,
      };
    }
  }

  const { created } = await upsertIndexValue({
    kind,
    date,
    value,
    countryCode,
    source: sourceRaw || (existing ? "Correccion manual" : "Carga manual"),
  });

  revalidatePath("/indices");
  revalidatePath("/tablero");

  const base = created
    ? `${kind} del ${formatDate(date)}: ${formatIndexValue(value)} cargado.`
    : `${kind} del ${formatDate(date)}: corregido a ${formatIndexValue(value)}.`;

  return {
    ok: true,
    message:
      used > 0
        ? `${base} Quedan ${used} ajuste(s) aplicados con el valor anterior: no se recalculo ninguno, revisalos a mano.`
        : base,
  };
}

/**
 * Borra un valor de la serie. Siempre en dos pasos.
 *
 * El primer toque no borra: devuelve que se va a borrar y cuantos ajustes
 * aplicados usaron ese valor. Un valor de indice es el divisor de un ajuste de
 * alquiler, y borrarlo puede dejar un contrato sin poder ajustarse (el motor
 * cae al valor anterior, o falla si no hay).
 */
export async function deleteIndexValueAction(
  _prev: ValueFormState,
  formData: FormData,
): Promise<ValueFormState> {
  const session = await requireRole(...FINANCE_ROLES);
  const countryCode = await sessionCountryCode(session.orgId);

  const id = String(formData.get("id") ?? "");
  if (!id) return { error: "Falta el valor a borrar." };

  const row = await db.indexValue.findFirst({
    where: { id, countryCode },
    select: { kind: true, date: true, value: true },
  });
  if (!row) return { error: "Ese valor ya no existe." };

  const kind = row.kind as IndexKind;

  if (formData.get("ack") == null) {
    const used = await countAdjustmentsUsingValue({ kind, value: row.value });
    return {
      error:
        `Vas a borrar ${kind} del ${formatDate(row.date)} (${formatIndexValue(row.value)}). ` +
        (used > 0
          ? `OJO: ${used} ajuste(s) ya aplicados usaron este valor y no se van a recalcular. `
          : "Ningun ajuste aplicado lo usa. ") +
        "Toca de nuevo para confirmar.",
      needsAck: true,
      pendingDeleteId: id,
    };
  }

  const deleted = await deleteIndexValue(id, countryCode);
  if (!deleted) return { error: "Ese valor ya no existe." };

  revalidatePath("/indices");
  revalidatePath("/tablero");

  return {
    ok: true,
    message: `${kind} del ${formatDate(row.date)} borrado.`,
  };
}
