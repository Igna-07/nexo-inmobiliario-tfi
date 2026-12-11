import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/backend/database/generated/prisma/client";

/**
 * Cliente Prisma unico para todo el proceso.
 *
 * En desarrollo Next.js recarga los modulos en cada cambio; sin este singleton
 * sobre `globalThis` se abriria una conexion nueva por recarga hasta agotar el
 * pool. Es el patron recomendado por Prisma para Next.
 *
 * Prisma 7 exige un driver adapter (cambio de ruptura respecto de v6). El
 * motor es PostgreSQL en desarrollo y en produccion: el mismo motor en los dos
 * lados es la unica forma de que lo que pasa las pruebas sea lo que corre.
 */

const createClient = () => {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error(
      "Falta DATABASE_URL. Copia .env.example a .env antes de arrancar.",
    );
  }

  return new PrismaClient({
    adapter: new PrismaPg({ connectionString: url }),
    log:
      process.env.NODE_ENV === "development"
        ? ["warn", "error"]
        : ["error"],
  });
};

type Db = ReturnType<typeof createClient>;

const globalForPrisma = globalThis as unknown as { __rentaDb?: Db };

export const db: Db = globalForPrisma.__rentaDb ?? createClient();

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.__rentaDb = db;
}

type Tx = Parameters<Parameters<Db["$transaction"]>[0]>[0];

/**
 * Serializa las transacciones que tocan lo mismo (una publicacion, un
 * empleado y periodo, un propietario). Un lock de Postgres que se suelta solo
 * al terminar la transaccion: el segundo pedido espera y despues relee, asi
 * un doble clic o dos operadores a la vez no duplican nada.
 */
export async function lockFor(tx: Tx, key: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`;
}
