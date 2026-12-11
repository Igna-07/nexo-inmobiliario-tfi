import { db } from "@/backend/database/db";

/**
 * Reglas de automatizacion con las que arranca una inmobiliaria nueva.
 *
 * El producto promete que el 80-90% de la operacion corre sola. Si al crear una
 * cuenta hubiera que configurar diez reglas a mano, esa promesa no se cumple el
 * primer dia. Estas son las que cubren el ciclo completo del alquiler y se
 * pueden editar o apagar despues.
 *
 * SOBRE LAS PLANTILLAS: los nombres (`aviso_vencimiento_proximo`, etc.) tienen
 * que existir y estar APROBADAS en el WhatsApp Manager de cada inmobiliaria.
 * Meta no permite crearlas por API sin permisos especiales, asi que el alta
 * incluye un paso donde la inmobiliaria las copia. Todas van en categoria
 * UTILITY, que es la barata: un aviso de vencimiento se refiere a una
 * transaccion en curso y califica legitimamente como tal. Clasificarlas como
 * MARKETING "por las dudas" multiplicaria el costo sin necesidad.
 */

export interface DefaultRule {
  name: string;
  event: string;
  offsetDays: number;
  repeatEveryDays: number;
  maxRepeats: number;
  channel: string;
  audience: string;
  templateName: string;
  bodyTemplate: string;
  /** Texto sugerido de la plantilla, para que la inmobiliaria la de de alta. */
  metaTemplateBody: string;
  isActive: boolean;
}

export const DEFAULT_RULES: DefaultRule[] = [
  {
    name: "Aviso 5 dias antes del vencimiento",
    event: "RENT_DUE_SOON",
    offsetDays: -5,
    repeatEveryDays: 0,
    maxRepeats: 1,
    channel: "WHATSAPP",
    audience: "TENANT",
    templateName: "aviso_vencimiento_proximo",
    bodyTemplate:
      "Hola {{nombre}}, te recordamos que el {{vencimiento}} vence la cuota de {{periodo}} " +
      "de {{propiedad}} por {{importe}}. Cualquier duda escribinos por aca.",
    metaTemplateBody:
      "Hola {{1}}, te recordamos que el {{5}} vence la cuota de {{3}} de {{2}} por {{4}}. " +
      "Cualquier duda escribinos por aca.",
    isActive: true,
  },
  {
    name: "Aviso el dia del vencimiento",
    event: "RENT_DUE_SOON",
    offsetDays: 0,
    repeatEveryDays: 0,
    maxRepeats: 1,
    channel: "WHATSAPP",
    audience: "TENANT",
    templateName: "aviso_vencimiento_hoy",
    bodyTemplate:
      "Hola {{nombre}}, hoy vence la cuota de {{periodo}} de {{propiedad}} por {{importe}}.",
    metaTemplateBody:
      "Hola {{1}}, hoy vence la cuota de {{3}} de {{2}} por {{4}}.",
    isActive: true,
  },
  {
    /**
     * Primer recordatorio de mora al tercer dia, no al primero: entre la
     * transferencia y la acreditacion pueden pasar dos dias habiles, y reclamarle
     * a alguien que ya pago es la forma mas rapida de perder un inquilino bueno.
     */
    name: "Recordatorio de mora (cada 7 dias, hasta 3 veces)",
    event: "RENT_OVERDUE",
    offsetDays: 3,
    repeatEveryDays: 7,
    maxRepeats: 3,
    channel: "WHATSAPP",
    audience: "TENANT",
    templateName: "aviso_cuota_vencida",
    bodyTemplate:
      "Hola {{nombre}}, la cuota de {{periodo}} de {{propiedad}} vencio el {{vencimiento}} " +
      "y figura un saldo de {{importe}}. Si ya la pagaste, avisanos por aca y lo verificamos.",
    metaTemplateBody:
      "Hola {{1}}, la cuota de {{3}} de {{2}} vencio el {{5}} y figura un saldo de {{4}}. " +
      "Si ya la pagaste, avisanos por aca y lo verificamos.",
    isActive: true,
  },
  {
    name: "Aviso interno de ajuste pendiente",
    event: "ADJUSTMENT_DUE",
    offsetDays: -7,
    repeatEveryDays: 0,
    maxRepeats: 1,
    channel: "IN_APP",
    audience: "STAFF",
    templateName: "",
    bodyTemplate:
      "El contrato {{contrato}} ({{propiedad}}) tiene ajuste por {{indice}} el {{fecha}}. " +
      "Alquiler vigente: {{alquilerActual}}.",
    metaTemplateBody: "",
    isActive: true,
  },
  {
    /**
     * Noventa dias: es el plazo en que todavia se puede renovar sin apuro o
     * empezar a publicar la unidad si el inquilino no sigue.
     */
    name: "Aviso de contrato por vencer (90 dias)",
    event: "LEASE_EXPIRING",
    offsetDays: -90,
    repeatEveryDays: 0,
    maxRepeats: 1,
    channel: "IN_APP",
    audience: "STAFF",
    templateName: "",
    bodyTemplate:
      "El contrato {{contrato}} ({{propiedad}}) vence el {{vencimiento}}. " +
      "Conviene definir si se renueva o se publica la unidad.",
    metaTemplateBody: "",
    isActive: true,
  },
  {
    name: "Confirmacion de cobro al inquilino",
    event: "PAYMENT_RECEIVED",
    offsetDays: 0,
    repeatEveryDays: 0,
    maxRepeats: 1,
    channel: "WHATSAPP",
    audience: "TENANT",
    templateName: "confirmacion_de_pago",
    bodyTemplate:
      "Hola {{nombre}}, recibimos tu pago de {{importe}}. Recibo {{recibo}}. Gracias!",
    metaTemplateBody:
      "Hola {{1}}, recibimos tu pago de {{4}}. Recibo {{6}}. Gracias!",
    isActive: false, // se activa cuando la plantilla este aprobada
  },
  {
    name: "Aviso de liquidacion al propietario",
    event: "SETTLEMENT_ISSUED",
    offsetDays: 0,
    repeatEveryDays: 0,
    maxRepeats: 1,
    channel: "WHATSAPP",
    audience: "OWNER",
    templateName: "aviso_liquidacion",
    bodyTemplate:
      "Hola {{nombre}}, ya esta la liquidacion de {{periodo}}. Neto a transferir: {{importe}}.",
    metaTemplateBody:
      "Hola {{1}}, ya esta la liquidacion de {{3}}. Neto a transferir: {{4}}.",
    isActive: false,
  },
];

/**
 * Crea las reglas por defecto de una organizacion.
 * Idempotente: si ya existe una regla con el mismo nombre, no la duplica.
 */
export async function seedDefaultRules(orgId: string): Promise<number> {
  const existing = await db.automationRule.findMany({
    where: { orgId },
    select: { name: true },
  });
  const known = new Set(existing.map((r) => r.name));

  let created = 0;

  for (const rule of DEFAULT_RULES) {
    if (known.has(rule.name)) continue;

    await db.automationRule.create({
      data: {
        orgId,
        name: rule.name,
        event: rule.event,
        offsetDays: rule.offsetDays,
        repeatEveryDays: rule.repeatEveryDays,
        maxRepeats: rule.maxRepeats,
        channel: rule.channel,
        audience: rule.audience,
        templateName: rule.templateName || null,
        bodyTemplate: rule.bodyTemplate,
        isActive: rule.isActive,
        sendAfterHour: 9,
        sendBeforeHour: 20,
        sendOnWeekends: false,
      },
    });
    created++;
  }

  return created;
}
