import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { pendingTotpUserId } from "@/backend/auth/auth";
import { VerifyForm } from "./verify-form";

export const metadata: Metadata = { title: "Verificacion en dos pasos" };

export default async function VerificarPage() {
  // Sin la marca del primer paso no hay nada que verificar.
  if (!(await pendingTotpUserId())) redirect("/login");

  return (
    <main className="flex min-h-screen items-center justify-center px-6 py-12">
      <div className="w-full max-w-sm">
        <p className="rise mb-10 font-serif text-[30px] leading-none tracking-tight italic">renta</p>
        <h1 className="rise font-serif text-4xl leading-tight font-normal tracking-tight">
          Un paso <em>mas.</em>
        </h1>
        <p className="rise mt-3 text-sm" style={{ color: "var(--text-muted)" }}>
          Abri tu app de autenticacion (Google Authenticator, Authy o Microsoft Authenticator) y
          escribi el codigo de Renta.
        </p>
        <VerifyForm />
        <p className="mt-8 text-sm" style={{ color: "var(--text-muted)" }}>
          ¿Perdiste el celular? Pedile a un administrador que te restablezca la contrasena desde
          Equipo. <Link href="/login" className="font-medium underline underline-offset-4">Volver</Link>
        </p>
      </div>
    </main>
  );
}
