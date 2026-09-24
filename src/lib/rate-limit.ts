import { db } from "@/lib/db";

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
 * IP del cliente. Detras del balanceador de la plataforma (DigitalOcean) la
 * primera IP de X-Forwarded-For es la del cliente.
 *
 * ponytail: si el servidor quedara expuesto sin proxy, ese encabezado lo puede
 * inventar el cliente; los limites por email y por organizacion no dependen
 * de el.
 */
export function clientIp(headers: Headers): string {
  return (
    headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    headers.get("x-real-ip") ||
    "desconocida"
  );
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
