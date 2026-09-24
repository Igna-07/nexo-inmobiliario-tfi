"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { db } from "@/lib/db";
import { parseAmount } from "@/lib/money";
import { fromDateInput } from "@/lib/dates";
import { nextAdjustmentDate } from "@/lib/services/index-engine";
import { nextNumber } from "@/lib/services/numbering";
import {
  leaseSchema,
  readChargeRows,
  readPartyRows,
  validateCharges,
  validateParties,
} from "@/lib/validation/lease";
import type { IndexKind } from "@/lib/domain/enums";

export interface FormState {
  ok?: boolean;
  error?: string;
  fieldErrors?: Record<string, string>;
  values?: Record<string, string>;
}

function readForm(formData: FormData, booleans: string[] = []) {
  const raw: Record<string, unknown> = {};
  for (const [key, value] of formData.entries()) {
    if (typeof value === "string") raw[key] = value;
  }
  for (const flag of booleans) {
    raw[flag] = formData.get(flag) === "on" || formData.get(flag) === "true";
  }
  return raw;
}

function keptValues(formData: FormData): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of formData.entries()) {
    if (typeof value === "string") out[key] = value;
  }
  return out;
}

async function persistLease(
  orgId: string,
  formData: FormData,
  leaseId: string | null,
): Promise<FormState> {
  const parsed = leaseSchema.safeParse(
    readForm(formData, ["rentIncludesExpensas"]),
  );

  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0] ?? "_");
      if (!fieldErrors[key]) fieldErrors[key] = issue.message;
    }
    return {
      error: "Revisa los campos marcados.",
      fieldErrors,
      values: keptValues(formData),
    };
  }

  const data = parsed.data;

  // --- La unidad existe y es de esta organizacion --------------------------
  const unit = await db.unit.findFirst({
    where: { id: data.unitId, orgId },
    select: { id: true, label: true, property: { select: { name: true } } },
  });
  if (!unit) {
    return {
      error: "La unidad elegida no existe.",
      values: keptValues(formData),
    };
  }

  // --- No puede haber dos contratos vigentes superpuestos -------------------
  //
  // Es la validacion mas importante del formulario: dos contratos solapados
  // sobre la misma unidad generarian dos cuotas al mes por el mismo inmueble y
  // dos liquidaciones al propietario. Se compara por rangos que se cruzan
  // (inicio_a <= fin_b Y fin_a >= inicio_b), no solo por la fecha de inicio.
  const overlapping = await db.lease.findFirst({
    where: {
      unitId: data.unitId,
      status: { in: ["ACTIVE", "ENDING", "DRAFT"] },
      startDate: { lte: data.endDate },
      endDate: { gte: data.startDate },
      ...(leaseId ? { NOT: { id: leaseId } } : {}),
    },
    select: { id: true, number: true, startDate: true, endDate: true },
  });

  if (overlapping) {
    const fmt = (d: Date) => d.toISOString().slice(0, 10).split("-").reverse().join("/");
    return {
      error: `La unidad ${unit.property.name} ${unit.label} ya tiene el contrato ${overlapping.number} vigente del ${fmt(overlapping.startDate)} al ${fmt(overlapping.endDate)}. Dos contratos superpuestos generarian dos cuotas por el mismo inmueble.`,
      fieldErrors: { unitId: "Unidad con contrato superpuesto." },
      values: keptValues(formData),
    };
  }

  // --- Partes ---------------------------------------------------------------
  const parties = validateParties(readPartyRows(formData));
  if (!parties.ok) {
    return {
      error: parties.error,
      fieldErrors: { parties: parties.error ?? "" },
      values: keptValues(formData),
    };
  }

  const contactIds = [...new Set(parties.rows.map((p) => p.contactId))];
  const foundContacts = await db.contact.count({
    where: { id: { in: contactIds }, orgId },
  });
  if (foundContacts !== contactIds.length) {
    return {
      error: "Alguna de las personas elegidas no existe.",
      values: keptValues(formData),
    };
  }

  // --- Conceptos recurrentes ------------------------------------------------
  const charges = validateCharges(readChargeRows(formData));
  if (!charges.ok) {
    return {
      error: charges.error,
      fieldErrors: { charges: charges.error ?? "" },
      values: keptValues(formData),
    };
  }

  // --- Se arma el registro --------------------------------------------------
  const rentCents = parseAmount(data.rent)!;
  const depositCents = data.deposit ? (parseAmount(data.deposit) ?? 0) : 0;
  const commissionFixedCents = data.commissionFixed
    ? parseAmount(data.commissionFixed)
    : null;

  const indexKind = data.adjustmentIndex as IndexKind;

  const common = {
    unitId: data.unitId,
    startDate: data.startDate,
    endDate: data.endDate,
    moveInDate: data.moveInDate,
    currency: data.currency || "ARS",

    adjustmentIndex: indexKind,
    adjustmentMonths: data.adjustmentMonths,
    adjustmentFixedPct:
      indexKind === "FIXED_PCT" && data.adjustmentFixedPct !== null
        ? data.adjustmentFixedPct / 100
        : null,

    dueDay: data.dueDay,
    graceDays: data.graceDays,
    punitiveRate: (data.punitiveRatePct ?? 0) / 100,

    commissionRate: (data.commissionRatePct ?? 0) / 100,
    commissionMode: data.commissionMode,
    commissionFixedCents:
      commissionFixedCents !== null ? BigInt(commissionFixedCents) : null,

    depositCents: BigInt(depositCents),
    depositMonths: data.depositMonths,
    guaranteeKind: data.guaranteeKind,
    guaranteeNotes: data.guaranteeNotes,

    rentIncludesExpensas: data.rentIncludesExpensas,
    notes: data.notes,
  };

  let id = leaseId;

  await db.$transaction(async (tx) => {
    if (leaseId) {
      const existing = await tx.lease.findFirst({
        where: { id: leaseId, orgId },
        select: { id: true, adjustmentAnchorDate: true },
      });
      if (!existing) throw new Error("No existe el contrato que se quiere editar.");

      // El ancla NO se toca al editar: si ya se aplicaron ajustes, moverla
      // recalcularia el proximo aumento desde una fecha equivocada. Solo se
      // recalcula la proxima fecha de ajuste a partir del ancla vigente.
      const anchor = existing.adjustmentAnchorDate ?? data.startDate;

      await tx.lease.update({
        where: { id: leaseId },
        data: {
          ...common,
          nextAdjustmentDate: nextAdjustmentDate({
            anchorDate: anchor,
            endDate: data.endDate,
            adjustmentMonths: data.adjustmentMonths,
            indexKind,
          }),
        },
      });

      await tx.leaseParty.deleteMany({ where: { leaseId } });
      await tx.leaseRecurringCharge.deleteMany({ where: { leaseId } });
    } else {
      const number = await nextNumber(tx, orgId, "LEASE");

      const created = await tx.lease.create({
        data: {
          orgId,
          number,
          status: "ACTIVE",
          currentRentCents: BigInt(rentCents),
          baseRentCents: BigInt(rentCents),
          adjustmentAnchorDate: data.startDate,
          nextAdjustmentDate: nextAdjustmentDate({
            anchorDate: data.startDate,
            endDate: data.endDate,
            adjustmentMonths: data.adjustmentMonths,
            indexKind,
          }),
          ...common,
        },
        select: { id: true },
      });
      id = created.id;
    }

    for (const party of parties.rows) {
      await tx.leaseParty.create({
        data: {
          leaseId: id!,
          contactId: party.contactId,
          role: party.role,
          isPrimary: party.isPrimary,
        },
      });
    }

    for (const charge of charges.rows) {
      await tx.leaseRecurringCharge.create({
        data: {
          leaseId: id!,
          kind: charge.kind,
          label: charge.label,
          amountMode: "FIXED",
          amountCents: BigInt(charge.amountCents),
          payableTo: charge.payableTo,
          isActive: true,
        },
      });
    }

    // Los inquilinos quedan marcados como tales, y la unidad pasa a ocupada.
    await tx.contact.updateMany({
      where: {
        id: { in: parties.rows.filter((p) => p.role === "TENANT").map((p) => p.contactId) },
      },
      data: { isTenant: true },
    });
    await tx.contact.updateMany({
      where: {
        id: {
          in: parties.rows
            .filter((p) => p.role === "GUARANTOR" || p.role === "COSIGNER")
            .map((p) => p.contactId),
        },
      },
      data: { isGuarantor: true },
    });

    await tx.unit.update({
      where: { id: data.unitId },
      data: { status: "OCCUPIED" },
    });
  });

  revalidatePath("/contratos");
  revalidatePath(`/contratos/${id}`);
  revalidatePath("/inmuebles");
  revalidatePath("/tablero");

  redirect(`/contratos/${id}`);
}

export async function createLeaseAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const session = await requireStaff();
  return persistLease(session.orgId, formData, null);
}

export async function updateLeaseAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const session = await requireStaff();
  const leaseId = String(formData.get("leaseId") ?? "");
  if (!leaseId) return { error: "Falta el contrato a editar." };
  return persistLease(session.orgId, formData, leaseId);
}

/**
 * Rescinde un contrato.
 *
 * No se borra: un contrato es la prueba de una relacion que existio y del que
 * cuelgan cuotas, cobros y liquidaciones. Se marca TERMINATED con la fecha de
 * desocupacion, que el motor de devengo usa para prorratear el ultimo mes.
 */
export async function terminateLeaseAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const session = await requireStaff();

  const leaseId = String(formData.get("leaseId") ?? "");
  const moveOutRaw = String(formData.get("moveOutDate") ?? "");
  const reason = String(formData.get("reason") ?? "").trim();

  if (!leaseId) return { error: "Falta el contrato." };

  const moveOutDate = fromDateInput(moveOutRaw);
  if (!moveOutDate) return { error: "Indica la fecha de desocupacion." };

  const lease = await db.lease.findFirst({
    where: { id: leaseId, orgId: session.orgId },
    select: { id: true, status: true, startDate: true, unitId: true },
  });
  if (!lease) return { error: "No existe el contrato." };
  if (lease.status === "TERMINATED" || lease.status === "ENDED") {
    return { error: "El contrato ya esta finalizado." };
  }
  if (moveOutDate < lease.startDate) {
    return { error: "La desocupacion no puede ser anterior al inicio del contrato." };
  }

  await db.$transaction(async (tx) => {
    await tx.lease.update({
      where: { id: leaseId },
      data: {
        status: "TERMINATED",
        moveOutDate,
        nextAdjustmentDate: null,
        notes: reason ? `RESCINDIDO: ${reason}` : undefined,
      },
    });
    await tx.unit.update({
      where: { id: lease.unitId },
      data: { status: "AVAILABLE" },
    });
  });

  revalidatePath("/contratos");
  revalidatePath(`/contratos/${leaseId}`);
  revalidatePath("/inmuebles");
  revalidatePath("/tablero");

  return { ok: true };
}
