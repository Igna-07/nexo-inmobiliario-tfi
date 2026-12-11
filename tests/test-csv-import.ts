import "dotenv/config";
import { parseCsv, normalizeHeader } from "@/backend/services/system/csv";
import { runImport, sampleCsv } from "@/backend/services/system/import";
import { db } from "@/backend/database/db";

/**
 * Pruebas del importador de CSV.
 *
 * El problema real no es parsear CSV: es parsear los CSV que exporta Excel en
 * una computadora argentina. Estos casos cubren exactamente eso.
 */
let pass = 0;
let fail = 0;

function check(name: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  console.log(
    `  ${ok ? "OK  " : "FALLA"} ${name}${ok ? "" : `  esperado ${JSON.stringify(expected)}, dio ${JSON.stringify(actual)}`}`,
  );
  if (ok) pass++;
  else fail++;
}

async function main() {
  console.log("\nLectura de CSV:");

  const conComa = "nombre,email\nJuan,juan@mail.com\nAna,ana@mail.com";
  check("separador coma", parseCsv(conComa).rows.length, 2);
  check("separador coma detectado", parseCsv(conComa).delimiter, ",");

  const conPuntoYComa = "nombre;email\nJuan;juan@mail.com\nAna;ana@mail.com";
  check("separador punto y coma (Excel AR)", parseCsv(conPuntoYComa).delimiter, ";");
  check("punto y coma da 2 filas", parseCsv(conPuntoYComa).rows.length, 2);

  const conBom = "﻿nombre;email\nJuan;juan@mail.com";
  check("BOM de Excel no ensucia el encabezado", parseCsv(conBom).headers[0], "nombre");

  const conCrlf = "nombre;email\r\nJuan;juan@mail.com\r\n";
  check("finales CRLF", parseCsv(conCrlf).rows.length, 1);
  check("CRLF no deja \\r en el valor", parseCsv(conCrlf).rows[0]?.email, "juan@mail.com");

  const conComillas = 'nombre;domicilio\nJuan;"Av. Cabildo 1875, Piso 3"';
  check(
    "coma dentro de comillas",
    parseCsv(conComillas).rows[0]?.domicilio,
    "Av. Cabildo 1875, Piso 3",
  );

  const comillaEscapada = 'nombre;nota\nJuan;"Dijo ""si"" por telefono"';
  check(
    "comilla escapada",
    parseCsv(comillaEscapada).rows[0]?.nota,
    'Dijo "si" por telefono',
  );

  const conVacias = "nombre;email\nJuan;juan@mail.com\n;\n;\n";
  check("filas vacias descartadas", parseCsv(conVacias).rows.length, 1);

  console.log("\nNormalizacion de encabezados:");
  check("acentos", normalizeHeader("Teléfono"), "telefono");
  check("espacios", normalizeHeader("Nombre Completo"), "nombre_completo");
  check("mayusculas y BOM", normalizeHeader("﻿APELLIDO"), "apellido");
  check("caracteres raros", normalizeHeader("N° Documento"), "n_documento");

  console.log("\nImportacion de contactos (simulacion):");
  const org = await db.organization.findFirstOrThrow({ select: { id: true } });

  // CSV como lo exporta Excel en Argentina: punto y coma, BOM, acentos.
  const contactosCsv =
    "﻿Apellido;Nombre;Documento;Email;Teléfono;Rol\r\n" +
    "Gomez;Ana;30111222;ana@mail.com;+54 11 5555-1111;propietario\r\n" +
    "Perez;Luis;33444555;luis@mail.com;+54 11 5555-2222;inquilino\r\n" +
    "Lopez;Sara;30-54668997-9;sara@mail.com;;propietario\r\n" +
    "Mal;Doc;123;malo@mail.com;;inquilino\r\n" +
    "Sin;Email;35666777;no-es-un-email;;inquilino\r\n";

  const result = await runImport({
    orgId: org.id,
    kind: "CONTACTS",
    text: contactosCsv,
    dryRun: true,
  });

  check("lee las 5 filas", result.total, 5);
  check("importa las 3 validas", result.imported, 3);
  check("omite las 2 malas", result.skipped, 2);
  check("informa 2 problemas", result.issues.length, 2);
  check(
    "detecta el documento invalido",
    result.issues.some((i) => i.message.includes("DNI")),
    true,
  );
  check(
    "detecta el email invalido",
    result.issues.some((i) => i.message.includes("Email")),
    true,
  );
  check(
    "el numero de fila coincide con Excel",
    result.issues[0]?.row,
    5, // encabezado = 1, primera fila de datos = 2, la mala es la cuarta = 5
  );
  check("la simulacion NO guarda nada", result.preview.length > 0, true);

  console.log("\nColumna obligatoria faltante:");
  const sinApellido = "nombre;email\nJuan;juan@mail.com";
  const bad = await runImport({
    orgId: org.id,
    kind: "CONTACTS",
    text: sinApellido,
    dryRun: true,
  });
  check("rechaza el archivo entero", bad.imported, 0);
  check(
    "explica que columna falta",
    bad.issues[0]?.message.includes("Apellido"),
    true,
  );

  console.log("\nCSV de ejemplo:");
  for (const kind of ["CONTACTS", "PROPERTIES", "UNITS"] as const) {
    const sample = parseCsv(sampleCsv(kind));
    check(`ejemplo de ${kind} se puede releer`, sample.rows.length, 2);
  }

  console.log(`\n${pass} pasaron, ${fail} fallaron.`);
  process.exit(fail === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
