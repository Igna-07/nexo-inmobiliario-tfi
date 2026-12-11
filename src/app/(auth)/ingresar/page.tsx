import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { KeyRound, ShieldCheck, Smartphone } from "lucide-react";
import { getSession, homeFor } from "@/backend/auth/auth";
import { PinForm } from "./pin-form";

export const metadata: Metadata = {
  title: "Ingresar con PIN",
  description: "Entra a tu cuenta de inquilino con tu documento y tu PIN.",
};

/**
 * La puerta de entrada de los inquilinos: una sola direccion para todos, cada
 * uno con su documento y su PIN.
 *
 * El equipo de la inmobiliaria entra por /login con email y contrasena; el
 * link esta abajo por si alguien cae en la pantalla equivocada.
 */
export default async function IngresarPage() {
  const session = await getSession();
  if (session) redirect(homeFor(session.role));

  return (
    <main className="grid min-h-screen lg:grid-cols-2">
      <div className="flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-sm">
          <p className="rise mb-10 font-serif text-[30px] leading-none tracking-tight italic">
            renta
          </p>

          <p className="caps rise" style={{ color: "var(--text-subtle)" }}>
            Portal del inquilino
          </p>
          <h1 className="rise mt-3 font-serif text-5xl leading-[1.02] font-normal tracking-tight">
            Tu alquiler,
            <br />
            <em>a mano.</em>
          </h1>
          <p className="rise mt-3 text-sm" style={{ color: "var(--text-muted)" }}>
            Entra con tu documento y el PIN que te paso la inmobiliaria.
          </p>

          <div className="mt-8">
            <PinForm />
          </div>

          <p className="mt-6 text-xs leading-relaxed" style={{ color: "var(--text-subtle)" }}>
            ¿No tenes PIN o te olvidaste? Pediselo a tu inmobiliaria: te genera
            uno nuevo en el momento. Nadie puede ver el tuyo, ni ellos.
          </p>

          <p className="mt-6 border-t pt-6 text-sm" style={{ borderColor: "var(--border)", color: "var(--text-muted)" }}>
            ¿Trabajas en la inmobiliaria?{" "}
            <Link href="/login" className="font-medium underline underline-offset-4">
              Entra con tu email
            </Link>
          </p>
        </div>
      </div>

      {/* Panel de presentacion. Se oculta en pantallas chicas: en un celular el
          espacio es para el formulario. */}
      <div
        className="hidden flex-col justify-center gap-8 px-12 lg:flex"
        style={{ background: "var(--surface-2)" }}
      >
        <div className="max-w-md space-y-7">
          {[
            {
              icon: <KeyRound size={18} />,
              title: "Un PIN propio",
              body: "Seis numeros tuyos. Lo podes cambiar cuando quieras desde el portal.",
            },
            {
              icon: <Smartphone size={18} />,
              title: "Desde el celular",
              body: "Tu saldo, tus vencimientos, tus recibos y tus reclamos, sin instalar nada.",
            },
            {
              icon: <ShieldCheck size={18} />,
              title: "Solo lo tuyo",
              body: "Ves unicamente tus contratos y tus pagos. Nadie mas ve los tuyos.",
            },
          ].map((item) => (
            <div key={item.title} className="flex gap-4">
              <span
                className="grid size-9 shrink-0 place-items-center rounded-lg"
                style={{ background: "var(--accent-soft)", color: "var(--accent-text)" }}
              >
                {item.icon}
              </span>
              <div>
                <p className="text-sm font-medium">{item.title}</p>
                <p className="mt-1 text-sm" style={{ color: "var(--text-muted)" }}>
                  {item.body}
                </p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </main>
  );
}
