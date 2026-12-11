import type { ReactNode } from "react";
import { PrintButton } from "./print-button";

/**
 * Piezas compartidas por los comprobantes imprimibles.
 *
 * Un recibo y una liquidacion tienen la misma anatomia: membrete de la
 * inmobiliaria, numero y fecha, a quien va dirigido, un detalle de conceptos y
 * un total. Compartir las piezas garantiza que los dos papeles que la
 * inmobiliaria entrega todos los meses se vean como emitidos por la misma
 * empresa.
 */

export interface OrgHeader {
  name: string;
  taxId: string | null;
  addressLine: string | null;
  city: string | null;
  province: string | null;
  email: string | null;
  phone: string | null;
}

export function DocumentHeader({
  org,
  title,
  number,
  date,
  subtitle,
}: {
  org: OrgHeader;
  title: string;
  number: string;
  date: string;
  subtitle?: string;
}) {
  return (
    <header
      className="avoid-break mb-8 flex items-start justify-between gap-8 border-b pb-6"
      style={{ borderColor: "var(--rule-strong)" }}
    >
      <div>
        <div className="flex items-center gap-2.5">
          <span
            className="grid size-9 place-items-center rounded-lg text-base font-bold text-white"
            style={{ background: "var(--brand)" }}
            aria-hidden
          >
            R
          </span>
          <div>
            <p className="text-base font-semibold tracking-tight">{org.name}</p>
            {org.taxId ? (
              <p className="text-xs" style={{ color: "var(--ink-soft)" }}>
                CUIT {org.taxId}
              </p>
            ) : null}
          </div>
        </div>

        <div
          className="mt-3 space-y-0.5 text-xs"
          style={{ color: "var(--ink-soft)" }}
        >
          {org.addressLine ? <p>{org.addressLine}</p> : null}
          {org.city ? (
            <p>
              {org.city}
              {org.province ? `, ${org.province}` : ""}
            </p>
          ) : null}
          {org.phone ? <p>{org.phone}</p> : null}
          {org.email ? <p>{org.email}</p> : null}
        </div>
      </div>

      <div className="shrink-0 text-right">
        <p
          className="text-xs font-semibold tracking-widest uppercase"
          style={{ color: "var(--ink-faint)" }}
        >
          {title}
        </p>
        <p className="tnum mt-1 text-xl font-bold tracking-tight">{number}</p>
        <p className="tnum mt-2 text-xs" style={{ color: "var(--ink-soft)" }}>
          {date}
        </p>
        {subtitle ? (
          <p className="mt-1 text-xs" style={{ color: "var(--ink-soft)" }}>
            {subtitle}
          </p>
        ) : null}
      </div>
    </header>
  );
}

/** Bloque de datos etiquetados. Para "recibimos de", "propiedad", etc. */
export function DocumentBlock({
  label,
  children,
  className,
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={className}>
      <p
        className="mb-1 text-[10px] font-semibold tracking-widest uppercase"
        style={{ color: "var(--ink-faint)" }}
      >
        {label}
      </p>
      <div className="text-sm">{children}</div>
    </div>
  );
}

/** Tabla de conceptos e importes. */
export function DocumentTable({
  columns,
  children,
}: {
  columns: { label: string; align?: "left" | "right" }[];
  children: ReactNode;
}) {
  return (
    <table className="w-full text-sm">
      <thead>
        <tr>
          {columns.map((c) => (
            <th
              key={c.label}
              className={`border-b px-0 py-2 text-[10px] font-semibold tracking-widest uppercase ${
                c.align === "right" ? "text-right" : "text-left"
              }`}
              style={{
                color: "var(--ink-faint)",
                borderColor: "var(--rule-strong)",
              }}
            >
              {c.label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>{children}</tbody>
    </table>
  );
}

export function DocumentRow({
  children,
  emphasis,
}: {
  children: ReactNode;
  emphasis?: boolean;
}) {
  return (
    <tr className={emphasis ? "font-semibold" : undefined}>{children}</tr>
  );
}

export function DocumentCell({
  children,
  align = "left",
  muted,
  colSpan,
}: {
  children?: ReactNode;
  align?: "left" | "right";
  muted?: boolean;
  colSpan?: number;
}) {
  return (
    <td
      colSpan={colSpan}
      className={`border-b py-2.5 ${align === "right" ? "text-right tnum" : ""}`}
      style={{
        borderColor: "var(--rule)",
        color: muted ? "var(--ink-soft)" : undefined,
      }}
    >
      {children}
    </td>
  );
}

/** Total destacado al pie del documento. */
export function DocumentTotal({
  label,
  value,
  note,
}: {
  label: string;
  value: string;
  note?: string;
}) {
  return (
    <div
      className="avoid-break mt-6 flex items-end justify-between gap-6 rounded-lg px-5 py-4"
      style={{ background: "#f0fdf9", border: "1px solid #b8e6dc" }}
    >
      <div>
        <p
          className="text-[10px] font-semibold tracking-widest uppercase"
          style={{ color: "var(--brand)" }}
        >
          {label}
        </p>
        {note ? (
          <p className="mt-1 text-xs" style={{ color: "var(--ink-soft)" }}>
            {note}
          </p>
        ) : null}
      </div>
      <p
        className="tnum text-2xl font-bold tracking-tight"
        style={{ color: "var(--brand)" }}
      >
        {value}
      </p>
    </div>
  );
}

/** Pie con lugar para firma y la leyenda legal. */
export function DocumentFooter({
  signatureLabel,
  legend,
}: {
  signatureLabel: string;
  legend?: string;
}) {
  return (
    <footer className="avoid-break mt-12">
      <div className="flex justify-end">
        <div className="w-64 text-center">
          <div
            className="mb-2 border-t"
            style={{ borderColor: "var(--rule-strong)" }}
          />
          <p className="text-xs" style={{ color: "var(--ink-soft)" }}>
            {signatureLabel}
          </p>
        </div>
      </div>

      {legend ? (
        <p
          className="mt-8 border-t pt-4 text-[10px] leading-relaxed"
          style={{ borderColor: "var(--rule)", color: "var(--ink-faint)" }}
        >
          {legend}
        </p>
      ) : null}
    </footer>
  );
}

/** Barra superior con el boton de imprimir y la vuelta al sistema. */
export function PrintBar({ backHref, backLabel }: { backHref: string; backLabel: string }) {
  return (
    <div className="print-bar">
      <a
        href={backHref}
        className="text-sm font-medium"
        style={{ color: "#4b5563" }}
      >
        &larr; {backLabel}
      </a>
      <PrintButton />
    </div>
  );
}
