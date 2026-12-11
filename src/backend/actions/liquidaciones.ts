"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/backend/auth/auth";
import { FINANCE_ROLES } from "@/shared/domain/enums";
import {
  issueSettlement,
  markSettlementPaid,
  voidSettlement,
  findOwnersToSettle,
} from "@/backend/services/finance/settlements";
import { formatMoney, parseAmount } from "@/shared/utils/money";
import { formatPeriod } from "@/shared/utils/dates";

export interface ActionState {
  ok?: boolean;
  error?: string;
  message?: string;
}

function readPeriod(formData: FormData) {
  const year = Number(formData.get("year"));
  const month = Number(formData.get("month"));
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
    return null;
  }
  return { year, month };
}

/** Emite la liquidacion de un propietario. */
export async function issueSettlementAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const session = await requireRole(...FINANCE_ROLES);

  const ownerId = String(formData.get("ownerId") ?? "");
  const period = readPeriod(formData);
  if (!ownerId) return { error: "Elegi un propietario." };
  if (!period) return { error: "Periodo invalido." };

  // Descuentos opcionales cargados a mano (reparaciones, adelantos).
  const deductions: { label: string; amountCents: number }[] = [];
  const label = String(formData.get("deductionLabel") ?? "").trim();
  const amountRaw = String(formData.get("deductionAmount") ?? "").trim();

  if (label && amountRaw) {
    const amountCents = parseAmount(amountRaw);
    if (amountCents === null || amountCents <= 0) {
      return { error: "El importe del descuento no es valido." };
    }
    deductions.push({ label, amountCents });
  } else if (label || amountRaw) {
    return { error: "Para cargar un descuento hace falta el concepto y el importe." };
  }

  try {
    const result = await issueSettlement({
      orgId: session.orgId,
      ownerId,
      period,
      deductions,
    });

    revalidatePath("/liquidaciones");
    revalidatePath("/tablero");

    return {
      ok: true,
      message: `Liquidacion ${result.number} emitida por ${formatMoney(result.netCents)} netos (bruto ${formatMoney(result.grossCents)} menos ${formatMoney(result.commissionCents)} de honorarios).`,
    };
  } catch (error) {
    return {
      error: error instanceof Error ? error.message : "No se pudo emitir.",
    };
  }
}

/** Emite la liquidacion de todos los propietarios con cobranzas del periodo. */
export async function runSettlementsAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const session = await requireRole(...FINANCE_ROLES);

  const period = readPeriod(formData);
  if (!period) return { error: "Periodo invalido." };

  const owners = await findOwnersToSettle({ orgId: session.orgId, period });
  if (owners.length === 0) {
    return {
      error: `No hay cobranzas pendientes de rendir en ${formatPeriod(period)}.`,
    };
  }

  let issued = 0;
  let netTotal = 0;
  const failures: string[] = [];

  // Un propietario que falla no aborta la corrida: se lo aparta y el resto se
  // emite igual. Frenar todo dejaria sin rendir a los demas.
  for (const owner of owners) {
    try {
      const result = await issueSettlement({
        orgId: session.orgId,
        ownerId: owner.ownerId,
        period,
      });
      issued++;
      netTotal += result.netCents;
    } catch (error) {
      failures.push(
        `${owner.ownerName}: ${error instanceof Error ? error.message : "error"}`,
      );
    }
  }

  revalidatePath("/liquidaciones");
  revalidatePath("/tablero");

  return {
    ok: true,
    message:
      `${issued} liquidaciones emitidas por ${formatMoney(netTotal)} netos.` +
      (failures.length > 0 ? ` ${failures.length} quedaron afuera: ${failures[0]}` : ""),
  };
}

/** Marca la liquidacion como efectivamente transferida. */
export async function markPaidAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const session = await requireRole(...FINANCE_ROLES);

  const settlementId = String(formData.get("settlementId") ?? "");
  const payMethod = String(formData.get("payMethod") ?? "TRANSFER");
  const payReference = String(formData.get("payReference") ?? "").trim();

  if (!settlementId) return { error: "Falta la liquidacion." };

  try {
    await markSettlementPaid({
      orgId: session.orgId,
      settlementId,
      payMethod,
      payReference: payReference || null,
    });
    revalidatePath("/liquidaciones");
    return { ok: true, message: "Liquidacion marcada como pagada." };
  } catch (error) {
    return {
      error: error instanceof Error ? error.message : "No se pudo marcar.",
    };
  }
}

/** Anula una liquidacion y libera sus cobranzas. */
export async function voidSettlementAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const session = await requireRole(...FINANCE_ROLES);

  const settlementId = String(formData.get("settlementId") ?? "");
  const reason = String(formData.get("reason") ?? "").trim();

  if (!settlementId) return { error: "Falta la liquidacion." };
  if (reason.length < 3) return { error: "Indica el motivo de la anulacion." };

  try {
    await voidSettlement({ orgId: session.orgId, settlementId, reason });
    revalidatePath("/liquidaciones");
    return {
      ok: true,
      message: "Liquidacion anulada. Las cobranzas quedaron liberadas para rendir de nuevo.",
    };
  } catch (error) {
    return {
      error: error instanceof Error ? error.message : "No se pudo anular.",
    };
  }
}
