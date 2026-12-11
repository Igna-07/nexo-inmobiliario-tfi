import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getSession } from "@/backend/auth/auth";
import { signupOpen } from "@/backend/services/organization/onboarding";
import { SignupForm } from "./signup-form";

export const metadata: Metadata = { title: "Crear cuenta" };

export default async function RegistroPage() {
  if (await getSession()) redirect("/tablero");

  return (
    <main className="flex min-h-screen items-center justify-center px-6 py-12">
      <div className="w-full max-w-sm">
        <p className="rise mb-10 font-serif text-[30px] leading-none tracking-tight italic">renta</p>
        <h1 className="rise font-serif text-4xl leading-tight font-normal tracking-tight">
          Tu inmobiliaria, <em>en marcha hoy.</em>
        </h1>
        <p className="rise mt-3 text-sm" style={{ color: "var(--text-muted)" }}>
          Creas la cuenta y entras directo. Despues cargas tus propiedades, contactos y contratos, o los
          importas desde una planilla.
        </p>

        {signupOpen() ? (
          <SignupForm />
        ) : (
          <p className="rise mt-8 text-sm" style={{ color: "var(--text-muted)" }}>
            Por ahora las cuentas nuevas se abren por invitacion. Escribinos y te pasamos un codigo.
          </p>
        )}

        <p className="mt-8 text-sm" style={{ color: "var(--text-muted)" }}>
          ¿Ya tenes cuenta?{" "}
          <Link href="/login" className="font-medium underline underline-offset-4">
            Ingresar
          </Link>
        </p>
      </div>
    </main>
  );
}
