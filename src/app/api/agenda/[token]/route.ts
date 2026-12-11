import { agendaEvents, buildIcs, userForCalendarToken } from "@/backend/services/sales/calendar";

/**
 * Agenda del agente en formato iCalendar, para suscribirse desde Google
 * Calendar, Outlook o el iPhone. La credencial es el token firmado de la URL.
 */
export async function GET(request: Request, ctx: RouteContext<"/api/agenda/[token]">) {
  const { token } = await ctx.params;
  const user = await userForCalendarToken(token.replace(/\.ics$/, ""));
  if (!user) return new Response("No encontrado.", { status: 404 });

  const baseUrl = process.env.APP_URL ?? new URL(request.url).origin;
  const now = new Date();
  const events = await agendaEvents(user.orgId, user.id, baseUrl, now);
  return new Response(buildIcs("Renta · Mi agenda", events, now), {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Cache-Control": "private, max-age=300",
    },
  });
}
