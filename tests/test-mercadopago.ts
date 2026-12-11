import "dotenv/config";
import { createHmac } from "node:crypto";
import {
  leaseIdFromReference,
  leaseReference,
  verifyWebhookSignature,
} from "@/backend/integrations/mercadopago";

/**
 * Pruebas del adaptador de Mercado Pago que no necesitan red: la validacion de
 * la firma del webhook y la referencia que ata un pago a un contrato. Un error
 * en cualquiera de las dos registraria cobros que no existen o los perderia.
 */
let pass = 0;
let fail = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  console.log(`  ${ok ? "OK  " : "FALLA"} ${name}${ok ? "" : `  esperado ${JSON.stringify(expected)}, dio ${JSON.stringify(actual)}`}`);
  if (ok) pass++;
  else fail++;
}

const secret = "secreto-de-prueba";
const sign = (manifest: string) => createHmac("sha256", secret).update(manifest).digest("hex");

console.log("\nFirma del webhook:");
const v1 = sign("id:12345abc;request-id:req-1;ts:1704908010;");
const header = `ts=1704908010,v1=${v1}`;

check(
  "acepta una firma correcta",
  verifyWebhookSignature({ xSignature: header, xRequestId: "req-1", dataId: "12345abc", secret }),
  true,
);
check(
  "el data.id se compara en minusculas",
  verifyWebhookSignature({ xSignature: header, xRequestId: "req-1", dataId: "12345ABC", secret }),
  true,
);
check(
  "rechaza otro data.id",
  verifyWebhookSignature({ xSignature: header, xRequestId: "req-1", dataId: "999", secret }),
  false,
);
check(
  "rechaza otro request-id",
  verifyWebhookSignature({ xSignature: header, xRequestId: "req-2", dataId: "12345abc", secret }),
  false,
);
check(
  "rechaza otro secreto",
  verifyWebhookSignature({ xSignature: header, xRequestId: "req-1", dataId: "12345abc", secret: "otro" }),
  false,
);
check(
  "rechaza sin encabezado",
  verifyWebhookSignature({ xSignature: null, xRequestId: "req-1", dataId: "12345abc", secret }),
  false,
);
check(
  "rechaza un v1 truncado",
  verifyWebhookSignature({ xSignature: `ts=1704908010,v1=${v1.slice(0, 10)}`, xRequestId: "req-1", dataId: "12345abc", secret }),
  false,
);
check(
  "sin request-id se omite del manifiesto",
  verifyWebhookSignature({
    xSignature: `ts=1,v1=${sign("id:5;ts:1;")}`,
    xRequestId: null,
    dataId: "5",
    secret,
  }),
  true,
);

console.log("\nReferencia al contrato:");
check("ida y vuelta", leaseIdFromReference(leaseReference("abc")), "abc");
check("ignora referencias ajenas", leaseIdFromReference("order-123"), null);
check("ignora vacia", leaseIdFromReference("lease:"), null);
check("ignora nula", leaseIdFromReference(null), null);

console.log(`\n${pass} pasaron, ${fail} fallaron.`);
process.exit(fail === 0 ? 0 : 1);
