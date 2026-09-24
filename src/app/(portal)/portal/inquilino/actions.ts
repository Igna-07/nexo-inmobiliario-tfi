"use server";

import { appUrl } from "@/lib/app-url";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/auth";
import { db } from "@/lib/db";
import { getLeaseBalance } from "@/lib/services/collections";
import { tenantOwnsLease } from "@/lib/services/portal";
import { openTenantRequest } from "@/lib/services/maintenance";
import { revalidatePath } from "next/cache";
import { findIntegration, type MercadoPagoConfig, type MercadoPagoSecrets } from "@/lib/integrations/registry";
import { createPaymentLink } from "@/lib/integrations/mercadopago";

/**
 * Pago online del saldo (ROADMAP 4.4, deuda D20).
 *
 * El importe lo calcula el servidor con el mismo motor que muestra el saldo
 * (decision 54): el inquilino no elige cuanto pagar ni puede tocar el monto.
 * El contrato se verifica contra la sesion (decision 53).
 */
export async function payOnlineAction(formData: FormData): Promise<void> {
  const session = await requireRole("TENANT");
  const leaseId = String(formData.get("leaseId") ?? "");
  if (!session.contactId || !(await tenantOwnsLease(session.orgId, session.contactId, leaseId))) {
    throw new Error("Contrato inexistente.");
  }

  const mp = await findIntegration<MercadoPagoConfig, MercadoPagoSecrets>(session.orgId, "MERCADOPAGO");
  if (!mp) throw new Error("El pago online no esta habilitado.");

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

  const link = await createPaymentLink(mp.secrets, {
    leaseId,
    amountCents: totalCents,
    title: `Alquiler ${lease.unit.property.name} ${lease.unit.label} (${lease.number})`,
    payerEmail: session.email || null,
    baseUrl,
    orgSlug: org.slug,
  });

  redirect(link.initPoint);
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
