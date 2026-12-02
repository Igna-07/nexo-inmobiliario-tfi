import { randomInt } from "node:crypto";

/**
 * PIN de ingreso al portal.
 *
 * El equipo de la inmobiliaria le genera un PIN a cada inquilino y se lo pasa
 * por WhatsApp. El inquilino entra desde una sola pantalla con su DOCUMENTO
 * mas el PIN.
 *
 * POR QUE DOCUMENTO Y NO SOLO PIN: un PIN suelto identifica y autentica a la
 * vez, asi que probar PINs al azar entra en la cuenta de cualquiera (con 300
 * inquilinos y PIN de 6 digitos, uno de cada 3.300 intentos acierta en alguna
 * cuenta). Pidiendo el documento, cada intento apunta a una sola persona y el
 * limite de intentos por documento corta el ataque. El documento no es
 * secreto: es el nombre de usuario, no la contrasena.
 *
 * El PIN se guarda hasheado con bcrypt, igual que las contrasenas: si alguien
 * lee la base, no puede entrar con lo que ve.
 */

export const PIN_LENGTH = 6;

/** Deja solo digitos: el inquilino puede tipear "12.345.678" o "1 2 3 4 5 6". */
export function normalizeDigits(raw: string): string {
  return raw.replace(/\D/g, "");
}

/**
 * Documento normalizado para buscar a la persona.
 *
 * Un DNI argentino tiene 7 u 8 digitos y un CUIT 11. Se aceptan de 6 a 11 para
 * no rechazar documentos viejos ni extranjeros cargados sin letras.
 */
export function normalizeDocument(raw: string): string | null {
  const digits = normalizeDigits(raw);
  return digits.length >= 6 && digits.length <= 11 ? digits : null;
}

/** Secuencias y repeticiones que un atacante prueba primero. */
function isWeak(pin: string): boolean {
  if (/^(\d)\1+$/.test(pin)) return true;
  const digits = [...pin].map(Number);
  const step = digits[1]! - digits[0]!;
  if ((step === 1 || step === -1) && digits.every((d, i) => i === 0 || d - digits[i - 1]! === step)) {
    return true;
  }
  return ["123456", "654321", "112233", "121212", "000000"].includes(pin);
}

/**
 * PIN nuevo, al azar y sin patrones obvios.
 *
 * `randomInt` del modulo crypto, no `Math.random`: un PIN predecible a partir
 * del momento en que se genero no protege nada.
 */
export function generatePin(): string {
  for (let attempt = 0; attempt < 50; attempt++) {
    const pin = String(randomInt(0, 10 ** PIN_LENGTH)).padStart(PIN_LENGTH, "0");
    if (!isWeak(pin)) return pin;
  }
  // Inalcanzable en la practica; evita un bucle infinito si algo cambia.
  return String(randomInt(100_000, 999_999));
}

/** Valida un PIN elegido a mano por el usuario. Devuelve el motivo del rechazo. */
export function checkPin(raw: string): { ok: true; pin: string } | { ok: false; error: string } {
  const pin = normalizeDigits(raw);
  if (pin.length !== PIN_LENGTH) {
    return { ok: false, error: `El PIN tiene que ser de ${PIN_LENGTH} digitos.` };
  }
  if (isWeak(pin)) {
    return {
      ok: false,
      error: "Ese PIN es facil de adivinar (digitos repetidos o en orden). Elegi otro.",
    };
  }
  return { ok: true, pin };
}

/** "123456" -> "123 456", solo para mostrarlo una vez en pantalla. */
export function formatPin(pin: string): string {
  return `${pin.slice(0, 3)} ${pin.slice(3)}`;
}
