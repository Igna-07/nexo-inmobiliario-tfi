import { getSession } from "@/lib/auth";
import { isStaffRole } from "@/lib/domain/enums";
import { globalSearch } from "@/lib/services/search";

/** Busqueda global del panel. Solo personal: el portal no busca en la cartera. */
export async function GET(request: Request) {
  const session = await getSession();
  if (!session || !isStaffRole(session.role)) {
    return Response.json({ error: "No autorizado." }, { status: 401 });
  }
  const q = new URL(request.url).searchParams.get("q") ?? "";
  return Response.json({ hits: await globalSearch(session.orgId, q) });
}
