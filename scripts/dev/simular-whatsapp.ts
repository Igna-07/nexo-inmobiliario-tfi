import "dotenv/config";
import { db } from "@/backend/database/db";
import { handleInboundMessage } from "@/backend/services/messaging/bot";

/**
 * Simula un mensaje entrante de WhatsApp, como si llegara por el webhook de
 * Meta. Solo para desarrollo: sirve para ver la bandeja actualizarse en vivo.
 *
 *   npx tsx scripts/dev/simular-whatsapp.ts 5491155502211 "Hola, sigue disponible?" ["Nombre"]
 *
 * Sin WhatsApp configurado, la respuesta automatica del bot no sale (queda
 * registrada igual); los mensajes del cliente entran normalmente.
 */
async function main() {
  const [from, text, profileName] = process.argv.slice(2);
  if (!from || !text) throw new Error('Uso: simular-whatsapp.ts <telefono> "<texto>" ["Nombre"]');

  const org = await db.organization.findFirst({ where: { slug: process.env.ORG_SLUG ?? "renta-propiedades" } });
  if (!org) throw new Error("No existe la organizacion.");

  const result = await handleInboundMessage({
    orgId: org.id,
    from,
    text,
    profileName,
    providerId: `sim-${Date.now()}`,
  });
  console.log(result.skippedReason ?? (result.escalated ? `Derivada: ${result.escalationReason}` : "Procesado"));
}

main().then(() => process.exit(0)).catch((e) => { console.error(e.message); process.exit(1); });
