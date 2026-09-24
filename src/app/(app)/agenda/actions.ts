"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { findForeignRef } from "@/lib/services/org-refs";
import { requireRole } from "@/lib/auth";
import { SALES_ROLES } from "@/lib/domain/enums";
import { db } from "@/lib/db";
import { fromArgDateTimeLocal } from "@/lib/services/agenda";
import { ACTIVITY_KINDS } from "@/lib/domain/enums";

export interface AgendaState {
  ok?: boolean;
  error?: string;
  message?: string;
  fieldErrors?: Record<string, string>;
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
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0] ?? "_");
      if (!fieldErrors[key]) fieldErrors[key] = issue.message;
    }
    return { error: "Revisa los campos marcados.", fieldErrors };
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

  const activity = await db.activity.findFirst({
    where: { id: activityId, orgId: session.orgId },
    select: { id: true },
  });
  if (!activity) return { error: "No existe la actividad." };

  await db.activity.update({ where: { id: activityId }, data: { doneAt: new Date() } });

  revalidatePath("/agenda");
  return { ok: true, message: "Marcada como hecha." };
}
