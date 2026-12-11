import { db } from "@/backend/database/db";

/**
 * Verifica que los ids que llegan de un formulario sean de la organizacion.
 *
 * Una Server Action es un endpoint: cualquiera puede mandarle el id de un
 * contacto, un usuario o una publicacion de OTRA inmobiliaria. Prisma no lo
 * impide porque la clave foranea existe igual. Por eso toda referencia que
 * viene del cliente pasa por aca antes de guardarse.
 *
 * Devuelve el nombre del primer campo invalido, o null si todo esta bien.
 * Los valores vacios se ignoran: son referencias opcionales sin cargar.
 */
export async function findForeignRef(
  orgId: string,
  refs: {
    userId?: string | null;
    contactId?: string | null;
    leadId?: string | null;
    listingId?: string | null;
    unitId?: string | null;
  },
): Promise<keyof typeof refs | null> {
  const checks: [keyof typeof refs, () => Promise<number>][] = [];
  const { userId, contactId, leadId, listingId, unitId } = refs;

  if (userId) checks.push(["userId", () => db.user.count({ where: { id: userId, orgId } })]);
  if (contactId) {
    checks.push(["contactId", () => db.contact.count({ where: { id: contactId, orgId } })]);
  }
  if (leadId) checks.push(["leadId", () => db.lead.count({ where: { id: leadId, orgId } })]);
  if (listingId) {
    checks.push(["listingId", () => db.listing.count({ where: { id: listingId, orgId } })]);
  }
  if (unitId) checks.push(["unitId", () => db.unit.count({ where: { id: unitId, orgId } })]);

  const counts = await Promise.all(checks.map(([, fn]) => fn()));
  const bad = checks.find((_, i) => counts[i] === 0);
  return bad ? bad[0] : null;
}
