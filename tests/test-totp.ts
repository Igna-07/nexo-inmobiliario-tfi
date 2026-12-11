import "dotenv/config";
import { base32Decode, base32Encode, generateTotpSecret, totpAt, verifyTotp } from "@/backend/auth/totp";

/** TOTP contra los vectores oficiales del RFC 6238 (SHA1). */
let pass = 0;
let fail = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  console.log(`  ${ok ? "OK  " : "FALLA"} ${name}${ok ? "" : `  esperado ${JSON.stringify(expected)}, dio ${JSON.stringify(actual)}`}`);
  if (ok) pass++;
  else fail++;
}

const rfcSecret = Buffer.from("12345678901234567890");
console.log("\nVectores del RFC 6238 (8 digitos, SHA1):");
check("T = 59", totpAt(rfcSecret, 59, 8), "94287082");
check("T = 1111111109", totpAt(rfcSecret, 1111111109, 8), "07081804");
check("T = 1234567890", totpAt(rfcSecret, 1234567890, 8), "89005924");
check("T = 2000000000", totpAt(rfcSecret, 2000000000, 8), "69279037");

console.log("\nBase32 y verificacion:");
check("base32 ida y vuelta", base32Decode(base32Encode(rfcSecret)).equals(rfcSecret), true);
const secret = generateTotpSecret();
check("clave de 32 caracteres (160 bits)", secret.length, 32);
const now = Date.UTC(2026, 8, 19, 12, 0, 0);
const code = totpAt(base32Decode(secret), now / 1000);
check("acepta el codigo del momento", verifyTotp(secret, code, now), true);
check("acepta el codigo 30 s despues (reloj corrido)", verifyTotp(secret, code, now + 30_000), true);
check("rechaza el codigo 2 minutos despues", verifyTotp(secret, code, now + 120_000), false);
check("rechaza un codigo que no es de 6 digitos", verifyTotp(secret, "12345", now), false);
check("tolera espacios", verifyTotp(secret, `${code.slice(0, 3)} ${code.slice(3)}`, now), true);

console.log(`\n${pass} pasaron, ${fail} fallaron.`);
process.exit(fail === 0 ? 0 : 1);
