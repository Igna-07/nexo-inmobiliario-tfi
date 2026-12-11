import { NextResponse } from "next/server";
import { db } from "@/backend/database/db";
import { findIntegration, type MercadoPagoConfig, type MercadoPagoSecrets } from "@/backend/integrations/registry";
import { getPayment, leaseIdFromReference, verifyWebhookSignature } from "@/backend/integrations/mercadopago";
import { registerPayment } from "@/backend/services/finance/collections";
import { startOfDayUTC } from "@/shared/utils/dates";

/**
 * Webhook de Mercado Pago: registra como cobro cada pago aprobado de un link
 * generado desde el portal del inquilino.
 *
 * La URL lleva el slug de la inmobiliaria porque cada una tiene su propia
 * cuenta de Mercado Pago: sin eso no sabriamos con que token consultar.
 *
 * Responde 200 a todo lo que no es un pago nuestro (otros eventos, pagos
 * pendientes, referencias ajenas): Mercado Pago reintenta ante cualquier otra
 * respuesta y no tiene sentido que reintente algo que nunca vamos a procesar.
 * Solo devuelve error cuando reintentar puede servir (la API no respondio).
 */
export async function POST(
  request: Request,
  ctx: RouteContext<"/api/webhooks/mercadopago/[orgSlug]">,
) {
  const { orgSlug } = await ctx.params;
  const org = await db.organization.findUnique({ where: { slug: orgSlug }, select: { id: true } });
  if (!org) return NextResponse.json({ error: "Organizacion inexistente." }, { status: 404 });

  const mp = await findIntegration<MercadoPagoConfig, MercadoPagoSecrets>(org.id, "MERCADOPAGO");
  if (!mp) return NextResponse.json({ error: "Mercado Pago no configurado." }, { status: 404 });

  const url = new URL(request.url);
  const body = (await request.json().catch(() => ({}))) as {
    type?: string;
    data?: { id?: string | number };
  };
  const type = url.searchParams.get("type") ?? body.type ?? null;
  const dataId = url.searchParams.get("data.id") ?? (body.data?.id != null ? String(body.data.id) : null);

  // Con secreto configurado, la firma es obligatoria. Sin secreto igual es
  // seguro, porque el pago se lee de la API y no del cuerpo del webhook.
  if (mp.secrets.webhookSecret) {
    const ok = verifyWebhookSignature({
      xSignature: request.headers.get("x-signature"),
      xRequestId: request.headers.get("x-request-id"),
      dataId,
      secret: mp.secrets.webhookSecret,
    });
    if (!ok) return NextResponse.json({ error: "Firma invalida." }, { status: 401 });
  }

  if (type !== "payment" || !dataId) return NextResponse.json({ ignored: true });

  let payment;
  try {
    payment = await getPayment(mp.secrets, dataId);
  } catch (error) {
    // Error de red o de Mercado Pago: que reintente.
    console.error("Webhook MP:", error);
    return NextResponse.json({ error: "No se pudo consultar el pago." }, { status: 502 });
  }

  if (payment.status !== "approved" || payment.currency !== "ARS") {
    return NextResponse.json({ ignored: true, status: payment.status });
  }

  const leaseId = leaseIdFromReference(payment.externalReference);
  const lease = leaseId
    ? await db.lease.findFirst({
        where: { id: leaseId, orgId: org.id },
        select: { id: true, parties: { where: { role: "TENANT" }, select: { contactId: true }, take: 1 } },
      })
    : null;
  if (!lease) return NextResponse.json({ ignored: true, reason: "referencia ajena" });

  const already = await db.payment.findFirst({
    where: { orgId: org.id, externalId: payment.id },
    select: { id: true },
  });
  if (already) return NextResponse.json({ ok: true, duplicate: true });

  try {
    await registerPayment({
      orgId: org.id,
      leaseId: lease.id,
      amountCents: payment.amountCents,
      paymentDate: startOfDayUTC(payment.approvedAt ?? new Date()),
      method: "MERCADOPAGO",
      reference: `MP ${payment.id}`,
      externalId: payment.id,
      payerId: lease.parties[0]?.contactId ?? null,
      notes: "Pago online desde el portal del inquilino.",
    });
  } catch (error) {
    // Dos webhooks simultaneos del mismo pago: la unicidad de externalId hace
    // fallar al segundo. Si ya quedo registrado, no es un error.
    const exists = await db.payment.count({ where: { orgId: org.id, externalId: payment.id } });
    if (exists) return NextResponse.json({ ok: true, duplicate: true });
    throw error;
  }

  return NextResponse.json({ ok: true });
}
