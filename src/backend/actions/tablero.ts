"use server";

import { revalidatePath } from "next/cache";
import { requireStaff } from "@/backend/auth/auth";
import { db } from "@/backend/database/db";

/** Marca como atendido un aviso del tablero (una derivacion del bot, una emergencia). */
export async function dismissNotificationAction(formData: FormData): Promise<void> {
  const session = await requireStaff();
  const id = String(formData.get("id") ?? "");
  await db.notification.updateMany({
    where: { id, orgId: session.orgId, readAt: null },
    data: { readAt: new Date() },
  });
  revalidatePath("/tablero");
}
