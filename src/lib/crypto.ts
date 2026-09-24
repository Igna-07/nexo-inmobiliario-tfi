/**
 * NOTA sobre `server-only`: este modulo NO lo importa a proposito.
 *
 * `server-only` sirve para que un componente de cliente no pueda importar
 * codigo de servidor, pero tambien rompe los scripts de linea de comandos
 * (la corrida diaria, el seed), que son servidor igual. Ver la nota 15 de
 * docs/PROGRESS.md: es el mismo motivo por el que `hashPassword` no vive en
 * `auth.ts`.
 *
 * La proteccion real la da que este archivo usa modulos nativos de Node y
 * variables de entorno: si alguien lo importara desde un componente de
 * cliente, el build de Next falla al intentar empaquetar `node:crypto` para
 * el navegador. Falla en el build, que es donde tiene que fallar.
 */

import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  scryptSync,
} from "node:crypto";

/**
 * Cifrado de credenciales de terceros.
 *
 * En un SaaS multi-inmobiliaria la base guarda el token de WhatsApp, la clave
 * de OpenAI y el certificado de ARCA de cada cliente. Guardarlos en claro
 * significa que un volcado de la base entrega el control de las comunicaciones
 * y de la facturacion de todos los clientes a la vez.
 *
 * Se usa AES-256-GCM y no AES-CBC porque GCM es cifrado autenticado: si alguien
 * modifica el texto cifrado en la base, el descifrado FALLA en vez de devolver
 * basura silenciosamente. En credenciales, fallar ruidosamente es lo correcto.
 *
 * Formato almacenado: `v1.<salt>.<iv>.<authTag>.<ciphertext>`, todo en base64url.
 * El prefijo de version permite rotar el algoritmo mas adelante sin romper lo ya
 * guardado.
 */

const VERSION = "v1";
const KEY_LENGTH = 32; // AES-256
const IV_LENGTH = 12; // recomendado para GCM
const SALT_LENGTH = 16;

function masterKey(): string {
  const key = process.env.ENCRYPTION_KEY;
  if (!key || key.length < 32) {
    throw new Error(
      "Falta ENCRYPTION_KEY o es demasiado corta (minimo 32 caracteres). " +
        "Generala con: openssl rand -base64 32",
    );
  }
  return key;
}

/**
 * Deriva la clave con scrypt y una sal por registro.
 *
 * La sal por registro evita que dos credenciales iguales produzcan el mismo
 * texto cifrado, que delataria por comparacion cuales clientes comparten
 * configuracion.
 */
function deriveKey(salt: Buffer): Buffer {
  return scryptSync(masterKey(), salt, KEY_LENGTH);
}

const b64 = (buf: Buffer) => buf.toString("base64url");
const fromB64 = (s: string) => Buffer.from(s, "base64url");

/** Cifra un objeto de credenciales. */
export function encryptSecrets(secrets: Record<string, unknown>): string {
  const salt = randomBytes(SALT_LENGTH);
  const iv = randomBytes(IV_LENGTH);
  const key = deriveKey(salt);

  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const plaintext = Buffer.from(JSON.stringify(secrets), "utf8");
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return [VERSION, b64(salt), b64(iv), b64(authTag), b64(ciphertext)].join(".");
}

/**
 * Descifra credenciales.
 *
 * Devuelve null si el valor esta vacio. Lanza si el texto fue manipulado o si la
 * clave maestra cambio: en ese caso hay que volver a cargar la credencial, no
 * seguir con datos corruptos.
 */
export function decryptSecrets<T = Record<string, unknown>>(
  payload: string | null | undefined,
): T | null {
  if (!payload) return null;

  const parts = payload.split(".");
  if (parts.length !== 5 || parts[0] !== VERSION) {
    throw new Error("El formato de la credencial cifrada no es reconocible.");
  }

  const [, saltB64, ivB64, tagB64, dataB64] = parts;
  const key = deriveKey(fromB64(saltB64!));

  const decipher = createDecipheriv("aes-256-gcm", key, fromB64(ivB64!));
  decipher.setAuthTag(fromB64(tagB64!));

  try {
    const plaintext = Buffer.concat([
      decipher.update(fromB64(dataB64!)),
      decipher.final(),
    ]);
    return JSON.parse(plaintext.toString("utf8")) as T;
  } catch {
    throw new Error(
      "No se pudo descifrar la credencial. O fue modificada en la base, o cambio ENCRYPTION_KEY. " +
        "Volve a cargarla desde la pantalla de integraciones.",
    );
  }
}

/**
 * Version enmascarada de un secreto, para mostrar en pantalla.
 * "EAAG...x7Qk" — suficiente para reconocer cual es, inutil para usarlo.
 */
export function maskSecret(value: string | null | undefined): string {
  if (!value) return "—";
  if (value.length <= 8) return "•".repeat(value.length);
  return `${value.slice(0, 4)}${"•".repeat(6)}${value.slice(-4)}`;
}
