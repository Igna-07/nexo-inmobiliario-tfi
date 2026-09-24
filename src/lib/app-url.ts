import { headers } from "next/headers";

/**
 * URL base del sitio para armar links (emails, retorno de Mercado Pago,
 * calendario, webhooks).
 *
 * En produccion sale SIEMPRE de APP_URL y nunca del encabezado Host: un Host
 * manipulado podria meter un link a otro dominio adentro de un email
 * legitimo, o mandar al inquilino a otro sitio despues de pagar. Si falta
 * APP_URL en produccion se corta con un error claro en vez de adivinar.
 *
 * En desarrollo usa el Host del pedido (localhost o 127.0.0.1).
 */
export async function appUrl(): Promise<string> {
  const configured = process.env.APP_URL?.trim().replace(/\/+$/, "");
  if (configured) return configured;
  if (process.env.NODE_ENV === "production") {
    throw new Error("Falta APP_URL: es obligatoria en produccion para armar links.");
  }
  const host = (await headers()).get("host") ?? "localhost:3001";
  const local = host.startsWith("localhost") || host.startsWith("127.");
  return `${local ? "http" : "https"}://${host}`;
}
