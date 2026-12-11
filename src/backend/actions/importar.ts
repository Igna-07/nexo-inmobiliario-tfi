"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/backend/auth/auth";
import {
  IMPORT_COLUMNS,
  runImport,
  sampleCsv,
  type ImportKind,
} from "@/backend/services/system/import";
import type { ImportResult } from "@/backend/services/system/csv";

export interface ImportState {
  ok?: boolean;
  error?: string;
  result?: ImportResult;
  kind?: ImportKind;
  dryRun?: boolean;
}

/** Tamano maximo del archivo. 5 MB son unas 50.000 filas: mas que suficiente. */
const MAX_BYTES = 5 * 1024 * 1024;

/**
 * Procesa un CSV subido.
 *
 * Exige rol ADMIN o MANAGER: una importacion mal hecha sobre una cartera real
 * puede pisar cientos de fichas, y deshacerla es mucho mas caro que evitarla.
 */
export async function importCsvAction(
  _prev: ImportState,
  formData: FormData,
): Promise<ImportState> {
  const session = await requireRole("ADMIN", "MANAGER");

  const kind = String(formData.get("kind") ?? "") as ImportKind;
  if (!(kind in IMPORT_COLUMNS)) {
    return { error: "Tipo de importacion invalido." };
  }

  const dryRun = formData.get("confirm") !== "true";
  const file = formData.get("file");

  if (!(file instanceof File) || file.size === 0) {
    return { error: "Elegi un archivo CSV.", kind };
  }
  if (file.size > MAX_BYTES) {
    return {
      error: `El archivo pesa ${(file.size / 1024 / 1024).toFixed(1)} MB y el maximo es 5 MB.`,
      kind,
    };
  }

  let text: string;
  try {
    text = await file.text();
  } catch {
    return { error: "No se pudo leer el archivo.", kind };
  }

  try {
    const result = await runImport({
      orgId: session.orgId,
      kind,
      text,
      dryRun,
    });

    if (!dryRun) {
      revalidatePath("/contactos");
      revalidatePath("/inmuebles");
      revalidatePath("/tablero");
    }

    return { ok: true, result, kind, dryRun };
  } catch (error) {
    return {
      error: error instanceof Error ? error.message : "Fallo la importacion.",
      kind,
    };
  }
}

/** Devuelve el CSV de ejemplo como texto, para copiarlo o bajarlo. */
export async function getSampleAction(kind: ImportKind): Promise<string> {
  await requireRole("ADMIN", "MANAGER");
  return sampleCsv(kind);
}
