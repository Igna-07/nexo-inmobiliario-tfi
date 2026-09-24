"use server";

import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/auth";
import { db } from "@/lib/db";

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
