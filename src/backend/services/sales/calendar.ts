import { createHmac, timingSafeEqual } from "node:crypto";
import { db } from "@/backend/database/db";
import { ACTIVITY_KIND_LABELS, type ActivityKind } from "@/shared/domain/enums";

/**
 * AGENDA EN EL CALENDARIO DEL AGENTE (Google Calendar, Outlook, iPhone)
 *
 * Un calendario se suscribe a una URL y la consulta cada tanto, sin cookies.
 * Por eso la URL lleva su propia credencial: el id del usuario firmado con
 * AUTH_SECRET. La firma incluye la ultima revocacion de sesiones, asi que
 * desactivar al agente o restablecerle la contrasena invalida el link.
 */

function sign(userId: string, revokedAt: Date | null): string {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 32) throw new Error("AUTH_SECRET falta o es demasiado corto.");
  return createHmac("sha256", secret)
    .update(`calendar:${userId}:${revokedAt?.getTime() ?? 0}`)
    .digest("base64url")
    .slice(0, 32);
}

export function calendarToken(userId: string, revokedAt: Date | null): string {
  return `${userId}.${sign(userId, revokedAt)}`;
}

/** Usuario del token, si la firma es valida y sigue habilitado. */
export async function userForCalendarToken(token: string) {
  const [userId, signature] = token.split(".");
  if (!userId || !signature) return null;
  const user = await db.user.findUnique({
    where: { id: userId },
    select: { id: true, orgId: true, role: true, isActive: true, sessionsRevokedAt: true },
  });
  if (!user?.isActive || user.role === "TENANT" || user.role === "LANDLORD") return null;
  const expected = Buffer.from(sign(user.id, user.sessionsRevokedAt));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  return user;
}

// --- iCalendar (RFC 5545) ----------------------------------------------------

export interface CalendarEvent {
  uid: string;
  start: Date;
  minutes: number;
  summary: string;
  description?: string;
  url?: string;
}

/** Escapa texto: barra, coma, punto y coma y saltos de linea. */
export function icsText(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

/** Lineas de hasta 75 octetos; las siguientes empiezan con un espacio. */
function fold(line: string): string {
  const out: string[] = [];
  let rest = line;
  while (Buffer.byteLength(rest) > 75) {
    let cut = 75;
    while (Buffer.byteLength(rest.slice(0, cut)) > 75) cut--;
    out.push(rest.slice(0, cut));
    rest = ` ${rest.slice(cut)}`;
  }
  out.push(rest);
  return out.join("\r\n");
}

const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

export function buildIcs(name: string, events: readonly CalendarEvent[], now: Date): string {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Renta//Agenda//ES",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${icsText(name)}`,
    "X-PUBLISHED-TTL:PT1H",
  ];
  for (const e of events) {
    lines.push(
      "BEGIN:VEVENT",
      `UID:${e.uid}@renta`,
      `DTSTAMP:${stamp(now)}`,
      `DTSTART:${stamp(e.start)}`,
      `DTEND:${stamp(new Date(e.start.getTime() + e.minutes * 60_000))}`,
      `SUMMARY:${icsText(e.summary)}`,
      ...(e.description ? [`DESCRIPTION:${icsText(e.description)}`] : []),
      ...(e.url ? [`URL:${e.url}`] : []),
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}

/** Pendientes del agente, de un mes atras a cuatro adelante. */
export async function agendaEvents(orgId: string, userId: string, baseUrl: string, now: Date) {
  const activities = await db.activity.findMany({
    where: {
      orgId,
      userId,
      doneAt: null,
      dueAt: { gte: new Date(now.getTime() - 30 * 86_400_000), lte: new Date(now.getTime() + 120 * 86_400_000) },
    },
    orderBy: { dueAt: "asc" },
    take: 500,
    select: {
      id: true,
      kind: true,
      subject: true,
      body: true,
      dueAt: true,
      lead: { select: { fullName: true, phone: true } },
      listing: { select: { code: true, title: true } },
    },
  });
  return activities.map((a) => ({
    uid: a.id,
    start: a.dueAt!,
    minutes: a.kind === "VISIT" || a.kind === "MEETING" ? 60 : 30,
    summary: [
      ACTIVITY_KIND_LABELS[a.kind as ActivityKind] ?? a.kind,
      a.subject,
      a.lead?.fullName,
    ]
      .filter(Boolean)
      .join(" · "),
    description: [
      a.body,
      a.lead?.phone ? `Tel: ${a.lead.phone}` : null,
      a.listing ? `Propiedad: ${a.listing.code} ${a.listing.title}` : null,
    ]
      .filter(Boolean)
      .join("\n"),
    url: `${baseUrl}/agenda`,
  }));
}
