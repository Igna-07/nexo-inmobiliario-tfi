import Link from "next/link";
import { KeyRound, LogOut, Phone } from "lucide-react";

/**
 * Encabezado del portal externo.
 *
 * Deliberadamente sin barra lateral ni menu de modulos: un inquilino entra a
 * ver cuanto debe y a bajar un recibo, no a navegar un sistema. Todo lo que
 * necesita cabe en una pantalla.
 *
 * El telefono de la inmobiliaria va visible SIEMPRE, tambien en telefono: la
 * mayoria de las visitas al portal terminan en una llamada, y en el celular es
 * donde el boton de llamar mas sirve. En pantalla chica queda solo el icono,
 * con area de toque de 44px.
 */
export function PortalHeader({
  orgName,
  orgPhone,
  userName,
  isOwner,
}: {
  orgName: string;
  orgPhone: string | null;
  userName: string;
  isOwner: boolean;
}) {
  return (
    <header
      className="sticky top-0 z-30 border-b"
      style={{ background: "var(--surface)", borderColor: "var(--border)" }}
    >
      <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3 px-5 py-3 lg:px-6">
        <div className="flex items-center gap-2.5">
          <span
            className="grid size-9 shrink-0 place-items-center rounded-lg text-sm font-bold text-white"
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

        <div className="flex items-center gap-1 sm:gap-2">
          <p className="mr-2 max-w-[9rem] truncate text-xs font-medium sm:max-w-none">
            {userName}
          </p>

          {orgPhone ? (
            <a
              href={`tel:${orgPhone.replace(/\s/g, "")}`}
              className="flex size-11 items-center justify-center gap-1.5 rounded-lg text-xs font-medium hover:bg-[var(--surface-2)] sm:w-auto sm:px-3"
              style={{ color: "var(--text-muted)" }}
              aria-label={`Llamar a ${orgName}`}
              title={`Llamar a ${orgPhone}`}
            >
              <Phone size={16} />
              <span className="hidden sm:inline">{orgPhone}</span>
            </a>
          ) : null}

          <Link
            href="/portal/cambiar-password"
            className="grid size-11 place-items-center rounded-lg hover:bg-[var(--surface-2)]"
            style={{ color: "var(--text-muted)" }}
            aria-label="Cambiar mi contrasena o mi PIN"
            title="Cambiar mi contrasena o mi PIN"
          >
            <KeyRound size={17} />
          </Link>

          <form action="/api/logout" method="post">
            <button
              type="submit"
              className="grid size-11 place-items-center rounded-lg hover:bg-[var(--surface-2)]"
              style={{ color: "var(--text-muted)" }}
              aria-label="Cerrar sesion"
              title="Cerrar sesion"
            >
              <LogOut size={17} />
            </button>
          </form>
        </div>
      </div>
    </header>
  );
}
