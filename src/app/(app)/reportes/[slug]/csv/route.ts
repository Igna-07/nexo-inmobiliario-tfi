import { getSession } from "@/backend/auth/auth";
import { FINANCE_ROLES } from "@/shared/domain/enums";
import { today } from "@/shared/utils/dates";
import {
  comercialToCsv,
  flujoDeCajaToCsv,
  getComercial,
  getFlujoDeCaja,
  getMorosidad,
  getRentRoll,
  getRentabilidadPorUnidad,
  morosidadToCsv,
  parseDateRange,
  rentRollToCsv,
  rentabilidadPorUnidadToCsv,
  toCsv,
} from "@/backend/services/reports/reports";

/**
 * Exportacion CSV de reportes.
 *
 * Un route handler no pasa por el layout de (app) (los layouts solo envuelven
 * paginas, no route handlers), asi que la sesion de staff se verifica aca a
 * mano: sin sesion o con un rol de portal (TENANT/LANDLORD), 401. Cada
 * reporte llama a LA MISMA funcion de servicio que usa la pantalla, para que
 * el CSV nunca diga un numero distinto del que se ve en pantalla.
 */

const SLUGS = [
  "rent-roll",
  "morosidad",
  "flujo-de-caja",
  "rentabilidad-por-unidad",
  "comercial",
] as const;
type Slug = (typeof SLUGS)[number];

function isSlug(value: string): value is Slug {
  return (SLUGS as readonly string[]).includes(value);
}

function filenameDate(): string {
  const d = today();
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}

export async function GET(
  request: Request,
  ctx: RouteContext<"/reportes/[slug]/csv">,
) {
  const session = await getSession();
  // Mismos roles que la pantalla de reportes (el layout no cubre las rutas de API).
  if (!session || !FINANCE_ROLES.includes(session.role)) {
    return new Response("No autorizado.", { status: 401 });
  }

  const { slug } = await ctx.params;
  if (!isSlug(slug)) {
    return new Response("Reporte inexistente.", { status: 404 });
  }

  const url = new URL(request.url);
  const desde = url.searchParams.get("desde") ?? undefined;
  const hasta = url.searchParams.get("hasta") ?? undefined;

  let csv: { headers: string[]; rows: (string | number)[][] };

  if (slug === "rent-roll") {
    csv = rentRollToCsv(await getRentRoll(session.orgId));
  } else if (slug === "morosidad") {
    csv = morosidadToCsv(await getMorosidad(session.orgId));
  } else if (slug === "flujo-de-caja") {
    const meses = Number(url.searchParams.get("meses") ?? "12");
    const months = [6, 12, 24].includes(meses) ? meses : 12;
    csv = flujoDeCajaToCsv(await getFlujoDeCaja(session.orgId, months));
  } else if (slug === "rentabilidad-por-unidad") {
    const { from, to } = parseDateRange({ desde, hasta });
    csv = rentabilidadPorUnidadToCsv(await getRentabilidadPorUnidad(session.orgId, from, to));
  } else {
    const { from, to } = parseDateRange({ desde, hasta });
    csv = comercialToCsv(await getComercial(session.orgId, from, to));
  }

  const body = toCsv(csv.headers, csv.rows);

  return new Response(body, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${slug}-${filenameDate()}.csv"`,
    },
  });
}
