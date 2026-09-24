"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth";
import { FINANCE_ROLES } from "@/lib/domain/enums";
import { importBcraSeries } from "@/lib/services/index-import";
import { computeAdjustment } from "@/lib/services/index-engine";
import { formatMoney, parseAmount } from "@/lib/money";
import { fromDateInput } from "@/lib/dates";
import { INDEX_KINDS, type IndexKind } from "@/lib/domain/enums";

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
