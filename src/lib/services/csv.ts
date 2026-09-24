/**
 * LECTURA DE CSV
 *
 * Se implementa a mano en vez de usar una libreria porque el problema real no
 * es parsear CSV: es parsear los CSV que exporta Excel en una computadora
 * argentina. Eso trae tres cosas que ninguna libreria adivina sola:
 *
 *   1. SEPARADOR PUNTO Y COMA. Excel en configuracion regional con coma decimal
 *      exporta con `;`, no con `,`. Un archivo asi leido con coma da una sola
 *      columna gigante.
 *
 *   2. BOM UTF-8. Excel antepone `﻿`, que se pega al nombre de la primera
 *      columna y hace que "nombre" no coincida con "﻿nombre".
 *
 *   3. IMPORTES CON COMA DECIMAL. "350.000,50" no es un numero en JavaScript.
 *      Eso lo resuelve `parseAmount`, pero el CSV tiene que llegar entero.
 */

export interface CsvTable {
  headers: string[];
  rows: Record<string, string>[];
  /** Separador detectado, para poder informarlo. */
  delimiter: string;
}

/**
 * Detecta el separador contando cual aparece mas en la primera linea.
 *
 * Es mas confiable que preguntarle al usuario: nadie sabe con que separador
 * exporto su Excel, y equivocarse produce un error incomprensible.
 */
function detectDelimiter(firstLine: string): string {
  const candidates = [";", ",", "\t", "|"];
  let best = ",";
  let bestCount = 0;

  for (const candidate of candidates) {
    // Se cuentan solo los que estan fuera de comillas.
    let count = 0;
    let inQuotes = false;
    for (let i = 0; i < firstLine.length; i++) {
      const ch = firstLine[i];
      if (ch === '"') inQuotes = !inQuotes;
      else if (ch === candidate && !inQuotes) count++;
    }
    if (count > bestCount) {
      bestCount = count;
      best = candidate;
    }
  }

  return best;
}

/** Normaliza un encabezado: sin BOM, sin acentos, minusculas, sin espacios. */
export function normalizeHeader(header: string): string {
  return header
    .replace(/^﻿/, "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

/**
 * Parsea un CSV completo.
 *
 * Maneja comillas dobles, comillas escapadas (`""`), saltos de linea dentro de
 * un campo entrecomillado y finales de linea CRLF.
 */
export function parseCsv(text: string): CsvTable {
  const clean = text.replace(/^﻿/, "");
  if (clean.trim() === "") return { headers: [], rows: [], delimiter: "," };

  const firstLineEnd = clean.search(/\r?\n/);
  const firstLine = firstLineEnd === -1 ? clean : clean.slice(0, firstLineEnd);
  const delimiter = detectDelimiter(firstLine);

  const records: string[][] = [];
  let field = "";
  let record: string[] = [];
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i]!;

    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          field += '"';
          i++; // comilla escapada
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      record.push(field);
      field = "";
    } else if (ch === "\n") {
      record.push(field);
      records.push(record);
      record = [];
      field = "";
    } else if (ch === "\r") {
      // Se ignora: el \n que sigue cierra la fila.
    } else {
      field += ch;
    }
  }

  // Ultima fila sin salto de linea final.
  if (field !== "" || record.length > 0) {
    record.push(field);
    records.push(record);
  }

  const headerRow = records.shift() ?? [];
  const headers = headerRow.map(normalizeHeader);

  const rows = records
    // Se descartan las filas totalmente vacias, que Excel agrega al final.
    .filter((r) => r.some((cell) => cell.trim() !== ""))
    .map((r) => {
      const obj: Record<string, string> = {};
      headers.forEach((h, i) => {
        obj[h] = (r[i] ?? "").trim();
      });
      return obj;
    });

  return { headers, rows, delimiter };
}

// ---------------------------------------------------------------------------
//  RESULTADO DE UNA IMPORTACION
// ---------------------------------------------------------------------------

export interface ImportIssue {
  /** Numero de fila en el archivo, contando el encabezado como 1. */
  row: number;
  message: string;
  /** Valor que causo el problema, para poder encontrarlo en el Excel. */
  value?: string;
}

export interface ImportResult {
  total: number;
  imported: number;
  skipped: number;
  issues: ImportIssue[];
  /** Filas que se importarian, en modo simulacion. */
  preview: Record<string, string>[];
}

/**
 * Encuentra el nombre real de una columna entre varios alias posibles.
 *
 * Nadie exporta con los nombres exactos que espera el sistema. Aceptar alias
 * ("telefono", "tel", "celular") ahorra que el operador tenga que renombrar
 * columnas en Excel antes de importar, que es donde la mayoria abandona.
 */
export function pick(
  row: Record<string, string>,
  aliases: string[],
): string {
  for (const alias of aliases) {
    const value = row[alias];
    if (value !== undefined && value.trim() !== "") return value.trim();
  }
  return "";
}
