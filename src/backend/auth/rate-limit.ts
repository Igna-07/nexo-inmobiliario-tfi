import { db } from "@/backend/database/db";

/**
 * Limite de intentos por clave, guardado en la base (sirve con varias replicas
 * y sobrevive a reinicios). Ventana fija: dentro de la ventana el contador
 * sube; al vencer, arranca de nuevo en 1.
 *
 * Una sola sentencia INSERT ... ON CONFLICT: dos pedidos simultaneos no pueden
 * leer el mismo contador y pasar los dos. Todo en UTC explicito: la columna es
 * timestamp sin zona (como la escribe Prisma) y now() viene en la zona de la
 * sesion de PostgreSQL.
 */
export async function hit(
  key: string,
  limit: number,
  windowSeconds: number,
): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
  const rows = await db.$queryRaw<{ count: number; windowStart: Date }[]>`
    INSERT INTO "RateLimit" ("key", "count", "windowStart")
    VALUES (${key}, 1, (now() AT TIME ZONE 'UTC'))
    ON CONFLICT ("key") DO UPDATE SET
      "count" = CASE
        WHEN "RateLimit"."windowStart" < (now() AT TIME ZONE 'UTC') - make_interval(secs => ${windowSeconds}::double precision) THEN 1
        ELSE "RateLimit"."count" + 1 END,
      "windowStart" = CASE
        WHEN "RateLimit"."windowStart" < (now() AT TIME ZONE 'UTC') - make_interval(secs => ${windowSeconds}::double precision) THEN (now() AT TIME ZONE 'UTC')
        ELSE "RateLimit"."windowStart" END
    RETURNING "count", "windowStart"`;
  const row = rows[0]!;
  const elapsed = (Date.now() - new Date(row.windowStart).getTime()) / 1000;
  return {
    allowed: Number(row.count) <= limit,
    retryAfterSeconds: Math.max(1, Math.ceil(windowSeconds - elapsed)),
  };
}

/**
 * IP del cliente, tomada del ULTIMO salto de X-Forwarded-For.
 *
 * El encabezado es una lista "cliente, proxy1, proxy2" y el cliente puede
 * mandar la suya ya cargada: si se tomara la primera, bastaria con enviar
 * "X-Forwarded-For: <al azar>" en cada pedido para estrenar un cupo limpio y
 * el limite por IP no frenaria nada. La ultima entrada la agrega nuestro
 * proxy, asi que es la unica que el cliente no controla.
 *
 * ponytail: asume un solo proxy delante (es el caso de DigitalOcean App
 * Platform, ver docs/DEPLOY.md). Con una cadena mas larga hay que saltear
 * tantos saltos de confianza como haya.
 */
export function clientIp(headers: Headers): string {
  const forwarded = headers.get("x-forwarded-for")?.split(",") ?? [];
  const lastHop = forwarded[forwarded.length - 1]?.trim();
  return lastHop || headers.get("x-real-ip") || "desconocida";
}

/** "Proba de nuevo en 12 minutos." */
export function retryMessage(seconds: number): string {
  const minutes = Math.ceil(seconds / 60);
  return `Demasiados intentos. Proba de nuevo en ${minutes} ${minutes === 1 ? "minuto" : "minutos"}.`;
}

/** Borra contadores viejos (lo llama la corrida diaria). */
export async function purgeRateLimits(): Promise<number> {
  const r = await db.rateLimit.deleteMany({
    where: { windowStart: { lt: new Date(Date.now() - 2 * 86_400_000) } },
  });
  return r.count;
}
