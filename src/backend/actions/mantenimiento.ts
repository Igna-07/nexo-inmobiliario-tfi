"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireStaff } from "@/backend/auth/auth";
import { db } from "@/backend/database/db";
import { parseAmount } from "@/shared/utils/money";
import { fromDateInput, today } from "@/shared/utils/dates";
import { nextNumber } from "@/backend/services/organization/numbering";
import {
  COST_RESPONSIBILITIES,
  MAINTENANCE_PRIORITIES,
  MAINTENANCE_STATUSES,
  WORK_ORDER_STATUSES,
} from "@/shared/domain/enums";
import { requestEditBlock } from "@/backend/services/properties/maintenance";
import { emitEvent } from "@/backend/services/messaging/automation";
import { syncWorkOrderEntry } from "@/backend/services/finance/accounting";

export interface MaintenanceState {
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

const requestSchema = z.object({
  unitId: z.string().min(1, "Elegi la unidad del reclamo."),
  title: z.string().trim().min(3, "Describi el problema en pocas palabras.").max(200),
  description: z.string().trim().max(4000).optional(),
  priority: z.enum(MAINTENANCE_PRIORITIES),
  costResponsibility: z.enum(COST_RESPONSIBILITIES),
  reportedBy: z.enum(["TENANT", "OWNER", "STAFF", "INSPECTION"]),
});

/** Alta de un reclamo desde el panel interno. */
export async function createRequestAction(
  _prev: MaintenanceState,
  formData: FormData,
): Promise<MaintenanceState> {
  const session = await requireStaff();

  const raw: Record<string, unknown> = {};
  for (const [k, v] of formData.entries()) if (typeof v === "string") raw[k] = v;

  const parsed = requestSchema.safeParse(raw);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0] ?? "_");
      if (!fieldErrors[key]) fieldErrors[key] = issue.message;
    }
    return { error: "Revisa los campos marcados.", fieldErrors, values: keptValues(formData) };
  }

  const data = parsed.data;

  const unit = await db.unit.findFirst({
    where: { id: data.unitId, orgId: session.orgId },
    select: {
      id: true,
      propertyId: true,
      leases: {
        where: { status: { in: ["ACTIVE", "ENDING"] } },
        take: 1,
        select: {
          parties: {
            where: { role: "TENANT" },
            orderBy: { isPrimary: "desc" },
            take: 1,
            select: { contactId: true },
          },
        },
      },
    },
  });
  if (!unit) return { error: "No existe la unidad." };

  const reporterContactId =
    data.reportedBy === "TENANT"
      ? (unit.leases[0]?.parties[0]?.contactId ?? null)
      : null;

  const request = await db.$transaction(async (tx) => {
    const number = await nextNumber(tx, session.orgId, "MAINTENANCE");
    return tx.maintenanceRequest.create({
      data: {
        orgId: session.orgId,
        propertyId: unit.propertyId,
        unitId: unit.id,
        number,
        title: data.title,
        description: data.description || null,
        priority: data.priority,
        status: "OPEN",
        reportedBy: data.reportedBy,
        reporterContactId,
        costResponsibility: data.costResponsibility,
      },
      select: { id: true, number: true },
    });
  });

  revalidatePath("/mantenimiento");
  revalidatePath("/tablero");

  redirect(`/mantenimiento/${request.id}`);
}

/**
 * Correccion de un reclamo ya cargado: que pasa, detalle, unidad, urgencia y
 * quien se hace cargo del costo.
 *
 * Re-apuntar la unidad es el caso que importa: un reclamo cargado contra el 3B
 * cuando era el 3C queda mal para siempre, y la liquidacion del propietario
 * equivocado se lleva el gasto. Las reglas de cuando NO se puede viven en
 * `requestEditBlock`.
 */
export async function updateRequestAction(
  _prev: MaintenanceState,
  formData: FormData,
): Promise<MaintenanceState> {
  const session = await requireStaff();

  const raw: Record<string, unknown> = {};
  for (const [k, v] of formData.entries()) if (typeof v === "string") raw[k] = v;

  // Mismo esquema que el alta (y por lo tanto la misma lista blanca de
  // prioridades y de responsables del costo), sin "reportado por": quien
  // reporto no se reescribe, paso lo que paso.
  const parsed = requestSchema.omit({ reportedBy: true }).safeParse(raw);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0] ?? "_");
      if (!fieldErrors[key]) fieldErrors[key] = issue.message;
    }
    return { error: "Revisa los campos marcados.", fieldErrors, values: keptValues(formData) };
  }
  const data = parsed.data;

  const requestId = String(formData.get("requestId") ?? "");
  if (!requestId) return { error: "Falta el reclamo." };

  const request = await db.maintenanceRequest.findFirst({
    where: { id: requestId, orgId: session.orgId },
    select: { id: true, status: true, unitId: true, reportedBy: true },
  });
  if (!request) return { error: "No existe el reclamo." };

  const changingUnit = data.unitId !== request.unitId;

  // Ordenes de este reclamo que ya entraron en una liquidacion vigente.
  const settledOrderCount = await db.settlementLine.count({
    where: {
      workOrder: { requestId: request.id, orgId: session.orgId },
      settlement: { status: { not: "VOID" } },
    },
  });

  const block = requestEditBlock({
    status: request.status,
    changingUnit,
    settledOrderCount,
  });
  if (block) return { error: block, values: keptValues(formData) };

  // La unidad llega de un <select>: puede ser de otra inmobiliaria. La consulta
  // scopeada por orgId hace de validacion y de paso trae la propiedad y el
  // inquilino vigente, que tienen que acompañar a la unidad nueva.
  const unit = await db.unit.findFirst({
    where: { id: data.unitId, orgId: session.orgId },
    select: {
      id: true,
      propertyId: true,
      leases: {
        where: { status: { in: ["ACTIVE", "ENDING"] } },
        take: 1,
        select: {
          parties: {
            where: { role: "TENANT" },
            orderBy: { isPrimary: "desc" },
            take: 1,
            select: { contactId: true },
          },
        },
      },
    },
  });
  if (!unit) return { error: "No existe la unidad.", values: keptValues(formData) };

  await db.maintenanceRequest.update({
    where: { id: request.id },
    data: {
      title: data.title,
      description: data.description || null,
      priority: data.priority,
      costResponsibility: data.costResponsibility,
      ...(changingUnit
        ? {
            unitId: unit.id,
            propertyId: unit.propertyId,
            // Si lo reporto el inquilino, el aviso de "resuelto" tiene que ir
            // al inquilino de la unidad CORRECTA, no al de la equivocada.
            ...(request.reportedBy === "TENANT"
              ? { reporterContactId: unit.leases[0]?.parties[0]?.contactId ?? null }
              : {}),
          }
        : {}),
    },
  });

  revalidatePath(`/mantenimiento/${request.id}`);
  revalidatePath("/mantenimiento");

  return { ok: true, message: "Reclamo actualizado." };
}

/** Cambia el estado de un reclamo. */
export async function updateRequestStatusAction(
  _prev: MaintenanceState,
  formData: FormData,
): Promise<MaintenanceState> {
  const session = await requireStaff();

  const requestId = String(formData.get("requestId") ?? "");
  const status = String(formData.get("status") ?? "");

  if (!requestId) return { error: "Falta el reclamo." };
  if (!(MAINTENANCE_STATUSES as readonly string[]).includes(status)) {
    return { error: "Estado invalido." };
  }

  const request = await db.maintenanceRequest.findFirst({
    where: { id: requestId, orgId: session.orgId },
    select: {
      id: true,
      number: true,
      title: true,
      reporterContactId: true,
      unit: { select: { label: true, property: { select: { name: true } } } },
    },
  });
  if (!request) return { error: "No existe el reclamo." };

  const resolved = status === "RESOLVED" || status === "CLOSED";

  await db.maintenanceRequest.update({
    where: { id: requestId },
    data: { status, resolvedAt: resolved ? today() : null },
  });

  // Al resolver, se le avisa a quien lo reporto. Un reclamo que se arregla y
  // nadie avisa genera el segundo llamado del inquilino preguntando lo mismo.
  if (resolved && request.reporterContactId) {
    await emitEvent({
      orgId: session.orgId,
      event: "MAINTENANCE_RESOLVED",
      contactId: request.reporterContactId,
      variables: {
        numero: request.number,
        reclamo: request.title,
        propiedad: `${request.unit?.property.name ?? ""} ${request.unit?.label ?? ""}`.trim(),
      },
      dedupeSuffix: request.id,
    });
  }

  revalidatePath(`/mantenimiento/${requestId}`);
  revalidatePath("/mantenimiento");

  return { ok: true, message: "Estado actualizado." };
}

const orderSchema = z.object({
  requestId: z.string().min(1),
  vendorId: z.string().optional(),
  description: z.string().trim().max(2000).optional(),
  quoted: z.string().optional(),
  scheduledAt: z.string().optional(),
});

/** Crea una orden de trabajo para un reclamo. */
export async function createWorkOrderAction(
  _prev: MaintenanceState,
  formData: FormData,
): Promise<MaintenanceState> {
  const session = await requireStaff();

  const raw: Record<string, unknown> = {};
  for (const [k, v] of formData.entries()) if (typeof v === "string") raw[k] = v;

  const parsed = orderSchema.safeParse(raw);
  if (!parsed.success) {
    return { error: "Revisa los datos de la orden.", values: keptValues(formData) };
  }

  const data = parsed.data;

  const request = await db.maintenanceRequest.findFirst({
    where: { id: data.requestId, orgId: session.orgId },
    select: { id: true, status: true },
  });
  if (!request) return { error: "No existe el reclamo." };

  const quotedCents = data.quoted ? parseAmount(data.quoted) : null;
  if (data.quoted && (quotedCents === null || quotedCents < 0)) {
    return { error: "El presupuesto no es un importe valido." };
  }

  const chargeToOwner = formData.get("chargeToOwner") === "on";

  await db.$transaction(async (tx) => {
    const number = await nextNumber(tx, session.orgId, "WORK_ORDER");

    await tx.workOrder.create({
      data: {
        orgId: session.orgId,
        requestId: data.requestId,
        vendorId: data.vendorId || null,
        number,
        description: data.description || null,
        status: data.scheduledAt ? "SCHEDULED" : "PENDING",
        scheduledAt: data.scheduledAt ? fromDateInput(data.scheduledAt) : null,
        quotedCents: quotedCents !== null ? BigInt(quotedCents) : null,
        chargeToOwner,
      },
    });

    // Asignar una orden saca al reclamo de "abierto sin hacer nada".
    if (request.status === "OPEN") {
      await tx.maintenanceRequest.update({
        where: { id: data.requestId },
        data: { status: "ASSIGNED" },
      });
    }
  });

  revalidatePath(`/mantenimiento/${data.requestId}`);
  revalidatePath("/mantenimiento");

  return { ok: true, message: "Orden de trabajo creada." };
}

/**
 * Actualiza una orden: estado y costo real.
 *
 * El costo real es lo que se le descuenta al propietario en la liquidacion, asi
 * que cargarlo mal tiene consecuencias en la plata de alguien. Se bloquea la
 * edicion una vez que la orden entro en una liquidacion.
 */
export async function updateWorkOrderAction(
  _prev: MaintenanceState,
  formData: FormData,
): Promise<MaintenanceState> {
  const session = await requireStaff();

  const orderId = String(formData.get("orderId") ?? "");
  const status = String(formData.get("status") ?? "");
  const actual = String(formData.get("actual") ?? "").trim();

  if (!orderId) return { error: "Falta la orden." };
  if (!(WORK_ORDER_STATUSES as readonly string[]).includes(status)) {
    return { error: "Estado invalido." };
  }

  const order = await db.workOrder.findFirst({
    where: { id: orderId, orgId: session.orgId },
    select: {
      id: true,
      requestId: true,
      completedAt: true,
      _count: {
        select: {
          settlementLines: { where: { settlement: { status: { not: "VOID" } } } },
        },
      },
    },
  });
  if (!order) return { error: "No existe la orden." };

  if (order._count.settlementLines > 0) {
    return {
      error:
        "Esta orden ya fue descontada en una liquidacion al propietario. " +
        "Para corregir el importe hay que anular esa liquidacion primero.",
    };
  }

  const actualCents = actual ? parseAmount(actual) : null;
  if (actual && (actualCents === null || actualCents < 0)) {
    return { error: "El costo real no es un importe valido." };
  }

  const done = status === "DONE" || status === "INVOICED" || status === "PAID";

  if (done && (actualCents === null || actualCents === 0)) {
    return {
      error:
        "Para dar la orden por terminada hace falta el costo real: es lo que se " +
        "le descuenta al propietario.",
    };
  }

  await db.$transaction(async (tx) => {
    await tx.workOrder.update({
      where: { id: orderId },
      data: {
        status,
        actualCents: actualCents !== null ? BigInt(actualCents) : undefined,
        // Se fecha al terminarla; corregir el importe despues no la mueve de
        // periodo (es lo que decide en que liquidacion se descuenta).
        completedAt: done ? (order.completedAt ?? today()) : null,
        chargeToOwner: formData.get("chargeToOwner") === "on",
      },
    });
    await syncWorkOrderEntry(tx, session.orgId, orderId);
  });

  revalidatePath(`/mantenimiento/${order.requestId}`);
  revalidatePath("/mantenimiento");
  revalidatePath("/liquidaciones");

  return { ok: true, message: "Orden actualizada." };
}
