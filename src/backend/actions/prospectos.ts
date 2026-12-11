"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { findForeignRef } from "@/backend/services/organization/org-refs";
import { requireRole } from "@/backend/auth/auth";
import { SALES_ROLES } from "@/shared/domain/enums";
import { db } from "@/backend/database/db";
import { parseAmount } from "@/shared/utils/money";
import {
  ACTIVITY_KINDS,
  LEAD_SOURCES,
  LEAD_STATUSES,
  UNIT_KINDS,
  CURRENCIES,
  HANDOFF_LEAD_STATUSES,
} from "@/shared/domain/enums";
import { buildDisplayName } from "@/shared/validation/contact";

export interface CrmState {
  ok?: boolean;
  error?: string;
  message?: string;
  fieldErrors?: Record<string, string>;
  values?: Record<string, string>;
}

/**
 * Junta los campos del formulario para repoblarlo si hay error.
 *
 * `searchKinds` viaja como varios `<input>` con el mismo nombre (checkboxes):
 * se juntan con coma, que es el mismo formato CSV que espera `LeadForm` y que
 * guarda `Lead.searchKinds` en la base.
 */
function keptValues(formData: FormData): Record<string, string> {
  const out: Record<string, string> = {};
  for (const key of new Set(formData.keys())) {
    const values = formData.getAll(key).filter((v): v is string => typeof v === "string");
    out[key] = values.join(",");
  }
  return out;
}

const leadSchema = z.object({
  fullName: z.string().trim().min(2, "Poné al menos el nombre.").max(160),
  email: z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? null : v),
    z.string().trim().email("El email no tiene formato valido.").nullable(),
  ),
  phone: z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? null : v),
    z.string().trim().max(40).nullable(),
  ),
  source: z.enum(LEAD_SOURCES),
  interest: z.enum(["RENT", "BUY"]),
  unitId: z.string().optional(),
  budget: z.string().optional(),
  budgetCurrency: z.enum(CURRENCIES).optional(),
  searchZones: z.string().trim().max(400).optional(),
  minBedrooms: z.string().optional(),
  listingId: z.string().optional(),
  assignedToId: z.string().optional(),
  message: z.string().trim().max(2000).optional(),
});

/** Extrae los campos de busqueda, comunes al alta y a la edicion. */
function parseSearchFields(formData: FormData) {
  const searchKinds = formData
    .getAll("searchKinds")
    .filter((v): v is string => typeof v === "string" && (UNIT_KINDS as readonly string[]).includes(v));

  const minBedroomsRaw = String(formData.get("minBedrooms") ?? "").trim();
  const minBedrooms = minBedroomsRaw ? Number(minBedroomsRaw) : null;

  return {
    searchKinds: searchKinds.length > 0 ? searchKinds.join(",") : null,
    minBedrooms: minBedrooms !== null && Number.isFinite(minBedrooms) ? minBedrooms : null,
  };
}

/** Alta de un prospecto. */
export async function createLeadAction(
  _prev: CrmState,
  formData: FormData,
): Promise<CrmState> {
  const session = await requireRole(...SALES_ROLES);

  const raw: Record<string, unknown> = {};
  for (const [k, v] of formData.entries()) if (typeof v === "string") raw[k] = v;

  const parsed = leadSchema.safeParse(raw);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0] ?? "_");
      if (!fieldErrors[key]) fieldErrors[key] = issue.message;
    }
    return { error: "Revisa los campos marcados.", fieldErrors, values: keptValues(formData) };
  }

  const data = parsed.data;

  if (!data.email && !data.phone) {
    return {
      error: "Hace falta un email o un telefono: sin eso no se lo puede contactar.",
      fieldErrors: { phone: "Cargá al menos una via de contacto." },
      values: keptValues(formData),
    };
  }

  const budgetCents = data.budget ? parseAmount(data.budget) : null;
  if (data.budget && (budgetCents === null || budgetCents < 0)) {
    return { error: "El presupuesto no es un importe valido.", values: keptValues(formData) };
  }

  const search = parseSearchFields(formData);

  if (
    await findForeignRef(session.orgId, {
      unitId: data.unitId,
      listingId: data.listingId,
      userId: data.assignedToId,
    })
  ) {
    return {
      error: "La unidad, la publicacion o el agente elegido no existe.",
      values: keptValues(formData),
    };
  }

  const lead = await db.lead.create({
    data: {
      orgId: session.orgId,
      fullName: data.fullName,
      email: data.email,
      phone: data.phone,
      source: data.source,
      interest: data.interest,
      status: "NEW",
      unitId: data.unitId || null,
      budgetCents: budgetCents !== null ? BigInt(budgetCents) : null,
      budgetCurrency: data.budgetCurrency ?? "ARS",
      searchKinds: search.searchKinds,
      searchZones: data.searchZones || null,
      minBedrooms: search.minBedrooms,
      listingId: data.listingId || null,
      assignedToId: data.assignedToId || null,
      message: data.message || null,
    },
    select: { id: true },
  });

  revalidatePath("/prospectos");
  redirect(`/prospectos/${lead.id}`);
}

/** Edicion de un prospecto: datos de contacto y de busqueda. No toca el estado del embudo. */
export async function updateLeadAction(
  _prev: CrmState,
  formData: FormData,
): Promise<CrmState> {
  const session = await requireRole(...SALES_ROLES);

  const leadId = String(formData.get("leadId") ?? "");
  if (!leadId) return { error: "Falta el prospecto." };

  const existing = await db.lead.findFirst({
    where: { id: leadId, orgId: session.orgId },
    select: { id: true },
  });
  if (!existing) return { error: "No existe el prospecto." };

  const raw: Record<string, unknown> = {};
  for (const [k, v] of formData.entries()) if (typeof v === "string") raw[k] = v;

  const parsed = leadSchema.safeParse(raw);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0] ?? "_");
      if (!fieldErrors[key]) fieldErrors[key] = issue.message;
    }
    return { error: "Revisa los campos marcados.", fieldErrors, values: keptValues(formData) };
  }

  const data = parsed.data;

  if (!data.email && !data.phone) {
    return {
      error: "Hace falta un email o un telefono: sin eso no se lo puede contactar.",
      fieldErrors: { phone: "Cargá al menos una via de contacto." },
      values: keptValues(formData),
    };
  }

  const budgetCents = data.budget ? parseAmount(data.budget) : null;
  if (data.budget && (budgetCents === null || budgetCents < 0)) {
    return { error: "El presupuesto no es un importe valido.", values: keptValues(formData) };
  }

  const search = parseSearchFields(formData);

  if (
    await findForeignRef(session.orgId, {
      unitId: data.unitId,
      listingId: data.listingId,
      userId: data.assignedToId,
    })
  ) {
    return {
      error: "La unidad, la publicacion o el agente elegido no existe.",
      values: keptValues(formData),
    };
  }

  await db.lead.update({
    where: { id: leadId },
    data: {
      fullName: data.fullName,
      email: data.email,
      phone: data.phone,
      source: data.source,
      interest: data.interest,
      unitId: data.unitId || null,
      budgetCents: budgetCents !== null ? BigInt(budgetCents) : null,
      budgetCurrency: data.budgetCurrency ?? "ARS",
      searchKinds: search.searchKinds,
      searchZones: data.searchZones || null,
      minBedrooms: search.minBedrooms,
      listingId: data.listingId || null,
      assignedToId: data.assignedToId || null,
      message: data.message || null,
    },
  });

  revalidatePath("/prospectos");
  revalidatePath(`/prospectos/${leadId}`);
  redirect(`/prospectos/${leadId}`);
}

/**
 * Cambia el estado del prospecto y deja constancia en la bitacora.
 *
 * El registro automatico importa: sin el, nadie sabe quien movio un prospecto a
 * PERDIDO ni por que, y esa informacion es la unica forma de mejorar la
 * captacion.
 */
export async function updateLeadStatusAction(
  _prev: CrmState,
  formData: FormData,
): Promise<CrmState> {
  const session = await requireRole(...SALES_ROLES);

  const leadId = String(formData.get("leadId") ?? "");
  const status = String(formData.get("status") ?? "");
  const note = String(formData.get("note") ?? "").trim();

  if (!leadId) return { error: "Falta el prospecto." };
  if (!(LEAD_STATUSES as readonly string[]).includes(status)) {
    return { error: "Estado invalido." };
  }

  const lead = await db.lead.findFirst({
    where: { id: leadId, orgId: session.orgId },
    select: { id: true, status: true, fullName: true },
  });
  if (!lead) return { error: "No existe el prospecto." };

  if (status === "LOST" && note.length < 3) {
    return {
      error:
        "Para marcarlo como perdido hace falta el motivo. Es el dato que sirve " +
        "para entender por que se caen los prospectos.",
    };
  }

  await db.$transaction(async (tx) => {
    await tx.lead.update({ where: { id: leadId }, data: { status } });

    await tx.activity.create({
      data: {
        orgId: session.orgId,
        userId: session.userId,
        leadId,
        kind: "NOTE",
        subject: `Estado: ${lead.status} a ${status}`,
        body: note || null,
        doneAt: new Date(),
      },
    });
  });

  revalidatePath(`/prospectos/${leadId}`);
  revalidatePath("/prospectos");

  return { ok: true, message: "Estado actualizado." };
}

/** Registra una actividad: llamada, visita, nota. */
export async function addActivityAction(
  _prev: CrmState,
  formData: FormData,
): Promise<CrmState> {
  const session = await requireRole(...SALES_ROLES);

  const leadId = String(formData.get("leadId") ?? "");
  const kind = String(formData.get("kind") ?? "NOTE");
  const subject = String(formData.get("subject") ?? "").trim();
  const body = String(formData.get("body") ?? "").trim();

  if (!leadId) return { error: "Falta el prospecto." };
  if (!(ACTIVITY_KINDS as readonly string[]).includes(kind)) {
    return { error: "Tipo de actividad invalido." };
  }
  if (subject.length < 2) return { error: "Escribi de que se trata." };

  const lead = await db.lead.findFirst({
    where: { id: leadId, orgId: session.orgId },
    select: { id: true },
  });
  if (!lead) return { error: "No existe el prospecto." };

  await db.$transaction(async (tx) => {
    await tx.activity.create({
      data: {
        orgId: session.orgId,
        userId: session.userId,
        leadId,
        kind,
        subject,
        body: body || null,
        doneAt: new Date(),
      },
    });

    // Registrar una actividad cuenta como movimiento: saca al prospecto de la
    // lista de estancados.
    await tx.lead.update({
      where: { id: leadId },
      data: { updatedAt: new Date() },
    });
  });

  revalidatePath(`/prospectos/${leadId}`);
  revalidatePath("/prospectos");

  return { ok: true, message: "Actividad registrada." };
}

/**
 * Convierte un prospecto en contacto.
 *
 * Es el puente entre el CRM y el resto del sistema: sin esto, un prospecto
 * ganado obliga a volver a tipear todos sus datos como contacto nuevo, con el
 * error de tipeo garantizado.
 *
 * Si ya existe un contacto con el mismo email o telefono, se vincula a ese en
 * vez de crear un duplicado: la misma persona puede haber consultado dos veces.
 */
export async function convertLeadAction(
  _prev: CrmState,
  formData: FormData,
): Promise<CrmState> {
  const session = await requireRole(...SALES_ROLES);

  const leadId = String(formData.get("leadId") ?? "");
  if (!leadId) return { error: "Falta el prospecto." };

  const lead = await db.lead.findFirst({
    where: { id: leadId, orgId: session.orgId },
    select: {
      id: true,
      fullName: true,
      email: true,
      phone: true,
      contactId: true,
      unitId: true,
    },
  });
  if (!lead) return { error: "No existe el prospecto." };

  if (lead.contactId) {
    return {
      ok: true,
      message: "Este prospecto ya esta vinculado a un contacto.",
    };
  }

  // Se busca un contacto existente antes de crear uno nuevo.
  const existing =
    lead.email || lead.phone
      ? await db.contact.findFirst({
          where: {
            orgId: session.orgId,
            OR: [
              ...(lead.email ? [{ email: lead.email }] : []),
              ...(lead.phone ? [{ phone: lead.phone }] : []),
            ],
          },
          select: { id: true, displayName: true },
        })
      : null;

  let contactId = existing?.id ?? null;
  let contactName = existing?.displayName ?? "";

  if (!contactId) {
    // "Juan Perez" -> apellido "Perez", nombre "Juan". Es una heuristica: en
    // castellano el apellido va al final. Si sale mal, se corrige en la ficha.
    const parts = lead.fullName.trim().split(/\s+/);
    const lastName = parts.length > 1 ? parts[parts.length - 1]! : parts[0]!;
    const firstName = parts.length > 1 ? parts.slice(0, -1).join(" ") : null;

    const created = await db.contact.create({
      data: {
        orgId: session.orgId,
        kind: "PERSON",
        firstName,
        lastName,
        displayName: buildDisplayName({
          kind: "PERSON",
          firstName,
          lastName,
          companyName: null,
        }),
        email: lead.email,
        phone: lead.phone,
        isProspect: true,
        isTenant: true,
      },
      select: { id: true, displayName: true },
    });

    contactId = created.id;
    contactName = created.displayName;
  }

  await db.$transaction(async (tx) => {
    await tx.lead.update({
      where: { id: leadId },
      data: { contactId, status: "WON" },
    });

    await tx.activity.create({
      data: {
        orgId: session.orgId,
        userId: session.userId,
        leadId,
        contactId,
        kind: "NOTE",
        subject: existing
          ? `Vinculado al contacto existente ${contactName}`
          : `Convertido en contacto: ${contactName}`,
        doneAt: new Date(),
      },
    });
  });

  revalidatePath(`/prospectos/${leadId}`);
  revalidatePath("/prospectos");
  revalidatePath("/contactos");

  // Se lo lleva directo al alta de contrato con la unidad ya elegida: es lo
  // que sigue naturalmente despues de ganar un prospecto.
  redirect(
    lead.unitId
      ? `/contratos/nuevo?unidad=${lead.unitId}`
      : `/contactos/${contactId}`,
  );
}

/**
 * El setter le pasa el prospecto ya avanzado a un closer: queda anotado en la
 * bitacora y el closer recibe el aviso en su tablero. Lo puede hacer el setter
 * del prospecto o un gerente.
 */
export async function handOffLeadAction(_prev: CrmState, formData: FormData): Promise<CrmState> {
  const session = await requireRole(...SALES_ROLES);
  const leadId = String(formData.get("leadId") ?? "");
  const closerId = String(formData.get("closerId") ?? "");
  const note = String(formData.get("note") ?? "").trim().slice(0, 1000);

  const lead = await db.lead.findFirst({
    where: { id: leadId, orgId: session.orgId },
    select: { id: true, fullName: true, status: true, assignedToId: true },
  });
  if (!lead) return { error: "No existe el prospecto." };
  if (lead.assignedToId !== session.userId && session.role !== "ADMIN" && session.role !== "MANAGER") {
    return { error: "Solo el setter del prospecto o un gerente pueden pasarlo a cierre." };
  }
  if (!HANDOFF_LEAD_STATUSES.includes(lead.status as (typeof HANDOFF_LEAD_STATUSES)[number])) {
    return { error: "Primero calificalo: se pasa al closer cuando ya esta avanzado (calificado, visita u oferta)." };
  }

  const closer = await db.user.findFirst({
    where: { id: closerId, orgId: session.orgId, isActive: true, role: { in: ["ADMIN", "MANAGER", "AGENT"] } },
    select: { id: true, fullName: true },
  });
  if (!closer) return { error: "Elegi un closer del equipo." };

  await db.$transaction(async (tx) => {
    await tx.lead.update({ where: { id: lead.id }, data: { closerId: closer.id, handedOffAt: new Date() } });
    await tx.activity.create({
      data: {
        orgId: session.orgId,
        userId: session.userId,
        leadId: lead.id,
        kind: "NOTE",
        subject: `Pasado a cierre: ${closer.fullName}`,
        body: note || null,
        doneAt: new Date(),
      },
    });
    await tx.notification.create({
      data: {
        orgId: session.orgId,
        userId: closer.id,
        kind: "SYSTEM",
        title: `Te pasaron un prospecto para cerrar: ${lead.fullName}`,
        body: note || `De ${session.fullName}.`,
        link: `/prospectos/${lead.id}`,
        severity: "WARN",
      },
    });
  });

  revalidatePath(`/prospectos/${lead.id}`);
  revalidatePath("/prospectos");
  revalidatePath("/tablero");
  return { ok: true, message: `Listo: ${closer.fullName} tiene el prospecto para cerrar.` };
}

/** El closer (o un gerente) se lo devuelve al setter, con el motivo. */
export async function returnToSetterAction(_prev: CrmState, formData: FormData): Promise<CrmState> {
  const session = await requireRole(...SALES_ROLES);
  const leadId = String(formData.get("leadId") ?? "");
  const note = String(formData.get("note") ?? "").trim().slice(0, 1000);

  const lead = await db.lead.findFirst({
    where: { id: leadId, orgId: session.orgId },
    select: { id: true, fullName: true, closerId: true, assignedToId: true },
  });
  if (!lead || !lead.closerId) return { error: "Este prospecto no esta en cierre." };
  if (lead.closerId !== session.userId && session.role !== "ADMIN" && session.role !== "MANAGER") {
    return { error: "Solo el closer o un gerente pueden devolverlo." };
  }

  await db.$transaction(async (tx) => {
    await tx.lead.update({ where: { id: lead.id }, data: { closerId: null, handedOffAt: null } });
    await tx.activity.create({
      data: {
        orgId: session.orgId,
        userId: session.userId,
        leadId: lead.id,
        kind: "NOTE",
        subject: "Devuelto al setter",
        body: note || null,
        doneAt: new Date(),
      },
    });
    if (lead.assignedToId) {
      await tx.notification.create({
        data: {
          orgId: session.orgId,
          userId: lead.assignedToId,
          kind: "SYSTEM",
          title: `Te devolvieron un prospecto: ${lead.fullName}`,
          body: note || `De ${session.fullName}.`,
          link: `/prospectos/${lead.id}`,
          severity: "INFO",
        },
      });
    }
  });

  revalidatePath(`/prospectos/${lead.id}`);
  revalidatePath("/prospectos");
  return { ok: true, message: "Devuelto al setter." };
}
