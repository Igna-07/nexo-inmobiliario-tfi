import Link from "next/link";
import { KeyRound, LogOut, Phone } from "lucide-react";

/**
 * Encabezado del portal externo.
 *
 * Deliberadamente sin barra lateral ni menu de modulos: un inquilino entra a
 * ver cuanto debe y a bajar un recibo, no a navegar un sistema. Todo lo que
 * necesita cabe en una pantalla.
 *
 * El telefono de la inmobiliaria va visible arriba: la mayoria de las visitas
 * al portal terminan en una llamada, y esconder el contacto solo genera
 * frustracion.
 */
export function PortalHeader({
  orgName,
  orgPhone,
  orgEmail,
  userName,
  isOwner,
}: {
  orgName: string;
  orgPhone: string | null;
  orgEmail: string | null;
  userName: string;
  isOwner: boolean;
}) {
  return (
    <header
      className="border-b"
      style={{ background: "var(--surface)", borderColor: "var(--border)" }}
    >
      <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3 px-5 py-3.5 lg:px-6">
        <div className="flex items-center gap-2.5">
          <span
            className="grid size-8 shrink-0 place-items-center rounded-lg text-sm font-bold text-white"
            style={{ background: "var(--accent)" }}
            aria-hidden
          >
            R
          </span>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold tracking-tight">
              {orgName}
            </p>
            <p
              className="truncate text-[11px]"
              style={{ color: "var(--text-muted)" }}
            >
              {isOwner ? "Portal del propietario" : "Portal del inquilino"}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-4">
          {orgPhone ? (
            <a
              href={`tel:${orgPhone.replace(/\s/g, "")}`}
              className="hidden items-center gap-1.5 text-xs font-medium sm:flex"
              style={{ color: "var(--text-muted)" }}
            >
              <Phone size={13} />
              {orgPhone}
            </a>
          ) : null}

          <div className="text-right">
            <p className="text-xs font-medium">{userName}</p>
            {orgEmail ? (
              <p className="text-[11px]" style={{ color: "var(--text-subtle)" }}>
                {orgEmail}
              </p>
            ) : null}
          </div>

          <Link
            href="/portal/cambiar-password"
            className="grid size-8 place-items-center rounded-lg hover:bg-[var(--surface-2)]"
            style={{ color: "var(--text-muted)" }}
            aria-label="Cambiar contrasena"
            title="Cambiar contrasena"
          >
            <KeyRound size={15} />
          </Link>

          <form action="/api/logout" method="post">
            <button
              type="submit"
              className="grid size-8 place-items-center rounded-lg hover:bg-[var(--surface-2)]"
              style={{ color: "var(--text-muted)" }}
              aria-label="Cerrar sesion"
              title="Cerrar sesion"
            >
              <LogOut size={15} />
            </button>
          </form>
        </div>
      </div>
    </header>
  );
}
