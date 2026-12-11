import "dotenv/config";
import { signupCodeMatches, slugify, SLUG_PATTERN } from "@/backend/services/organization/onboarding";

/** Alta autogestionada: direcciones publicas limpias y registro cerrado sin codigo. */
let pass = 0;
let fail = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const ok = actual === expected;
  console.log(`  ${ok ? "OK  " : "FALLA"} ${name}${ok ? "" : `  esperado ${expected}, dio ${actual}`}`);
  if (ok) pass++;
  else fail++;
}

console.log("\nDireccion publica (slug):");
check("tildes y enie", slugify("Inmobiliaria Núñez & Peña"), "inmobiliaria-nunez-pena");
check("puntos de S.R.L.", slugify("Sur Propiedades S.R.L."), "sur-propiedades-s-r-l");
check("siempre valida", SLUG_PATTERN.test(slugify("  --Casa  Grande!!  ")), true);
check("tope de largo sin guion colgando", slugify("a".repeat(39) + " bb").endsWith("-"), false);

console.log("\nCodigo de invitacion:");
const saved = process.env.SIGNUP_CODE;
delete process.env.SIGNUP_CODE;
check("sin SIGNUP_CODE, ningun codigo entra", signupCodeMatches(""), false);
process.env.SIGNUP_CODE = "abc-123";
check("codigo correcto", signupCodeMatches(" abc-123 "), true);
check("codigo incorrecto del mismo largo", signupCodeMatches("abc-124"), false);
check("codigo de otro largo", signupCodeMatches("abc"), false);
if (saved === undefined) delete process.env.SIGNUP_CODE;
else process.env.SIGNUP_CODE = saved;

console.log(`\n${pass} pasaron, ${fail} fallaron.`);
process.exit(fail === 0 ? 0 : 1);
