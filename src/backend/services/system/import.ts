import { db } from "@/backend/database/db";
import { SINCE_ALWAYS } from "@/backend/services/properties/ownership";
import { parseAmount } from "@/shared/utils/money";
import {
  parseCsv,
  pick,
  type ImportIssue,
  type ImportResult,
} from "@/backend/services/system/csv";
import { buildDisplayName, isValidCuit } from "@/shared/validation/contact";

/**
 * IMPORTACION MASIVA
 *
 * Es lo que permite que una inmobiliaria con 400 contratos migre desde su
 * sistema anterior sin tipear todo de nuevo. Sin esto, el producto solo sirve
 * para carteras nuevas.
 *
 * TRES DECISIONES:
 *
 *   1. SIEMPRE se puede simular primero (`dryRun`). Una importacion mal hecha
 *      sobre una cartera real es mucho mas cara de deshacer que de prevenir.
 *
 *   2. Una fila mala NO aborta el lote. Se informa con su numero de fila y el
 *      resto entra. Cortar en la fila 87 de 400 deja la base a medio cargar y
 *      obliga a averiguar cuales entraron.
 *
 *   3. IDEMPOTENTE por documento o por etiqueta. Volver a importar el mismo
 *      archivo actualiza en vez de duplicar. Reimportar es lo que hace todo el
 *      mundo cuando corrige una columna en el Excel.
 */

export type ImportKind = "CONTACTS" | "PROPERTIES" | "UNITS";

export interface ImportOptions {
  orgId: string;
  kind: ImportKind;
  text: string;
  dryRun: boolean;
}

/** Columnas que acepta cada tipo de importacion, con sus alias. */
export const IMPORT_COLUMNS: Record<
  ImportKind,
  { key: string; aliases: string[]; label: string; required: boolean }[]
> = {
  CONTACTS: [
    { key: "apellido", aliases: ["apellido", "apellidos", "last_name"], label: "Apellido", required: true },
    { key: "nombre", aliases: ["nombre", "nombres", "first_name"], label: "Nombre", required: false },
    { key: "documento", aliases: ["documento", "dni", "cuit", "cuil", "doc", "nro_documento"], label: "Documento", required: false },
    { key: "email", aliases: ["email", "mail", "correo", "e_mail"], label: "Email", required: false },
    { key: "telefono", aliases: ["telefono", "tel", "celular", "movil", "phone"], label: "Telefono", required: false },
    { key: "rol", aliases: ["rol", "tipo", "role"], label: "Rol", required: false },
    { key: "domicilio", aliases: ["domicilio", "direccion", "address"], label: "Domicilio", required: false },
    { key: "cbu", aliases: ["cbu", "cbu_cvu"], label: "CBU", required: false },
  ],
  PROPERTIES: [
    { key: "nombre", aliases: ["nombre", "name", "edificio", "propiedad"], label: "Nombre", required: true },
    { key: "calle", aliases: ["calle", "direccion", "domicilio", "address"], label: "Calle", required: true },
    { key: "numero", aliases: ["numero", "nro", "altura"], label: "Numero", required: false },
    { key: "barrio", aliases: ["barrio", "neighborhood", "zona"], label: "Barrio", required: false },
    { key: "ciudad", aliases: ["ciudad", "localidad", "city"], label: "Ciudad", required: true },
    { key: "provincia", aliases: ["provincia", "province", "estado"], label: "Provincia", required: false },
    { key: "tipo", aliases: ["tipo", "kind", "clase"], label: "Tipo", required: false },
  ],
  UNITS: [
    { key: "propiedad", aliases: ["propiedad", "edificio", "nombre_propiedad", "property"], label: "Propiedad", required: true },
    { key: "unidad", aliases: ["unidad", "label", "depto", "departamento", "piso_depto"], label: "Unidad", required: true },
    { key: "tipo", aliases: ["tipo", "kind", "clase"], label: "Tipo", required: false },
    { key: "ambientes", aliases: ["ambientes", "rooms", "amb"], label: "Ambientes", required: false },
    { key: "superficie", aliases: ["superficie", "m2", "metros", "area"], label: "Superficie", required: false },
    { key: "precio", aliases: ["precio", "precio_lista", "valor", "alquiler"], label: "Precio de lista", required: false },
    { key: "propietario", aliases: ["propietario", "owner", "titular", "documento_propietario"], label: "Propietario (documento)", required: false },
  ],
};

const ROLE_MAP: Record<string, "isOwner" | "isTenant" | "isGuarantor" | "isVendor"> = {
  propietario: "isOwner",
  owner: "isOwner",
  inquilino: "isTenant",
  tenant: "isTenant",
  locatario: "isTenant",
  garante: "isGuarantor",
  guarantor: "isGuarantor",
  proveedor: "isVendor",
  vendor: "isVendor",
};

const PROPERTY_KIND_MAP: Record<string, string> = {
  casa: "HOUSE",
  edificio: "APARTMENT_BUILDING",
  departamento: "APARTMENT_BUILDING",
  oficina: "OFFICE",
  local: "RETAIL",
  deposito: "WAREHOUSE",
  terreno: "LAND",
  lote: "LAND",
};

const UNIT_KIND_MAP: Record<string, string> = {
  departamento: "APARTMENT",
  depto: "APARTMENT",
  casa: "HOUSE",
  oficina: "OFFICE",
  local: "RETAIL",
  cochera: "GARAGE",
  baulera: "STORAGE",
  deposito: "WAREHOUSE",
  lote: "LAND",
};

function normalizeKey(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");
}

export async function runImport(options: ImportOptions): Promise<ImportResult> {
  const { orgId, kind, text, dryRun } = options;

  const table = parseCsv(text);
  const issues: ImportIssue[] = [];

  if (table.rows.length === 0) {
    return {
      total: 0,
      imported: 0,
      skipped: 0,
      issues: [{ row: 0, message: "El archivo no tiene filas de datos." }],
      preview: [],
    };
  }

  // Se verifica que esten las columnas obligatorias antes de tocar nada.
  const spec = IMPORT_COLUMNS[kind];
  for (const column of spec.filter((c) => c.required)) {
    const found = column.aliases.some((a) => table.headers.includes(a));
    if (!found) {
      return {
        total: table.rows.length,
        imported: 0,
        skipped: table.rows.length,
        issues: [
          {
            row: 1,
            message:
              `Falta la columna obligatoria "${column.label}". ` +
              `Se acepta con cualquiera de estos nombres: ${column.aliases.join(", ")}. ` +
              `El archivo trae: ${table.headers.join(", ")}.`,
          },
        ],
        preview: [],
      };
    }
  }

  switch (kind) {
    case "CONTACTS":
      return importContacts(orgId, table.rows, dryRun, issues);
    case "PROPERTIES":
      return importProperties(orgId, table.rows, dryRun, issues);
    case "UNITS":
      return importUnits(orgId, table.rows, dryRun, issues);
  }
}

// ---------------------------------------------------------------------------

async function importContacts(
  orgId: string,
  rows: Record<string, string>[],
  dryRun: boolean,
  issues: ImportIssue[],
): Promise<ImportResult> {
  let imported = 0;
  const preview: Record<string, string>[] = [];

  for (const [index, row] of rows.entries()) {
    const rowNumber = index + 2; // +1 por el encabezado, +1 porque Excel cuenta desde 1

    const lastName = pick(row, ["apellido", "apellidos", "last_name"]);
    const firstName = pick(row, ["nombre", "nombres", "first_name"]);

    if (!lastName && !firstName) {
      issues.push({ row: rowNumber, message: "Sin nombre ni apellido." });
      continue;
    }

    const docRaw = pick(row, ["documento", "dni", "cuit", "cuil", "doc", "nro_documento"]);
    const docDigits = docRaw.replace(/\D/g, "");

    let docType: string | null = null;
    let docNumber: string | null = null;

    if (docDigits) {
      if (docDigits.length === 11) {
        if (!isValidCuit(docDigits)) {
          issues.push({
            row: rowNumber,
            message: "El CUIT/CUIL tiene el digito verificador incorrecto.",
            value: docRaw,
          });
          continue;
        }
        docType = "CUIT";
        docNumber = `${docDigits.slice(0, 2)}-${docDigits.slice(2, 10)}-${docDigits.slice(10)}`;
      } else if (docDigits.length >= 7 && docDigits.length <= 8) {
        docType = "DNI";
        docNumber = docDigits;
      } else {
        issues.push({
          row: rowNumber,
          message: "El documento no parece un DNI (7-8 digitos) ni un CUIT (11).",
          value: docRaw,
        });
        continue;
      }
    }

    const email = pick(row, ["email", "mail", "correo", "e_mail"]) || null;
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      issues.push({ row: rowNumber, message: "Email con formato invalido.", value: email });
      continue;
    }

    // Roles: se aceptan varios separados por coma o barra.
    const roleRaw = pick(row, ["rol", "tipo", "role"]);
    const flags = {
      isOwner: false,
      isTenant: false,
      isGuarantor: false,
      isVendor: false,
    };

    if (roleRaw) {
      for (const part of roleRaw.split(/[,/|]/)) {
        const mapped = ROLE_MAP[normalizeKey(part)];
        if (mapped) flags[mapped] = true;
      }
    }

    // Sin rol declarado se asume inquilino: es el caso mas comun al migrar.
    if (!flags.isOwner && !flags.isTenant && !flags.isGuarantor && !flags.isVendor) {
      flags.isTenant = true;
    }

    const displayName = buildDisplayName({
      kind: "PERSON",
      firstName: firstName || null,
      lastName: lastName || null,
      companyName: null,
    });

    const data = {
      kind: "PERSON",
      firstName: firstName || null,
      lastName: lastName || null,
      displayName,
      docType,
      docNumber,
      email,
      phone: pick(row, ["telefono", "tel", "celular", "movil", "phone"]) || null,
      addressLine: pick(row, ["domicilio", "direccion", "address"]) || null,
      bankCbu: pick(row, ["cbu", "cbu_cvu"]).replace(/\D/g, "") || null,
      ...flags,
    };

    if (dryRun) {
      preview.push({
        nombre: displayName,
        documento: docNumber ?? "—",
        email: email ?? "—",
        rol: Object.entries(flags)
          .filter(([, v]) => v)
          .map(([k]) => k.replace("is", ""))
          .join(", "),
      });
      imported++;
      continue;
    }

    // Idempotencia por documento: reimportar el mismo archivo actualiza.
    const existing = docNumber
      ? await db.contact.findFirst({
          where: { orgId, docNumber },
          select: { id: true },
        })
      : null;

    if (existing) {
      await db.contact.update({ where: { id: existing.id }, data });
    } else {
      await db.contact.create({ data: { orgId, ...data } });
    }

    imported++;
  }

  return {
    total: rows.length,
    imported,
    skipped: rows.length - imported,
    issues,
    preview: preview.slice(0, 20),
  };
}

// ---------------------------------------------------------------------------

async function importProperties(
  orgId: string,
  rows: Record<string, string>[],
  dryRun: boolean,
  issues: ImportIssue[],
): Promise<ImportResult> {
  let imported = 0;
  const preview: Record<string, string>[] = [];

  for (const [index, row] of rows.entries()) {
    const rowNumber = index + 2;

    const name = pick(row, ["nombre", "name", "edificio", "propiedad"]);
    const street = pick(row, ["calle", "direccion", "domicilio", "address"]);
    const city = pick(row, ["ciudad", "localidad", "city"]);

    if (!name) {
      issues.push({ row: rowNumber, message: "Sin nombre de propiedad." });
      continue;
    }
    if (!street) {
      issues.push({ row: rowNumber, message: "Sin calle." });
      continue;
    }
    if (!city) {
      issues.push({ row: rowNumber, message: "Sin ciudad." });
      continue;
    }

    const kindRaw = pick(row, ["tipo", "kind", "clase"]);
    const data = {
      name,
      kind: PROPERTY_KIND_MAP[normalizeKey(kindRaw)] ?? "APARTMENT_BUILDING",
      addressLine: street,
      addressNumber: pick(row, ["numero", "nro", "altura"]) || null,
      neighborhood: pick(row, ["barrio", "neighborhood", "zona"]) || null,
      city,
      province: pick(row, ["provincia", "province", "estado"]) || null,
    };

    if (dryRun) {
      preview.push({
        nombre: name,
        direccion: `${street} ${data.addressNumber ?? ""}`.trim(),
        ciudad: city,
        tipo: data.kind,
      });
      imported++;
      continue;
    }

    // Idempotencia por nombre dentro de la organizacion.
    const existing = await db.property.findFirst({
      where: { orgId, name },
      select: { id: true },
    });

    if (existing) {
      await db.property.update({ where: { id: existing.id }, data });
    } else {
      await db.property.create({ data: { orgId, ...data } });
    }

    imported++;
  }

  return {
    total: rows.length,
    imported,
    skipped: rows.length - imported,
    issues,
    preview: preview.slice(0, 20),
  };
}

// ---------------------------------------------------------------------------

async function importUnits(
  orgId: string,
  rows: Record<string, string>[],
  dryRun: boolean,
  issues: ImportIssue[],
): Promise<ImportResult> {
  let imported = 0;
  const preview: Record<string, string>[] = [];

  // Se traen las propiedades una sola vez: una consulta por fila serian
  // cuatrocientas consultas para un archivo de cuatrocientas unidades.
  const properties = await db.property.findMany({
    where: { orgId },
    select: { id: true, name: true },
  });
  const byName = new Map(properties.map((p) => [normalizeKey(p.name), p.id]));

  const owners = await db.contact.findMany({
    where: { orgId, isOwner: true, docNumber: { not: null } },
    select: { id: true, docNumber: true },
  });
  const ownerByDoc = new Map(
    owners.map((o) => [o.docNumber!.replace(/\D/g, ""), o.id]),
  );

  for (const [index, row] of rows.entries()) {
    const rowNumber = index + 2;

    const propertyName = pick(row, [
      "propiedad",
      "edificio",
      "nombre_propiedad",
      "property",
    ]);
    const label = pick(row, [
      "unidad",
      "label",
      "depto",
      "departamento",
      "piso_depto",
    ]);

    if (!propertyName || !label) {
      issues.push({ row: rowNumber, message: "Falta la propiedad o la unidad." });
      continue;
    }

    const propertyId = byName.get(normalizeKey(propertyName));
    if (!propertyId) {
      issues.push({
        row: rowNumber,
        message:
          `No existe una propiedad llamada "${propertyName}". ` +
          "Importa primero las propiedades.",
        value: propertyName,
      });
      continue;
    }

    const priceRaw = pick(row, ["precio", "precio_lista", "valor", "alquiler"]);
    const priceCents = priceRaw ? parseAmount(priceRaw) : null;
    if (priceRaw && priceCents === null) {
      issues.push({
        row: rowNumber,
        message: "El precio no es un importe valido.",
        value: priceRaw,
      });
      continue;
    }

    const roomsRaw = pick(row, ["ambientes", "rooms", "amb"]);
    const areaRaw = pick(row, ["superficie", "m2", "metros", "area"]);
    const kindRaw = pick(row, ["tipo", "kind", "clase"]);

    const data = {
      label,
      kind: UNIT_KIND_MAP[normalizeKey(kindRaw)] ?? "APARTMENT",
      rooms: roomsRaw ? Number(roomsRaw.replace(/\D/g, "")) || null : null,
      areaTotalM2: areaRaw ? Number(areaRaw.replace(",", ".")) || null : null,
      listPriceCents: priceCents !== null ? BigInt(priceCents) : null,
    };

    const ownerDoc = pick(row, [
      "propietario",
      "owner",
      "titular",
      "documento_propietario",
    ]).replace(/\D/g, "");
    const ownerId = ownerDoc ? ownerByDoc.get(ownerDoc) : undefined;

    if (ownerDoc && !ownerId) {
      issues.push({
        row: rowNumber,
        message:
          `No hay un propietario cargado con el documento ${ownerDoc}. ` +
          "La unidad se importa igual, sin titular.",
        value: ownerDoc,
      });
    }

    if (dryRun) {
      preview.push({
        propiedad: propertyName,
        unidad: label,
        tipo: data.kind,
        precio: priceCents !== null ? priceRaw : "—",
        propietario: ownerId ? ownerDoc : "—",
      });
      imported++;
      continue;
    }

    // Idempotencia por (propiedad, etiqueta), que es la clave unica real.
    const existing = await db.unit.findFirst({
      where: { propertyId, label },
      select: { id: true },
    });

    const unitId = existing
      ? (await db.unit.update({ where: { id: existing.id }, data })).id
      : (await db.unit.create({ data: { orgId, propertyId, ...data } })).id;

    if (ownerId) {
      const hasOwnership = await db.ownership.findFirst({
        where: { unitId, ownerId },
        select: { id: true },
      });
      if (!hasOwnership) {
        await db.ownership.create({
          // Desde siempre: los cobros previos a la importacion tambien son suyos.
          data: { unitId, ownerId, share: 1, isPrimary: true, startDate: SINCE_ALWAYS },
        });
      }
    }

    imported++;
  }

  return {
    total: rows.length,
    imported,
    skipped: rows.length - imported,
    issues,
    preview: preview.slice(0, 20),
  };
}

/** Archivo de ejemplo para descargar, con las columnas que espera cada tipo. */
export function sampleCsv(kind: ImportKind): string {
  const columns = IMPORT_COLUMNS[kind].map((c) => c.key);

  const examples: Record<ImportKind, string[][]> = {
    CONTACTS: [
      ["Ferreyra", "Roberto", "12345678", "roberto@mail.com", "+54 11 5555-1234", "propietario", "Av. Cabildo 1875", "0170099220000012345678"],
      ["Rossi", "Camila", "38112233", "camila@mail.com", "+54 11 4444-5678", "inquilino", "", ""],
    ],
    PROPERTIES: [
      ["Edificio Cabildo", "Av. Cabildo", "1875", "Belgrano", "CABA", "CABA", "edificio"],
      ["Casa Rivadavia", "Av. Rivadavia", "5312", "Caballito", "CABA", "CABA", "casa"],
    ],
    UNITS: [
      ["Edificio Cabildo", "2 A", "departamento", "3", "68", "350.000", "12345678"],
      ["Edificio Cabildo", "PB Local", "local", "1", "55", "850.000", "12345678"],
    ],
  };

  const rows = [columns, ...examples[kind]];
  // Punto y coma: es lo que espera Excel en configuracion regional argentina.
  return rows.map((r) => r.join(";")).join("\r\n");
}
