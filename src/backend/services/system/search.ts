import { db } from "@/backend/database/db";

/**
 * BUSQUEDA GLOBAL (Ctrl+K)
 *
 * Una sola caja para encontrar cualquier cosa por lo que el operador tiene en
 * la cabeza: un apellido, un DNI, un telefono, un numero de contrato, una
 * direccion. Pocos resultados por tipo (los primeros cinco): es para saltar a
 * algo, no para listar.
 *
 * ponytail: ILIKE sin indice de texto. Con carteras de miles de contactos
 * conviene un indice trigram (pg_trgm) sobre los campos buscados.
 */

export interface SearchHit {
  kind: "Contacto" | "Contrato" | "Inmueble" | "Publicacion" | "Prospecto" | "Consorcio";
  title: string;
  detail: string;
  href: string;
}

const TAKE = 5;

export async function globalSearch(orgId: string, raw: string): Promise<SearchHit[]> {
  const q = raw.trim().slice(0, 80);
  if (q.length < 2) return [];
  const has = { contains: q, mode: "insensitive" as const };
  // Los telefonos se guardan como los tipeo cada uno: se busca tambien por los
  // ultimos digitos, sin espacios ni guiones.
  const digits = q.replace(/\D/g, "");
  const phone = digits.length >= 4 ? [{ phone: { contains: digits.slice(-8) } }] : [];

  const [contacts, leases, properties, listings, leads, consortia] = await Promise.all([
    db.contact.findMany({
      where: {
        orgId,
        OR: [{ displayName: has }, { docNumber: has }, { email: has }, ...phone],
      },
      take: TAKE,
      orderBy: { displayName: "asc" },
      select: { id: true, displayName: true, email: true, phone: true, isTenant: true, isOwner: true },
    }),
    db.lease.findMany({
      where: {
        orgId,
        OR: [
          { number: has },
          { parties: { some: { contact: { displayName: has } } } },
          { unit: { property: { OR: [{ name: has }, { addressLine: has }] } } },
        ],
      },
      take: TAKE,
      orderBy: { startDate: "desc" },
      select: {
        id: true,
        number: true,
        status: true,
        unit: { select: { label: true, property: { select: { name: true } } } },
        parties: { where: { role: "TENANT" }, take: 1, select: { contact: { select: { displayName: true } } } },
      },
    }),
    db.property.findMany({
      where: { orgId, OR: [{ name: has }, { addressLine: has }, { neighborhood: has }] },
      take: TAKE,
      select: { id: true, name: true, addressLine: true, addressNumber: true, neighborhood: true },
    }),
    db.listing.findMany({
      where: { orgId, OR: [{ code: has }, { title: has }] },
      take: TAKE,
      orderBy: { createdAt: "desc" },
      select: { id: true, code: true, title: true, operation: true, status: true },
    }),
    db.lead.findMany({
      where: { orgId, OR: [{ fullName: has }, { email: has }, ...phone] },
      take: TAKE,
      orderBy: { createdAt: "desc" },
      select: { id: true, fullName: true, email: true, phone: true },
    }),
    db.consortium.findMany({
      where: { orgId, OR: [{ name: has }, { addressLine: has }] },
      take: TAKE,
      select: { id: true, name: true, addressLine: true },
    }),
  ]);

  const roles = (c: { isTenant: boolean; isOwner: boolean }) =>
    [c.isTenant && "inquilino", c.isOwner && "propietario"].filter(Boolean).join(", ");

  return [
    ...contacts.map((c) => ({
      kind: "Contacto" as const,
      title: c.displayName,
      detail: [roles(c), c.email, c.phone].filter(Boolean).join(" · "),
      href: `/contactos/${c.id}`,
    })),
    ...leases.map((l) => ({
      kind: "Contrato" as const,
      title: `${l.number} · ${l.parties[0]?.contact.displayName ?? "sin inquilino"}`,
      detail: `${l.unit.property.name} ${l.unit.label}`,
      href: `/contratos/${l.id}`,
    })),
    ...properties.map((p) => ({
      kind: "Inmueble" as const,
      title: p.name,
      detail: [`${p.addressLine} ${p.addressNumber ?? ""}`.trim(), p.neighborhood].filter(Boolean).join(" · "),
      href: `/inmuebles/${p.id}`,
    })),
    ...listings.map((l) => ({
      kind: "Publicacion" as const,
      title: `${l.code} · ${l.title}`,
      detail: l.operation === "SALE" ? "Venta" : "Alquiler",
      href: `/publicaciones/${l.id}`,
    })),
    ...leads.map((l) => ({
      kind: "Prospecto" as const,
      title: l.fullName,
      detail: [l.email, l.phone].filter(Boolean).join(" · "),
      href: `/prospectos/${l.id}`,
    })),
    ...consortia.map((c) => ({
      kind: "Consorcio" as const,
      title: c.name,
      detail: c.addressLine,
      href: `/consorcios/${c.id}`,
    })),
  ];
}
