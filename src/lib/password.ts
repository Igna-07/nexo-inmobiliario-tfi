import bcrypt from "bcryptjs";

/**
 * Hashing de contrasenas, aislado de `auth.ts` a proposito.
 *
 * `auth.ts` importa `server-only` y las cookies de Next, asi que no se puede
 * cargar desde un script de linea de comandos. El seed y cualquier tarea de
 * mantenimiento necesitan crear usuarios, y para eso solo les hace falta esto.
 */

/**
 * Coste 12: ~250ms por hash en hardware actual. Suficientemente lento para que
 * un ataque de fuerza bruta offline sea inviable, y lo bastante rapido para no
 * degradar el login.
 */
const BCRYPT_ROUNDS = 12;

export function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, BCRYPT_ROUNDS);
}

export function verifyPassword(plain: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}

/**
 * Hash ficticio con el que se compara cuando el email no existe, para que el
 * tiempo de respuesta del login no delate que direcciones estan registradas.
 */
export const DUMMY_HASH =
  "$2b$12$C6UzMDM.H6dfI/f/IKcEe.SlM6WYRcQ9C9OQHrbGZLPKe3iVrHu5W";

/** Comparacion contra el hash ficticio. Iguala el tiempo del camino de error. */
export async function burnTime(plain: string): Promise<void> {
  await bcrypt.compare(plain, DUMMY_HASH);
}
