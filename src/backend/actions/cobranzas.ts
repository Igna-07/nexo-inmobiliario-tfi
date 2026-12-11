"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/backend/auth/auth";
import { FINANCE_ROLES } from "@/shared/domain/enums";
import { parseAmount } from "@/shared/utils/money";
import { fromDateInput } from "@/shared/utils/dates";
import { registerPayment, voidPayment } from "@/backend/services/finance/collections";
import { runMonthlyBilling } from "@/backend/services/finance/billing";
import { applyLeaseAdjustment } from "@/backend/services/rentals/index-engine";
import { PAYMENT_METHODS } from "@/shared/domain/enums";

/**
 * Acciones de escritura de cobranzas.
 *
 * Todas empiezan por `requireRole(...FINANCE_ROLES)`: la autorizacion se verifica en el
 * servidor, en la accion misma. Que la interfaz no muestre un boton no es una
 * medida de seguridad, porque una Server Action es un endpoint que se puede
 * invocar directamente.
 */

export interface ActionState {
  ok?: boolean;
  error?: string;
  message?: string;
}

const paymentSchema = z.object({
  leaseId: z.string().min(1, "Elegi un contrato."),
  amount: z.string().min(1, "Ingresa el importe cobrado."),
  paymentDate: z.string().optional(),
  method: z.enum(PAYMENT_METHODS),
  reference: z.string().optional(),
  notes: z.string().optional(),
});

export async function registerPaymentAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const session = await requireRole(...FINANCE_ROLES);

  const parsed = paymentSchema.safeParse({
    leaseId: formData.get("leaseId"),
    amount: formData.get("amount"),
    paymentDate: formData.get("paymentDate"),
    method: formData.get("method"),
    reference: formData.get("reference"),
    notes: formData.get("notes"),
  });

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Datos invalidos." };
  }

  const amountCents = parseAmount(parsed.data.amount);
  if (amountCents === null || amountCents <= 0) {
    return { error: "El importe no es un numero valido." };
  }

  try {
    const result = await registerPayment({
      orgId: session.orgId,
      leaseId: parsed.data.leaseId,
      amountCents,
      paymentDate: parsed.data.paymentDate
        ? (fromDateInput(parsed.data.paymentDate) ?? undefined)
        : undefined,
      method: parsed.data.method,
      reference: parsed.data.reference || null,
      notes: parsed.data.notes || null,
    });

    revalidatePath("/cobranzas");
    revalidatePath("/contratos");
    revalidatePath("/tablero");

    const extra =
      result.unallocatedCents > 0
        ? ` Quedaron ${(result.unallocatedCents / 100).toLocaleString("es-AR", { style: "currency", currency: "ARS" })} a cuenta.`
        : "";

    return {
      ok: true,
      message: `Recibo ${result.receiptNumber} emitido. Se imputo a ${result.allocations.length} ${result.allocations.length === 1 ? "concepto" : "conceptos"}.${extra}`,
    };
  } catch (error) {
    return {
      error: error instanceof Error ? error.message : "No se pudo registrar el cobro.",
    };
  }
}

export async function voidPaymentAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const session = await requireRole(...FINANCE_ROLES);

  const paymentId = String(formData.get("paymentId") ?? "");
  const reason = String(formData.get("reason") ?? "").trim();

  if (!paymentId) return { error: "Falta el cobro a anular." };
  if (reason.length < 3) {
    return { error: "Indica el motivo de la anulacion." };
  }

  try {
    await voidPayment({ orgId: session.orgId, paymentId, reason });
    revalidatePath("/cobranzas");
    revalidatePath("/contratos");
    return { ok: true, message: "Cobro anulado." };
  } catch (error) {
    return {
      error: error instanceof Error ? error.message : "No se pudo anular.",
    };
  }
}

/** Corrida mensual de devengo para toda la cartera. */
export async function runBillingAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const session = await requireRole(...FINANCE_ROLES);

  const year = Number(formData.get("year"));
  const month = Number(formData.get("month"));

  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
    return { error: "Periodo invalido." };
  }

  try {
    const result = await runMonthlyBilling({
      orgId: session.orgId,
      period: { year, month },
    });

    revalidatePath("/cobranzas");
    revalidatePath("/tablero");

    const skipped =
      result.skipped.length > 0
        ? ` ${result.skipped.length} contrato(s) quedaron afuera: ${result.skipped[0]?.reason}`
        : "";

    return {
      ok: true,
      message: `${result.issued.length} cuotas emitidas por ${(result.totalCents / 100).toLocaleString("es-AR", { style: "currency", currency: "ARS" })}.${skipped}`,
    };
  } catch (error) {
    return {
      error: error instanceof Error ? error.message : "Fallo la corrida.",
    };
  }
}

/** Aplica el ajuste pendiente de un contrato. */
export async function applyAdjustmentAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const session = await requireRole(...FINANCE_ROLES);

  const leaseId = String(formData.get("leaseId") ?? "");
  if (!leaseId) return { error: "Falta el contrato." };

  try {
    const result = await applyLeaseAdjustment({ orgId: session.orgId, leaseId });
    if (!result) return { error: "Este contrato no tiene ajuste pactado." };

    revalidatePath("/contratos");
    revalidatePath(`/contratos/${leaseId}`);
    revalidatePath("/tablero");

    const fmt = (c: number) =>
      (c / 100).toLocaleString("es-AR", { style: "currency", currency: "ARS" });

    return {
      ok: true,
      message: `Ajuste aplicado: ${fmt(result.previousRentCents)} a ${fmt(result.newRentCents)} (+${((result.coefficient - 1) * 100).toFixed(1)}%).`,
    };
  } catch (error) {
    return {
      error: error instanceof Error ? error.message : "No se pudo aplicar el ajuste.",
    };
  }
}
