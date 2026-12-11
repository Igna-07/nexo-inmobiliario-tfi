"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { findForeignRef } from "@/backend/services/organization/org-refs";
import { requireRole } from "@/backend/auth/auth";
import { SALES_ROLES } from "@/shared/domain/enums";
import { db } from "@/backend/database/db";
import { activityDeleteBlock, fromArgDateTimeLocal } from "@/backend/services/sales/agenda";
import { ACTIVITY_KINDS } from "@/shared/domain/enums";

export interface AgendaState {
  ok?: boolean;
  error?: string;
  message?: string;
  fieldErrors?: Record<string, string>;
}

/** Primer mensaje de error por campo, para pintarlo al lado del input. */
function fieldErrorsOf(error: z.ZodError): Record<string, string> {
  const fieldErrors: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? "_");
    if (!fieldErrors[key]) fieldErrors[key] = issue.message;
  }
  return fieldErrors;
}

/** La actividad, solo si es de la organizacion de la sesion. */
function findOrgActivity(orgId: string, activityId: string) {
  return db.activity.findFirst({
    where: { id: activityId, orgId },
    select: { id: true, dueAt: true, doneAt: true, leadId: true, contactId: true },
  });
}

/**
 * La misma actividad se ve en la agenda y en la bitacora del prospecto o del
 * contacto: hay que revalidar las tres. `revalidatePath("/prospectos")` no
 * alcanza para `/prospectos/[id]`, por eso va la ruta explicita.
 */
function revalidateActivity(activity: { leadId: string | null; contactId: string | null }) {
  revalidatePath("/agenda");
  if (activity.leadId) revalidatePath(`/prospectos/${activity.leadId}`);
  if (activity.contactId) revalidatePath(`/contactos/${activity.contactId}`);
}

const activitySchema = z.object({
  kind: z.enum(ACTIVITY_KINDS),
  subject: z.string().trim().min(2, "Contá de que se trata.").max(200),
  dueAt: z.string().min(1, "Elegi fecha y hora."),
  userId: z.string().optional(),
  // "" | "lead:<id>" | "listing:<id>": un solo select para el vinculo opcional.
  linkTarget: z.string().optional(),
});

/** Alta rapida de una actividad de agenda (visita, llamada, tarea, reunion). */
export async function createActivityAction(
  _prev: AgendaState,
  formData: FormData,
): Promise<AgendaState> {
  const session = await requireRole(...SALES_ROLES);

  const raw: Record<string, unknown> = {};
  for (const [k, v] of formData.entries()) if (typeof v === "string") raw[k] = v;

  const parsed = activitySchema.safeParse(raw);
  if (!parsed.success) {
    return { error: "Revisa los campos marcados.", fieldErrors: fieldErrorsOf(parsed.error) };
  }
  const data = parsed.data;

  const dueAt = fromArgDateTimeLocal(data.dueAt);
  if (!dueAt) {
    return { error: "La fecha no es valida.", fieldErrors: { dueAt: "Fecha invalida." } };
  }

  let leadId: string | null = null;
  let listingId: string | null = null;
  if (data.linkTarget?.startsWith("lead:")) leadId = data.linkTarget.slice(5);
  else if (data.linkTarget?.startsWith("listing:")) listingId = data.linkTarget.slice(8);

  if (await findForeignRef(session.orgId, { userId: data.userId, leadId, listingId })) {
    return { error: "El responsable o el vinculo elegido no existe." };
  }

  await db.activity.create({
    data: {
      orgId: session.orgId,
      userId: data.userId || session.userId,
      kind: data.kind,
      subject: data.subject,
      dueAt,
      leadId,
      listingId,
    },
  });

  revalidatePath("/agenda");
  return { ok: true, message: "Actividad agendada." };
}

/** Marca una actividad como hecha. Solo si es de la organizacion de la sesion. */
export async function markActivityDoneAction(
  _prev: AgendaState,
  formData: FormData,
): Promise<AgendaState> {
  const session = await requireRole(...SALES_ROLES);

  const activityId = String(formData.get("activityId") ?? "");
  if (!activityId) return { error: "Falta la actividad." };

  const activity = await findOrgActivity(session.orgId, activityId);
  if (!activity) return { error: "No existe la actividad." };

  await db.activity.update({ where: { id: activityId }, data: { doneAt: new Date() } });

  revalidateActivity(activity);
  return { ok: true, message: "Marcada como hecha." };
}

/** Vuelve una actividad a pendiente: se marco como hecha por error. */
export async function undoActivityDoneAction(
  _prev: AgendaState,
  formData: FormData,
): Promise<AgendaState> {
  const session = await requireRole(...SALES_ROLES);

  const activityId = String(formData.get("activityId") ?? "");
  if (!activityId) return { error: "Falta la actividad." };

  const activity = await findOrgActivity(session.orgId, activityId);
  if (!activity) return { error: "No existe la actividad." };

  await db.activity.update({ where: { id: activityId }, data: { doneAt: null } });

  revalidateActivity(activity);
  return { ok: true, message: "Volvio a pendiente." };
}

const activityEditSchema = activitySchema
  .omit({ linkTarget: true })
  .extend({
    activityId: z.string().min(1),
    // Las notas de la actividad (`Activity.body`): el detalle que no entra en
    // el asunto, como la direccion de la visita.
    body: z.string().trim().max(4000).optional(),
  });

/**
 * Edicion de una actividad: asunto, notas, fecha y hora, responsable y tipo.
 *
 * Cambiar la fecha y hora ES reprogramar: una visita que se pasa al jueves se
 * corrige aca. El vinculo (prospecto o publicacion) no se toca: se elige al
 * crearla y mover una actividad de prospecto le cambiaria la bitacora a dos
 * fichas a la vez.
 */
export async function updateActivityAction(
  _prev: AgendaState,
  formData: FormData,
): Promise<AgendaState> {
  const session = await requireRole(...SALES_ROLES);

  const raw: Record<string, unknown> = {};
  for (const [k, v] of formData.entries()) if (typeof v === "string") raw[k] = v;

  const parsed = activityEditSchema.safeParse(raw);
  if (!parsed.success) {
    return { error: "Revisa los campos marcados.", fieldErrors: fieldErrorsOf(parsed.error) };
  }
  const data = parsed.data;

  const activity = await findOrgActivity(session.orgId, data.activityId);
  if (!activity) return { error: "No existe la actividad." };

  const dueAt = fromArgDateTimeLocal(data.dueAt);
  if (!dueAt) {
    return { error: "La fecha no es valida.", fieldErrors: { dueAt: "Fecha invalida." } };
  }

  // El responsable viene de un <select> del formulario: puede ser el id de un
  // usuario de otra inmobiliaria.
  if (await findForeignRef(session.orgId, { userId: data.userId })) {
    return { error: "El responsable elegido no existe." };
  }

  await db.activity.update({
    where: { id: activity.id },
    data: {
      kind: data.kind,
      subject: data.subject,
      body: data.body || null,
      dueAt,
      userId: data.userId || session.userId,
    },
  });

  revalidateActivity(activity);
  return { ok: true, message: "Actividad actualizada." };
}

/** Dias que se puede postergar de un click, desde la lista. */
const POSTPONE_DAYS = [1, 7] as const;

/**
 * Reprogramacion rapida: corre la actividad N dias manteniendo la hora.
 *
 * Es el caso mas comun ("esto lo veo la semana que viene") y no justifica
 * abrir el formulario de edicion. Suma milisegundos sobre el instante
 * original (no sobre hoy): la hora de Argentina queda igual porque el pais no
 * tiene horario de verano, y una actividad vencida se corre desde la fecha que
 * tenia, no desde hoy. Para mover a una fecha puntual esta Editar.
 */
export async function postponeActivityAction(
  _prev: AgendaState,
  formData: FormData,
): Promise<AgendaState> {
  const session = await requireRole(...SALES_ROLES);

  const activityId = String(formData.get("activityId") ?? "");
  const days = Number(formData.get("days") ?? 0);
  if (!activityId) return { error: "Falta la actividad." };
  if (!(POSTPONE_DAYS as readonly number[]).includes(days)) {
    return { error: "Solo se puede postergar 1 o 7 dias." };
  }

  const activity = await findOrgActivity(session.orgId, activityId);
  if (!activity) return { error: "No existe la actividad." };
  if (!activity.dueAt) return { error: "Esta actividad no tiene fecha para mover." };

  await db.activity.update({
    where: { id: activity.id },
    data: { dueAt: new Date(activity.dueAt.getTime() + days * 86_400_000) },
  });

  revalidateActivity(activity);
  return { ok: true, message: `Corrida ${days} ${days === 1 ? "dia" : "dias"}.` };
}

/**
 * Elimina una actividad pendiente. Las que ya figuran como hechas son historia
 * y se rechazan: ver `activityDeleteBlock`.
 */
export async function deleteActivityAction(
  _prev: AgendaState,
  formData: FormData,
): Promise<AgendaState> {
  const session = await requireRole(...SALES_ROLES);

  const activityId = String(formData.get("activityId") ?? "");
  if (!activityId) return { error: "Falta la actividad." };

  const activity = await findOrgActivity(session.orgId, activityId);
  if (!activity) return { error: "No existe la actividad." };

  const block = activityDeleteBlock(activity);
  if (block) return { error: block };

  await db.activity.delete({ where: { id: activity.id } });

  revalidateActivity(activity);
  return { ok: true, message: "Actividad eliminada." };
}
