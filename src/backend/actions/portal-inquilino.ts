"use server";

import { appUrl } from "@/backend/utils/app-url";
import { redirect } from "next/navigation";
import { requireRole } from "@/backend/auth/auth";
import { db } from "@/backend/database/db";
import { getLeaseBalance } from "@/backend/services/finance/collections";
import { tenantOwnsLease } from "@/backend/services/rentals/portal";
import { openTenantRequest } from "@/backend/services/properties/maintenance";
import { revalidatePath } from "next/cache";
import { findIntegration, type MercadoPagoConfig, type MercadoPagoSecrets } from "@/backend/integrations/registry";
import { createPaymentLink } from "@/backend/integrations/mercadopago";

export interface PayState {
  error?: string;
}

/**
 * Pago online del saldo (ROADMAP 4.4, deuda D20).
 *
 * El importe lo calcula el servidor con el mismo motor que muestra el saldo
 * (decision 54): el inquilino no elige cuanto pagar ni puede tocar el monto.
 * El contrato se verifica contra la sesion (decision 53).
 *
 * Devuelve `{ error }` en vez de tirar: un error de Mercado Pago no puede
 * dejar al inquilino en una pantalla de crash sin saber si pago o no.
 */
export async function payOnlineAction(
  _prev: PayState,
  formData: FormData,
): Promise<PayState> {
  const session = await requireRole("TENANT");
  const leaseId = String(formData.get("leaseId") ?? "");
  if (!session.contactId || !(await tenantOwnsLease(session.orgId, session.contactId, leaseId))) {
    return { error: "Contrato inexistente." };
  }

  const mp = await findIntegration<MercadoPagoConfig, MercadoPagoSecrets>(session.orgId, "MERCADOPAGO");
  if (!mp) return { error: "El pago online no esta habilitado." };

  const { totalCents } = await getLeaseBalance(leaseId);
  if (totalCents <= 0) redirect("/portal/inquilino");

  const [lease, org] = await Promise.all([
    db.lease.findUniqueOrThrow({
      where: { id: leaseId },
      select: { number: true, unit: { select: { label: true, property: { select: { name: true } } } } },
    }),
    db.organization.findUniqueOrThrow({ where: { id: session.orgId }, select: { slug: true } }),
  ]);

  const baseUrl = await appUrl();

  let initPoint: string;
  try {
    const link = await createPaymentLink(mp.secrets, {
      leaseId,
      amountCents: totalCents,
      title: `Alquiler ${lease.unit.property.name} ${lease.unit.label} (${lease.number})`,
      payerEmail: session.email || null,
      baseUrl,
      orgSlug: org.slug,
    });
    initPoint = link.initPoint;
  } catch {
    return {
      error:
        "No pudimos abrir el pago con Mercado Pago. Proba de nuevo en un rato, o escribinos y lo arreglamos.",
    };
  }

  // Fuera del try: `redirect` corta el flujo tirando, y un catch se lo comeria.
  redirect(initPoint);
}

export interface RequestState {
  ok?: boolean;
  error?: string;
  message?: string;
}

/**
 * Reclamo desde el portal (deuda D20): lo mismo que por WhatsApp, sin tener
 * que escribirle al bot. El contrato se verifica contra la sesion.
 *
 * Tope de cinco reclamos por dia por inquilino: un formulario publico sin
 * limite es una invitacion a llenar la bandeja de mantenimiento.
 */
export async function openRequestAction(
  _prev: RequestState,
  formData: FormData,
): Promise<RequestState> {
  const session = await requireRole("TENANT");
  const leaseId = String(formData.get("leaseId") ?? "");
  const title = String(formData.get("title") ?? "").trim();
  const description = String(formData.get("description") ?? "").trim();
  const priority = String(formData.get("priority") ?? "MEDIUM");

  if (!session.contactId || !(await tenantOwnsLease(session.orgId, session.contactId, leaseId))) {
    return { error: "Contrato inexistente." };
  }
  if (title.length < 3) return { error: "Contanos en pocas palabras que paso." };
  if (description.length > 2000) return { error: "La descripcion es demasiado larga." };

  const recent = await db.maintenanceRequest.count({
    where: {
      orgId: session.orgId,
      reporterContactId: session.contactId,
      createdAt: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) },
    },
  });
  if (recent >= 5) {
    return { error: "Ya cargaste varios reclamos hoy. Si es urgente, llamanos." };
  }

  const lease = await db.lease.findUniqueOrThrow({
    where: { id: leaseId },
    select: { unitId: true, unit: { select: { propertyId: true } } },
  });
  const request = await openTenantRequest({
    orgId: session.orgId,
    lease: { unitId: lease.unitId, propertyId: lease.unit.propertyId },
    contactId: session.contactId,
    title,
    description,
    priority,
    channelNote: "Reportado desde el portal del inquilino",
  });

  revalidatePath("/portal/inquilino");
  return {
    ok: true,
    message:
      request.priority === "EMERGENCY"
        ? `Reclamo ${request.number} registrado como emergencia. Ya le avisamos al equipo.`
        : `Reclamo ${request.number} registrado. Vas a ver aca en que queda.`,
  };
}
