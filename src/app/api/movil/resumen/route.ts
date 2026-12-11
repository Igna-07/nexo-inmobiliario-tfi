import { NextResponse } from "next/server";
import { getBearerSession } from "@/backend/auth/auth";
import { getTenantPortal } from "@/backend/services/rentals/portal";

/**
 * Todo lo que ve el inquilino en la app: contrato, saldo, cuotas, pagos y
 * reclamos. Sale del MISMO servicio que el portal web, asi la app y la web
 * nunca muestran dos saldos distintos.
 */
export async function GET(req: Request) {
  const session = await getBearerSession(req);
  if (!session) return NextResponse.json({ error: "Sesion vencida." }, { status: 401 });
  if (session.role !== "TENANT" || !session.contactId) {
    return NextResponse.json({ error: "Solo para inquilinos." }, { status: 403 });
  }

  const data = await getTenantPortal(session.orgId, session.contactId);
  if (!data) return NextResponse.json({ error: "Sin datos." }, { status: 404 });
  return NextResponse.json(data);
}
