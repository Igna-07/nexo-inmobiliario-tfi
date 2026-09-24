import { getSession } from "@/lib/auth";
import { isStaffRole } from "@/lib/domain/enums";
import { inboxVersion } from "@/lib/services/inbox";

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
