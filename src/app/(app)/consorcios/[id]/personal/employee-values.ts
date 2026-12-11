import { formatNumber } from "@/shared/utils/money";

/** Convierte el JSON de adicionales fijos en el texto del textarea, para precargar la edicion. */
export function extrasToLines(raw: string | null | undefined): string {
  if (!raw) return "";
  try {
    const arr = JSON.parse(raw) as { label: string; cents: number }[];
    return arr.map((e) => `${e.label}; ${formatNumber(e.cents)}`).join("\n");
  } catch {
    return "";
  }
}
