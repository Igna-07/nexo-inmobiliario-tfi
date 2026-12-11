import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requireSession } from "@/backend/auth/auth";

export const metadata: Metadata = { title: "Portal" };

/**
 * Punto de entrada del portal.
 *
 * Manda a cada quien a lo suyo segun el rol. Existe para que el enlace del
 * email o del WhatsApp pueda ser siempre `/portal`, sin que la inmobiliaria
 * tenga que saber si el destinatario es inquilino o propietario.
 */
export default async function PortalIndexPage() {
  const session = await requireSession();

  if (session.role === "LANDLORD") redirect("/portal/propietario");
  if (session.role === "TENANT") redirect("/portal/inquilino");

  redirect("/tablero");
}
