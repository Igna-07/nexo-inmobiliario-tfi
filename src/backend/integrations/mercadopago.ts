import { createHmac, timingSafeEqual } from "node:crypto";
import { fromUnits, toUnits, type Cents } from "@/shared/utils/money";
import type { MercadoPagoSecrets } from "@/backend/integrations/registry";

/**
 * Mercado Pago: links de pago de cuotas (ROADMAP 4.4).
 *
 * Toda la superficie de Mercado Pago vive aca, igual que la de Meta en
 * whatsapp.ts. Dos reglas:
 *
 * 1. El webhook NO es la fuente de verdad del pago. Solo avisa que algo paso;
 *    el importe, el estado y a que contrato corresponde se leen de la API de
 *    Mercado Pago con el token de la inmobiliaria. Un webhook falsificado
 *    podria decir "aprobado por $1.000.000"; la API no.
 * 2. No hay modo simulado. Un "pagado" falso le cancelaria deuda a un
 *    inquilino que no pago. Sin credenciales, el boton de pago no aparece.
 */

const API = "https://api.mercadopago.com";

/** Referencia externa con la que se ata el pago al contrato. */
export const leaseReference = (leaseId: string) => `lease:${leaseId}`;

export function leaseIdFromReference(ref: string | null | undefined): string | null {
  return ref?.startsWith("lease:") ? ref.slice(6) || null : null;
}

async function mpFetch<T>(token: string, path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      ...init?.headers,
    },
    cache: "no-store",
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Mercado Pago respondio ${res.status}: ${body.slice(0, 200)}`);
  }
  return (await res.json()) as T;
}

/** Crea el link de pago (preferencia de Checkout Pro) por el saldo de un contrato. */
export async function createPaymentLink(
  secrets: MercadoPagoSecrets,
  params: {
    leaseId: string;
    amountCents: Cents;
    title: string;
    payerEmail?: string | null;
    /** URL publica del sistema, para el webhook y las vueltas del checkout. */
    baseUrl: string;
    orgSlug: string;
  },
): Promise<{ id: string; initPoint: string }> {
  const back = `${params.baseUrl}/portal/inquilino`;
  const pref = await mpFetch<{ id: string; init_point: string }>(
    secrets.accessToken,
    "/checkout/preferences",
    {
      method: "POST",
      body: JSON.stringify({
        items: [
          {
            id: params.leaseId,
            title: params.title.slice(0, 250),
            quantity: 1,
            currency_id: "ARS",
            unit_price: toUnits(params.amountCents),
          },
        ],
        payer: params.payerEmail ? { email: params.payerEmail } : undefined,
        external_reference: leaseReference(params.leaseId),
        notification_url: `${params.baseUrl}/api/webhooks/mercadopago/${params.orgSlug}`,
        back_urls: { success: back, pending: back, failure: back },
        auto_return: "approved",
      }),
    },
  );
  return { id: pref.id, initPoint: pref.init_point };
}

export interface MpPayment {
  id: string;
  status: string;
  amountCents: Cents;
  currency: string;
  externalReference: string | null;
  approvedAt: Date | null;
  payerEmail: string | null;
}

/** Lee un pago de la API. Es lo unico en lo que se confia para registrar un cobro. */
export async function getPayment(
  secrets: MercadoPagoSecrets,
  paymentId: string,
): Promise<MpPayment> {
  const p = await mpFetch<{
    id: number | string;
    status: string;
    transaction_amount: number;
    currency_id: string;
    external_reference?: string | null;
    date_approved?: string | null;
    payer?: { email?: string | null } | null;
  }>(secrets.accessToken, `/v1/payments/${encodeURIComponent(paymentId)}`);

  return {
    id: String(p.id),
    status: p.status,
    amountCents: fromUnits(p.transaction_amount),
    currency: p.currency_id,
    externalReference: p.external_reference ?? null,
    approvedAt: p.date_approved ? new Date(p.date_approved) : null,
    payerEmail: p.payer?.email ?? null,
  };
}

/**
 * Valida la firma `x-signature` de un webhook.
 *
 * Manifiesto oficial: `id:<data.id>;request-id:<x-request-id>;ts:<ts>;`, con
 * data.id en minusculas y omitiendo las partes que no vinieron. HMAC-SHA256
 * con el secreto del webhook, comparado en tiempo constante contra `v1`.
 */
export function verifyWebhookSignature(params: {
  xSignature: string | null;
  xRequestId: string | null;
  dataId: string | null;
  secret: string;
}): boolean {
  if (!params.xSignature) return false;

  let ts: string | null = null;
  let v1: string | null = null;
  for (const part of params.xSignature.split(",")) {
    const [k, v] = part.split("=", 2).map((x) => x?.trim());
    if (k === "ts") ts = v ?? null;
    if (k === "v1") v1 = v ?? null;
  }
  if (!ts || !v1) return false;

  const parts: string[] = [];
  if (params.dataId) parts.push(`id:${params.dataId.toLowerCase()}`);
  if (params.xRequestId) parts.push(`request-id:${params.xRequestId}`);
  parts.push(`ts:${ts}`);
  const manifest = `${parts.join(";")};`;

  const expected = createHmac("sha256", params.secret).update(manifest).digest("hex");
  const a = Buffer.from(expected);
  const b = Buffer.from(v1);
  return a.length === b.length && timingSafeEqual(a, b);
}
