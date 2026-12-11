import "dotenv/config";
import { contactSchema, isValidCuit, buildDisplayName, formatCuit } from "@/shared/validation/contact";

/** Casos de prueba del validador de contactos. */
let pass = 0, fail = 0;

function check(name: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  console.log(`  ${ok ? "OK  " : "FALLA"} ${name}${ok ? "" : `  esperado ${JSON.stringify(expected)}, dio ${JSON.stringify(actual)}`}`);
  if (ok) pass++; else fail++;
}

console.log("\nCUIT / CUIL (digito verificador):");
// CUITs reales de organismos publicos, verificables.
check("AFIP 33-69345023-9 valido", isValidCuit("33-69345023-9"), true);
check("YPF 30-54668997-9 valido", isValidCuit("30-54668997-9"), true);
check("digito cambiado -> invalido", isValidCuit("30-54668997-1"), false);
check("todos iguales -> invalido", isValidCuit("11111111111"), false);
check("largo incorrecto -> invalido", isValidCuit("3054668997"), false);
check("con letras -> invalido", isValidCuit("30-ABCDEFGH-9"), false);
check("formatea", formatCuit("30546689979"), "30-54668997-9");

console.log("\nDenominacion visible:");
check("persona", buildDisplayName({kind:"PERSON",firstName:"Roberto",lastName:"Ferreyra",companyName:null}), "Ferreyra, Roberto");
check("solo apellido", buildDisplayName({kind:"PERSON",firstName:null,lastName:"Ferreyra",companyName:null}), "Ferreyra");
check("empresa", buildDisplayName({kind:"COMPANY",firstName:null,lastName:null,companyName:"Plomeria SRL"}), "Plomeria SRL");

console.log("\nEsquema completo:");
const base = { kind:"PERSON", firstName:"Ana", lastName:"Gomez", companyName:"",
  docType:"DNI", docNumber:"30123456", taxStatus:"", email:"", phone:"", altPhone:"",
  addressLine:"", city:"", province:"", postalCode:"",
  isOwner:true, isTenant:false, isGuarantor:false, isVendor:false,
  bankName:"", bankCbu:"", bankAlias:"", bankHolder:"", notes:"" };

check("caso valido", contactSchema.safeParse(base).success, true);
check("cadena vacia -> null", contactSchema.safeParse(base).success && contactSchema.parse(base).email, null);
check("persona sin apellido", contactSchema.safeParse({...base, lastName:""}).success, false);
check("empresa sin razon social", contactSchema.safeParse({...base, kind:"COMPANY", lastName:""}).success, false);
check("sin ningun rol", contactSchema.safeParse({...base, isOwner:false}).success, false);
check("email mal formado", contactSchema.safeParse({...base, email:"no-es-un-email"}).success, false);
check("email valido", contactSchema.safeParse({...base, email:"ana@mail.com"}).success, true);
check("DNI de 5 digitos", contactSchema.safeParse({...base, docNumber:"12345"}).success, false);
check("CUIT invalido", contactSchema.safeParse({...base, docType:"CUIT", docNumber:"30-54668997-1"}).success, false);
check("CUIT valido", contactSchema.safeParse({...base, docType:"CUIT", docNumber:"30-54668997-9"}).success, true);
check("CBU de 20 digitos", contactSchema.safeParse({...base, bankCbu:"01700992200000123456"}).success, false);
check("CBU de 22 digitos", contactSchema.safeParse({...base, bankCbu:"0170099220000012345678"}).success, true);

console.log(`\n${pass} pasaron, ${fail} fallaron.`);
process.exit(fail === 0 ? 0 : 1);
