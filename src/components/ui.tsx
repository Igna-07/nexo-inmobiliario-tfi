import type { ReactNode } from "react";
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import Link from "next/link";

/** Une clases de Tailwind resolviendo conflictos (la ultima gana). */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/* ==========================================================================
   Primitivas de interfaz.
   Viven juntas a proposito: son chicas, se usan siempre en conjunto y tenerlas
   en un archivo evita veinte imports en cada pantalla.
   ========================================================================== */

// --- Superficies -----------------------------------------------------------

export function Card({
  children,
  className,
  as: Tag = "div",
}: {
  children: ReactNode;
  className?: string;
  as?: "div" | "section" | "article";
}) {
  return (
    <Tag
      className={cn(
        "rounded-2xl border bg-[var(--surface)] shadow-[var(--shadow-sm)]",
        className,
      )}
      style={{ borderColor: "var(--border)" }}
    >
      {children}
    </Tag>
  );
}

export function CardHeader({
  title,
  subtitle,
  action,
  className,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex items-start justify-between gap-4 border-b px-5 py-4",
        className,
      )}
      style={{ borderColor: "var(--border)" }}
    >
      <div className="min-w-0">
        <h2 className="font-serif text-lg leading-tight font-normal tracking-tight">
          {title}
        </h2>
        {subtitle ? (
          <p
            className="mt-0.5 text-xs"
            style={{ color: "var(--text-muted)" }}
          >
            {subtitle}
          </p>
        ) : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}

export function CardBody({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return <div className={cn("p-5", className)}>{children}</div>;
}

// --- Encabezado de pagina --------------------------------------------------

export function PageHeader({
  title,
  subtitle,
  action,
}: {
  title: string;
  subtitle?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="rise mb-7 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="font-serif text-3xl leading-[1.05] font-normal tracking-tight sm:text-4xl">
          {title}
        </h1>
        {subtitle ? (
          <p className="mt-1 text-sm" style={{ color: "var(--text-muted)" }}>
            {subtitle}
          </p>
        ) : null}
      </div>
      {action}
    </div>
  );
}

// --- Estados semanticos ----------------------------------------------------

export type Tone = "neutral" | "ok" | "warn" | "danger" | "info" | "accent";

const TONE_STYLE: Record<Tone, { bg: string; fg: string }> = {
  neutral: { bg: "var(--surface-2)", fg: "var(--text-muted)" },
  ok: { bg: "var(--ok-soft)", fg: "var(--ok)" },
  warn: { bg: "var(--warn-soft)", fg: "var(--warn)" },
  danger: { bg: "var(--danger-soft)", fg: "var(--danger)" },
  info: { bg: "var(--info-soft)", fg: "var(--info)" },
  accent: { bg: "var(--accent-soft)", fg: "var(--accent-text)" },
};

export function Badge({
  children,
  tone = "neutral",
  className,
}: {
  children: ReactNode;
  tone?: Tone;
  className?: string;
}) {
  const style = TONE_STYLE[tone];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium whitespace-nowrap",
        className,
      )}
      style={{ background: style.bg, color: style.fg }}
    >
      {children}
    </span>
  );
}

/** Punto de color. Para estados en listados densos donde un badge ocupa mucho. */
export function Dot({ tone = "neutral" }: { tone?: Tone }) {
  return (
    <span
      className="inline-block size-2 shrink-0 rounded-full"
      style={{ background: TONE_STYLE[tone].fg }}
    />
  );
}

// --- Acciones --------------------------------------------------------------

type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";

const BUTTON_BASE =
  "inline-flex items-center justify-center gap-2 rounded-lg text-sm font-medium transition-colors disabled:pointer-events-none disabled:opacity-50";

const BUTTON_SIZE = {
  sm: "h-8 px-3 text-xs",
  md: "h-9 px-3.5",
  lg: "h-10 px-4",
} as const;

function buttonClasses(variant: ButtonVariant, size: keyof typeof BUTTON_SIZE) {
  const variants: Record<ButtonVariant, string> = {
    primary:
      "bg-[var(--accent)] text-white hover:brightness-110 active:brightness-95",
    secondary:
      "border bg-[var(--surface)] hover:bg-[var(--surface-2)] text-[var(--text)]",
    ghost: "hover:bg-[var(--surface-2)] text-[var(--text-muted)]",
    danger: "bg-[var(--danger)] text-white hover:brightness-110",
  };
  return cn(BUTTON_BASE, BUTTON_SIZE[size], variants[variant]);
}

export function Button({
  children,
  variant = "primary",
  size = "md",
  className,
  type = "button",
  ...rest
}: {
  children: ReactNode;
  variant?: ButtonVariant;
  size?: keyof typeof BUTTON_SIZE;
} & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type={type}
      className={cn(buttonClasses(variant, size), className)}
      {...rest}
    >
      {children}
    </button>
  );
}

export function LinkButton({
  children,
  href,
  variant = "secondary",
  size = "md",
  className,
}: {
  children: ReactNode;
  href: string;
  variant?: ButtonVariant;
  size?: keyof typeof BUTTON_SIZE;
  className?: string;
}) {
  return (
    <Link href={href} className={cn(buttonClasses(variant, size), className)}>
      {children}
    </Link>
  );
}

// --- Tablas ----------------------------------------------------------------

export function Table({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className="overflow-x-auto">
      <table className={cn("w-full text-sm", className)}>{children}</table>
    </div>
  );
}

export function Th({
  children,
  align = "left",
  className,
}: {
  children?: ReactNode;
  align?: "left" | "right" | "center";
  className?: string;
}) {
  return (
    <th
      className={cn(
        "border-b px-4 py-2.5 text-xs font-medium tracking-wide uppercase whitespace-nowrap",
        align === "right" && "text-right",
        align === "center" && "text-center",
        align === "left" && "text-left",
        className,
      )}
      style={{ color: "var(--text-subtle)", borderColor: "var(--border)" }}
    >
      {children}
    </th>
  );
}

export function Td({
  children,
  align = "left",
  className,
  colSpan,
}: {
  children?: ReactNode;
  align?: "left" | "right" | "center";
  className?: string;
  colSpan?: number;
}) {
  return (
    <td
      colSpan={colSpan}
      className={cn(
        "border-b px-4 py-2.5 align-middle",
        align === "right" && "text-right",
        align === "center" && "text-center",
        className,
      )}
      style={{ borderColor: "var(--border)" }}
    >
      {children}
    </td>
  );
}

export function Tr({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <tr className={cn("hover:bg-[var(--surface-2)]", className)}>{children}</tr>
  );
}

/** Celda de importe: alineada a la derecha y en cifras tabulares. */
export function Money({
  children,
  className,
  tone,
}: {
  children: ReactNode;
  className?: string;
  tone?: Tone;
}) {
  return (
    <span
      className={cn("tnum", className)}
      style={tone ? { color: TONE_STYLE[tone].fg } : undefined}
    >
      {children}
    </span>
  );
}

// --- Estados vacios --------------------------------------------------------

export function EmptyState({
  title,
  description,
  action,
  icon,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  icon?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      {icon ? (
        <div className="mb-3" style={{ color: "var(--text-subtle)" }}>
          {icon}
        </div>
      ) : null}
      <p className="text-sm font-medium">{title}</p>
      {description ? (
        <p
          className="mt-1 max-w-sm text-sm"
          style={{ color: "var(--text-muted)" }}
        >
          {description}
        </p>
      ) : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

// --- Metricas --------------------------------------------------------------

export function Stat({
  label,
  value,
  hint,
  tone,
  icon,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  tone?: Tone;
  icon?: ReactNode;
}) {
  return (
    <Card className="lift h-full p-5">
      <div className="flex items-start justify-between gap-3">
        <p className="caps" style={{ color: "var(--text-subtle)" }}>
          {label}
        </p>
        {icon ? (
          <span style={{ color: tone ? TONE_STYLE[tone].fg : "var(--text-subtle)" }}>
            {icon}
          </span>
        ) : null}
      </div>
      <p
        className="tnum mt-3 font-serif text-4xl leading-none font-normal tracking-tight"
        style={tone ? { color: TONE_STYLE[tone].fg } : undefined}
      >
        {value}
      </p>
      {hint ? (
        <p className="mt-1 text-xs" style={{ color: "var(--text-muted)" }}>
          {hint}
        </p>
      ) : null}
    </Card>
  );
}

// --- Formularios -----------------------------------------------------------

export function Field({
  label,
  hint,
  error,
  children,
  className,
}: {
  label: string;
  hint?: string;
  error?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <label className={cn("block", className)}>
      <span className="mb-1.5 block text-xs font-medium">{label}</span>
      {children}
      {error ? (
        <span
          className="mt-1 block text-xs"
          style={{ color: "var(--danger)" }}
        >
          {error}
        </span>
      ) : hint ? (
        <span
          className="mt-1 block text-xs"
          style={{ color: "var(--text-muted)" }}
        >
          {hint}
        </span>
      ) : null}
    </label>
  );
}

export const inputClasses = cn(
  "block w-full rounded-lg border bg-[var(--surface)] px-3 py-2 text-sm",
  "placeholder:text-[var(--text-subtle)]",
  // Sin `focus:outline-none`: el anillo global de `:focus-visible` tiene que
  // poder dibujarse (globals.css). Era la razon por la que ningun campo de la
  // app mostraba foco.
  "focus:border-[var(--accent)]",
  "disabled:opacity-60",
);

export function Input(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      {...props}
      className={cn(inputClasses, props.className)}
      style={{ borderColor: "var(--border-strong)", ...props.style }}
    />
  );
}

export function Select(props: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      {...props}
      className={cn(inputClasses, props.className)}
      style={{ borderColor: "var(--border-strong)", ...props.style }}
    />
  );
}

// --- Avisos ----------------------------------------------------------------

export function Alert({
  tone = "info",
  title,
  children,
}: {
  tone?: Tone;
  title?: string;
  children: ReactNode;
}) {
  const style = TONE_STYLE[tone];
  return (
    <div
      className="rounded-lg px-4 py-3 text-sm"
      style={{ background: style.bg, color: style.fg }}
    >
      {title ? <p className="font-semibold">{title}</p> : null}
      <div className={title ? "mt-0.5" : undefined}>{children}</div>
    </div>
  );
}

/** Barra de progreso simple. Para cobrabilidad y ocupacion. */
export function Meter({
  value,
  tone = "accent",
  label,
}: {
  /** 0 a 1. */
  value: number;
  tone?: Tone;
  label?: string;
}) {
  const pct = Math.max(0, Math.min(1, value)) * 100;
  return (
    <div>
      {label ? (
        <div className="mb-1 flex justify-between text-xs">
          <span style={{ color: "var(--text-muted)" }}>{label}</span>
          <span className="tnum font-medium">{pct.toFixed(1)}%</span>
        </div>
      ) : null}
      <div
        className="h-1.5 w-full overflow-hidden rounded-full"
        style={{ background: "var(--border)" }}
        role="meter"
        aria-valuenow={Math.round(pct)}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={label ?? "Progreso"}
      >
        <div
          className="h-full rounded-full transition-[width]"
          style={{ width: `${pct}%`, background: TONE_STYLE[tone].fg }}
        />
      </div>
    </div>
  );
}
