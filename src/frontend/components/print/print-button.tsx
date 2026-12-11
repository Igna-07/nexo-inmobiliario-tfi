"use client";

import { Printer } from "lucide-react";

/**
 * Dispara el dialogo de impresion del navegador.
 *
 * Es el unico componente de cliente de todo el documento: el resto se renderiza
 * en el servidor. Imprimir es una accion del navegador, asi que no tiene
 * sentido resolverla del lado del servidor.
 */
export function PrintButton() {
  return (
    <button
      type="button"
      onClick={() => window.print()}
      className="inline-flex h-9 items-center gap-2 rounded-lg px-4 text-sm font-medium text-white"
      style={{ background: "#158172" }}
    >
      <Printer size={15} />
      Imprimir
    </button>
  );
}
