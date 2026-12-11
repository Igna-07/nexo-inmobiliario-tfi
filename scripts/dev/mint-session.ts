import "dotenv/config";
import { SignJWT } from "jose";
import { db } from "@/backend/database/db";

/**
 * Emite una cookie de sesion valida para pruebas de humo desde la terminal.
 * Solo para desarrollo: no se usa en ningun flujo de la aplicacion.
 */
async function main() {
  const email = process.argv[2] ?? "admin@renta.ar";
  const user = await db.user.findFirst({
    where: { email },
    select: { id: true, orgId: true, role: true, email: true, fullName: true, contactId: true },
  });
  if (!user) throw new Error(`No existe el usuario ${email}`);

  const token = await new SignJWT({
    userId: user.id, orgId: user.orgId, role: user.role,
    email: user.email, fullName: user.fullName, contactId: user.contactId,
  })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("7d")
    .sign(new TextEncoder().encode(process.env.AUTH_SECRET!));

  console.log(token);
}
main().then(() => process.exit(0)).catch((e) => { console.error(e.message); process.exit(1); });
