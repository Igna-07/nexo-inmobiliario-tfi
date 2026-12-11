import { redirect } from "next/navigation";
import { getSession } from "@/backend/auth/auth";
import "./print.css";

/**
 * Shell de los documentos imprimibles.
 *
 * Sin barra lateral ni navegacion: lo que se ve en pantalla es exactamente lo
 * que sale en papel. Se eligio HTML + CSS de impresion en vez de una libreria
 * de PDF por cuatro razones concretas:
 *
 *   1. Reutiliza el sistema de diseno que ya existe, sin mantener dos
 *      plantillas del mismo comprobante.
 *   2. No agrega dependencias pesadas: una libreria de PDF en el cliente son
 *        cientos de kilobytes que carga todo el mundo para imprimir de vez en
 *        cuando.
 *   3. El navegador ya sabe generar el PDF con Ctrl+P, con los margenes y el
 *      tamano de hoja del sistema operativo.
 *   4. Si mas adelante hace falta adjuntar el PDF a un email, se renderiza
 *      esta misma ruta del lado del servidor sin tocar la plantilla.
 */
export default async function PrintLayout({ children }: LayoutProps<"/">) {
  const session = await getSession();
  if (!session) redirect("/login");

  return <div className="print-root">{children}</div>;
}
