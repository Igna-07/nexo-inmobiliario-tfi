import "dotenv/config";
import { randomInt } from "node:crypto";
import { parseArgs } from "node:util";
import { hashPassword } from "@/backend/auth/password";
import { createOrganization } from "@/backend/services/organization/onboarding";

/**
 * Alta de una inmobiliaria real (piloto), sin datos de demostracion.
 *
 *   npx tsx scripts/ops/create-org.ts --name "Inmobiliaria Sur" --slug inmobiliaria-sur \
 *     --admin-email duena@inmobiliariasur.com.ar --admin-name "Laura Paz" \
 *     [--cuit 30-12345678-9] [--email ...] [--phone ...] [--address ...] [--city ...]
 *
 * Usa el mismo servicio que la pantalla de registro (/registro). El
 * administrador recibe una contrasena temporal que se imprime UNA vez.
 */
const { values } = parseArgs({
  options: {
    name: { type: "string" },
    slug: { type: "string" },
    "admin-email": { type: "string" },
    "admin-name": { type: "string" },
    cuit: { type: "string" },
    email: { type: "string" },
    phone: { type: "string" },
    address: { type: "string" },
    city: { type: "string" },
  },
});

const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";

async function main() {
  const name = values.name?.trim();
  const slug = values.slug?.trim();
  const adminEmail = values["admin-email"]?.trim();
  const adminName = values["admin-name"]?.trim();
  if (!name || !slug || !adminEmail || !adminName) {
    throw new Error("Faltan --name, --slug, --admin-email o --admin-name.");
  }

  const password = Array.from({ length: 14 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
  const { org, user, rules } = await createOrganization({
    name,
    slug,
    adminEmail,
    adminName,
    passwordHash: await hashPassword(password),
    taxId: values.cuit ?? null,
    email: values.email ?? null,
    phone: values.phone ?? null,
    addressLine: values.address ?? null,
    city: values.city ?? null,
  });

  console.log(`\nInmobiliaria "${org.name}" creada (${org.slug}), con ${rules} reglas de aviso.`);
  console.log(`Sitio publico: /p/${org.slug}`);
  console.log(`\nAdministrador: ${user.email}`);
  console.log(`Contrasena temporal (se muestra una sola vez): ${password}\n`);
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
