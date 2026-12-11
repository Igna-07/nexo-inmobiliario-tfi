import { NextResponse } from "next/server";
import { loginWithPin } from "@/backend/auth/auth";
import { clientIp } from "@/backend/auth/rate-limit";

/**
 * Ingreso de la app movil de inquilinos: documento + PIN, igual que la web.
 * Mismos limites de intentos (viven en `loginWithPin`); la diferencia es que
 * devuelve el token en el cuerpo en vez de dejarlo en una cookie.
 */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { document?: unknown; pin?: unknown } | null;
  const document = typeof body?.document === "string" ? body.document : "";
  const pin = typeof body?.pin === "string" ? body.pin : "";
  if (!document.trim() || !pin.trim()) {
    return NextResponse.json({ error: "Completa tu documento y tu PIN." }, { status: 400 });
  }

  const result = await loginWithPin(document, pin, clientIp(req.headers), { cookie: false });
  if (!result.ok || !result.token || !result.session) {
    return NextResponse.json({ error: result.error ?? "No se pudo ingresar." }, { status: 401 });
  }
  // La app es solo para inquilinos: un propietario usa el portal web.
  if (result.session.role !== "TENANT") {
    return NextResponse.json({ error: "La app es para inquilinos. Ingresa desde la web." }, { status: 403 });
  }

  return NextResponse.json({
    token: result.token,
    fullName: result.session.fullName,
    mustChangePin: result.mustChangePin ?? false,
  });
}
