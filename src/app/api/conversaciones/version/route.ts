import { getSession } from "@/backend/auth/auth";
import { isStaffRole } from "@/shared/domain/enums";
import { inboxVersion } from "@/backend/services/messaging/inbox";

/** Huella de la bandeja de WhatsApp: la pantalla se redibuja solo si cambio. */
export async function GET() {
  const session = await getSession();
  if (!session || !isStaffRole(session.role)) {
    return Response.json({ error: "No autorizado." }, { status: 401 });
  }
  return Response.json(
    { v: await inboxVersion(session.orgId) },
    { headers: { "Cache-Control": "no-store" } },
  );
}
