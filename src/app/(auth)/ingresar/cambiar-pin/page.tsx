import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSession } from "@/backend/auth/auth";
import { ChangePinForm } from "./change-pin-form";

export const metadata: Metadata = { title: "Elegi tu PIN" };

/**
 * Primer ingreso con el PIN que genero la inmobiliaria: el inquilino elige el
 * suyo. El del equipo no deberia seguir sirviendo para entrar a una cuenta
 * ajena despues de haberlo pasado por WhatsApp.
 */
export default async function CambiarPinPage() {
  const session = await getSession();
  if (!session) redirect("/ingresar");
  // Es una pantalla del portal: el equipo cambia su contrasena en Mi cuenta.
  if (session.role !== "TENANT" && session.role !== "LANDLORD") redirect("/cuenta");

  return (
    <main className="flex min-h-screen items-center justify-center px-6 py-12">
      <div className="w-full max-w-sm">
        <p className="rise mb-8 font-serif text-[30px] leading-none tracking-tight italic">
          renta
        </p>

        <h1 className="rise font-serif text-3xl leading-tight">Elegi tu PIN</h1>
        <p className="rise mt-2 text-sm" style={{ color: "var(--text-muted)" }}>
          El PIN que te pasaron lo conoce quien te lo mando. Elegi uno tuyo para
          que solo vos puedas entrar.
        </p>

        <div className="mt-8">
          <ChangePinForm />
        </div>
      </div>
    </main>
  );
}
