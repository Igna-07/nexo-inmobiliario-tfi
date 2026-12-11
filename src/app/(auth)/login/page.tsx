import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSession } from "@/backend/auth/auth";
import Link from "next/link";
import { signupOpen } from "@/backend/services/organization/onboarding";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Ingresar" };

export default async function LoginPage({
  searchParams,
}: PageProps<"/login">) {
  // Quien ya tiene sesion no deberia ver el login.
  if (await getSession()) redirect("/tablero");

  const params = await searchParams;
  const expired = params.motivo === "sesion-invalida";

  return (
    <main className="grid min-h-screen lg:grid-cols-2">
      {/* Panel de credenciales */}
      <div className="flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-sm">
          <p className="rise mb-10 font-serif text-[30px] leading-none tracking-tight italic">
            renta
          </p>

          <p className="caps rise" style={{ color: "var(--text-subtle)" }}>
            CRM inmobiliario
          </p>
          <h1 className="rise mt-3 font-serif text-5xl leading-[1.02] font-normal tracking-tight">
            Cada consulta,
            <br />
            <em>su propiedad.</em>
          </h1>
          <p className="rise mt-3 text-sm" style={{ color: "var(--text-muted)" }}>
            Ventas, alquileres y administracion en un solo lugar.
          </p>

          {expired ? (
            <div
              className="mt-6 rounded-lg px-4 py-3 text-sm"
              style={{ background: "var(--warn-soft)", color: "var(--warn)" }}
            >
              Tu sesion dejo de ser valida porque la organizacion o el usuario
              ya no existen. Volve a ingresar.
            </div>
          ) : null}

          <div className="mt-8">
            <LoginForm />
          </div>

          {signupOpen() ? (
            <p className="mt-6 text-sm" style={{ color: "var(--text-muted)" }}>
              ¿Tu inmobiliaria todavia no usa Renta?{" "}
              <Link href="/registro" className="font-medium underline underline-offset-4">
                Crea la cuenta
              </Link>
            </p>
          ) : null}

          {/* Solo en desarrollo: en una instalacion real esto seria publicar la
              contrasena del administrador en la puerta de entrada. */}
          {process.env.NODE_ENV !== "production" ? (
            <div
              className="mt-8 rounded-lg border px-4 py-3 text-xs"
              style={{
                borderColor: "var(--border)",
                background: "var(--surface-2)",
                color: "var(--text-muted)",
              }}
            >
              <p className="font-medium" style={{ color: "var(--text)" }}>
                Cartera de demostracion
              </p>
              <p className="tnum mt-1.5">admin@renta.ar · demo1234</p>
            </div>
          ) : null}
        </div>
      </div>

      {/* Panel de presentacion. Se oculta en pantallas chicas: en un celular el
          espacio es para el formulario. */}
      <aside
        className="relative hidden overflow-hidden lg:block"
        style={{ background: "var(--side-bg)" }}
      >
        {/* Un plano de planta que se dibuja solo: la inmobiliaria trabaja
            con planos, no con degradados. Decorativo, oculto a lectores. */}
        <svg
          className="draw absolute inset-0 m-auto h-[70%] w-[80%]"
          viewBox="0 0 560 520"
          fill="none"
          stroke="#3a372f"
          strokeWidth="1.2"
          strokeLinecap="round"
          aria-hidden
        >
          <rect x="40" y="40" width="480" height="440" />
          <line x1="260" y1="40" x2="260" y2="300" />
          <line x1="40" y1="220" x2="260" y2="220" />
          <line x1="260" y1="300" x2="520" y2="300" />
          <line x1="380" y1="300" x2="380" y2="480" />
          <path d="M120 480 a40 40 0 0 1 40 -40" />
          <path d="M260 150 a36 36 0 0 0 36 36" />
          <path d="M380 400 a34 34 0 0 1 34 -34" />
        </svg>
        <div className="relative flex h-full flex-col justify-between p-12">
          <div />
          <div className="max-w-md">
            <p
              className="font-serif text-3xl leading-snug"
              style={{ color: "#f3f0e8" }}
            >
              Cada consulta encuentra su propiedad, cada propiedad sus
              interesados, y cada peso cobrado llega a su dueno.
            </p>
            <p
              className="mt-6 text-sm leading-relaxed"
              style={{ color: "#b8b1a2" }}
            >
              Publicaciones con ficha para compartir por WhatsApp, cruce
              automatico con las busquedas de tus clientes, operaciones de
              reserva a escritura. Y la administracion completa: ajuste por
              ICL con la serie del BCRA, cobranza y liquidacion auditadas.
            </p>
          </div>
          <dl className="grid grid-cols-3 gap-6">
            {[
              { k: "Comercial", v: "Venta y alquiler" },
              { k: "Indices", v: "BCRA" },
              { k: "Fondos de terceros", v: "Auditados" },
            ].map((item) => (
              <div key={item.k}>
                <dt
                  className="caps"
                  style={{ color: "#7e786b" }}
                >
                  {item.k}
                </dt>
                <dd
                  className="mt-1 text-sm font-medium"
                  style={{ color: "#ede8dc" }}
                >
                  {item.v}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </aside>
    </main>
  );
}
