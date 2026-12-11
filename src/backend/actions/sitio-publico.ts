"use server";

import { z } from "zod";
import { headers } from "next/headers";
import { db } from "@/backend/database/db";
import { clientIp, hit } from "@/backend/auth/rate-limit";

/**
 * Consulta desde la ficha publica (ROADMAP 5.3).
 *
 * Es el unico formulario del sistema que no exige sesion: lo llena cualquiera
 * que recibio el link por WhatsApp o lo vio en un portal. Por eso:
 *
 * - Todo se valida en el servidor y con topes de largo.
 * - La publicacion se busca por slug + codigo y tiene que estar publica y
 *   activa: no se puede usar para crear prospectos en otra inmobiliaria ni
 *   sobre un aviso pausado.
 * - Hay un campo trampa invisible (`website`) que los bots llenan y las
 *   personas no. Si viene lleno se responde "ok" sin guardar nada, para no
 *   ensenarle al bot que lo detectamos.
 * - Una misma persona que consulta dos veces por el mismo aviso en el dia no
 *   genera un prospecto duplicado: el agente veria dos fichas de la misma
 *   consulta y llamaria dos veces.
 */

export interface InquiryState {
  ok?: boolean;
  error?: string;
  fieldErrors?: Record<string, string>;
}

const inquirySchema = z
  .object({
    orgSlug: z.string().min(1).max(100),
    code: z.string().min(1).max(40),
    fullName: z.string().trim().min(2, "Decinos tu nombre.").max(120),
    phone: z.string().trim().max(40).optional(),
    email: z
      .string()
      .trim()
      .max(160)
      .optional()
      .refine((v) => !v || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), "El email no parece valido."),
    message: z.string().trim().max(1000).optional(),
    website: z.string().optional(),
  })
  .refine((d) => Boolean(d.phone || d.email), {
    message: "Dejanos un telefono o un email para responderte.",
    path: ["phone"],
  });

export async function submitInquiryAction(
  _prev: InquiryState,
  formData: FormData,
): Promise<InquiryState> {
  const raw: Record<string, unknown> = {};
  for (const [k, v] of formData.entries()) if (typeof v === "string") raw[k] = v;

  const parsed = inquirySchema.safeParse(raw);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0] ?? "_");
      if (!fieldErrors[key]) fieldErrors[key] = issue.message;
    }
    return { error: "Revisa los datos marcados.", fieldErrors };
  }
  const data = parsed.data;

  // Campo trampa: un bot lo llena, una persona ni lo ve.
  if (data.website) return { ok: true };

  // Spam: 5 consultas por hora por IP y 300 por dia por inmobiliaria.
  const [byIp, byOrg] = await Promise.all([
    hit(`inquiry:ip:${clientIp(await headers())}`, 5, 3600),
    hit(`inquiry:org:${data.orgSlug}`, 300, 86_400),
  ]);
  if (!byIp.allowed || !byOrg.allowed) {
    return { error: "Recibimos muchas consultas seguidas. Proba de nuevo en un rato o escribinos por WhatsApp." };
  }

  const listing = await db.listing.findFirst({
    where: {
      code: data.code,
      isPublic: true,
      status: { in: ["ACTIVE", "RESERVED"] },
      org: { slug: data.orgSlug },
    },
    select: { id: true, orgId: true, operation: true, currency: true, agentId: true, title: true },
  });
  if (!listing) return { error: "Esta publicacion ya no esta disponible." };

  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const duplicate = await db.lead.findFirst({
    where: {
      orgId: listing.orgId,
      listingId: listing.id,
      createdAt: { gte: since },
      OR: [
        ...(data.phone ? [{ phone: data.phone }] : []),
        ...(data.email ? [{ email: data.email }] : []),
      ],
    },
    select: { id: true },
  });
  if (duplicate) return { ok: true };

  const lead = await db.lead.create({
    data: {
      orgId: listing.orgId,
      fullName: data.fullName,
      phone: data.phone || null,
      email: data.email || null,
      source: "WEB",
      interest: listing.operation === "SALE" ? "BUY" : "RENT",
      status: "NEW",
      listingId: listing.id,
      budgetCurrency: listing.currency,
      // El agente del aviso es el que mejor puede responder la consulta.
      assignedToId: listing.agentId,
      message: data.message || `Consulta por "${listing.title}".`,
    },
  });

  // El agente del aviso se entera en su tablero: una consulta que nadie ve
  // en el dia es un cliente que le escribe a otra inmobiliaria.
  await db.notification.create({
    data: {
      orgId: listing.orgId,
      userId: listing.agentId,
      kind: "SYSTEM",
      title: `Consulta nueva desde el sitio: ${data.fullName}`,
      body: `Por "${listing.title}".`,
      link: `/prospectos/${lead.id}`,
      severity: "WARN",
    },
  });

  return { ok: true };
}
