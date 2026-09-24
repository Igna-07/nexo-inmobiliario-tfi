import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Codigos de un solo uso por tiempo (TOTP, RFC 6238): los de Google
 * Authenticator, Authy o Microsoft Authenticator. HMAC-SHA1, 6 digitos,
 * periodos de 30 segundos. Sin dependencias: es un HMAC y una cuenta.
 */

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32Encode(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(input: string): Buffer {
  const clean = input.replace(/[\s=-]/g, "").toUpperCase();
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const idx = ALPHABET.indexOf(ch);
    if (idx < 0) throw new Error("Clave base32 invalida.");
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

/** Clave nueva de 160 bits, en base32 (lo que se carga en la app). */
export function generateTotpSecret(): string {
  return base32Encode(randomBytes(20));
}

/** Codigo para un instante. `digits` 8 solo para los vectores del RFC. */
export function totpAt(secret: Buffer, unixSeconds: number, digits = 6): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(unixSeconds / 30)));
  const hmac = createHmac("sha1", secret).update(counter).digest();
  const offset = hmac[hmac.length - 1]! & 0x0f;
  const code =
    (((hmac[offset]! & 0x7f) << 24) |
      (hmac[offset + 1]! << 16) |
      (hmac[offset + 2]! << 8) |
      hmac[offset + 3]!) %
    10 ** digits;
  return String(code).padStart(digits, "0");
}

/**
 * Verifica un codigo aceptando un periodo antes y uno despues (el reloj del
 * celular puede estar corrido unos segundos). Comparacion en tiempo constante.
 */
export function verifyTotp(secretBase32: string, code: string, now = Date.now()): boolean {
  const given = code.replace(/\s/g, "");
  if (!/^\d{6}$/.test(given)) return false;
  const secret = base32Decode(secretBase32);
  const t = Math.floor(now / 1000);
  return [-30, 0, 30].some((delta) => {
    const expected = Buffer.from(totpAt(secret, t + delta));
    return timingSafeEqual(expected, Buffer.from(given));
  });
}

/** URI para la app (otpauth://). */
export function totpUri(secretBase32: string, account: string, issuer = "Renta"): string {
  const label = encodeURIComponent(`${issuer}:${account}`);
  return `otpauth://totp/${label}?secret=${secretBase32}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
}
