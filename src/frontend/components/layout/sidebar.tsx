"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import * as icons from "lucide-react";
import { cn } from "@/frontend/components/ui";
import { NAV_GROUPS, canSeeModule, isAvailable, type NavItem } from "@/frontend/config/navigation";
import { OPEN_SEARCH_EVENT } from "@/frontend/components/search-palette";

const openSearch = () => window.dispatchEvent(new Event(OPEN_SEARCH_EVENT));

/**
 * Barra lateral del panel.
 *
 * Muestra los doce modulos aunque solo algunos esten construidos: un operador
 * que evalua el sistema tiene que ver el alcance completo, y marcar lo que
 * falta con "pronto" es mas honesto que esconderlo y que despues aparezca.
 */
export function Sidebar({
  orgName,
  userName,
  userRole,
  role,
}: {
  orgName: string;
  userName: string;
  userRole: string;
  /** Codigo del rol (ADMIN, AGENT...): decide que modulos se ven. */
  role: string;
}) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  return (
    <>
      {/* Barra superior en mobile */}
      <div
        className="sticky top-0 z-30 flex items-center gap-3 border-b px-4 py-3 lg:hidden"
        style={{ background: "var(--surface)", borderColor: "var(--border)" }}
      >
        <button
          onClick={() => setOpen((v) => !v)}
          className="grid size-9 place-items-center rounded-lg border"
          style={{ borderColor: "var(--border-strong)" }}
          aria-label={open ? "Cerrar menu" : "Abrir menu"}
          aria-expanded={open}
        >
          {open ? <icons.X size={18} /> : <icons.Menu size={18} />}
        </button>
        <Brand orgName={orgName} />
        <button
          type="button"
          onClick={openSearch}
          className="ml-auto grid size-9 place-items-center rounded-lg border"
          style={{ borderColor: "var(--border-strong)" }}
          aria-label="Buscar"
        >
          <icons.Search size={17} />
        </button>
      </div>

      <aside
        className={cn(
          "z-20 w-64 shrink-0",
          "lg:sticky lg:top-0 lg:block lg:h-screen",
          open ? "fixed inset-y-0 left-0 block" : "hidden",
        )}
        style={{ background: "var(--side-bg)", color: "var(--side-text)" }}
      >
        <div className="flex h-full flex-col">
          <div className="hidden px-5 pt-7 pb-4 lg:block">
            <Brand orgName={orgName} dark />
          </div>

          <nav className="flex-1 overflow-y-auto px-3 py-4">
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                openSearch();
              }}
              className="mb-5 flex w-full items-center gap-2.5 rounded-lg border px-2.5 py-2 text-xs transition-colors hover:bg-[var(--side-hover)]"
              style={{ borderColor: "var(--side-border)", color: "var(--side-subtle)" }}
            >
              <icons.Search size={14} />
              Buscar
              <kbd className="ml-auto text-[10px]">Ctrl K</kbd>
            </button>
            {NAV_GROUPS.map((g) => ({ ...g, items: g.items.filter((i) => canSeeModule(i.href, role)) }))
              .filter((g) => g.items.length > 0)
              .map((group) => (
              <div key={group.label} className="mb-5">
                <p
                  className="caps mb-1.5 px-2 text-[10px]"
                  style={{ color: "var(--side-subtle)" }}
                >
                  {group.label}
                </p>
                <ul className="space-y-0.5">
                  {group.items.map((item) => (
                    <li key={item.href}>
                      <NavLink
                        item={item}
                        active={
                          pathname === item.href ||
                          pathname.startsWith(`${item.href}/`)
                        }
                        onNavigate={() => setOpen(false)}
                      />
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>

          <div
            className="border-t px-3 py-3"
            style={{ borderColor: "var(--side-border)" }}
          >
            <div className="flex items-center gap-2.5 px-2 py-1.5">
              <span
                className="grid size-8 shrink-0 place-items-center rounded-full text-xs font-semibold"
                style={{ background: "var(--side-border)", color: "var(--side-active-bg)" }}
                aria-hidden
              >
                {initials(userName)}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-medium" style={{ color: "var(--side-active-bg)" }}>
                  {userName}
                </p>
                <p className="truncate text-[11px]" style={{ color: "var(--side-subtle)" }}>
                  {userRole} ·{" "}
                  <Link href="/cuenta" className="underline-offset-2 hover:underline" onClick={() => setOpen(false)}>
                    Mi cuenta
                  </Link>
                </p>
              </div>
            </div>
            <form action="/api/logout" method="post" className="mt-1">
              <button
                type="submit"
                className="flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-xs font-medium transition-colors hover:bg-[var(--side-hover)]"
                style={{ color: "var(--side-text)" }}
              >
                <icons.LogOut size={15} />
                Cerrar sesion
              </button>
            </form>
          </div>
        </div>
      </aside>

      {open ? (
        <div
          className="fixed inset-0 z-10 bg-black/30 lg:hidden"
          onClick={() => setOpen(false)}
          aria-hidden
        />
      ) : null}
    </>
  );
}

function NavLink({
  item,
  active,
  onNavigate,
}: {
  item: NavItem;
  active: boolean;
  onNavigate: () => void;
}) {
  const Icon = (icons as unknown as Record<string, icons.LucideIcon>)[
    item.icon
  ];
  const available = isAvailable(item);

  const content = (
    <>
      {Icon ? <Icon size={16} className="shrink-0" /> : null}
      <span className="flex-1 truncate">{item.label}</span>
      {!available ? (
        <span
          className="rounded px-1.5 py-0.5 text-[10px] font-medium"
          style={{ background: "var(--side-hover)", color: "var(--side-subtle)" }}
        >
          Fase {item.phase}
        </span>
      ) : null}
    </>
  );

  const base =
    "flex items-center gap-2.5 rounded-lg px-2 py-2 text-[13px] font-medium transition-colors";

  if (!available) {
    return (
      <span
        className={cn(base, "cursor-not-allowed opacity-50")}
        style={{ color: "var(--side-subtle)" }}
        title={`${item.description ?? item.label} - se construye en la fase ${item.phase}`}
      >
        {content}
      </span>
    );
  }

  return (
    <Link
      href={item.href}
      onClick={onNavigate}
      className={cn(base, !active && "hover:bg-[var(--side-hover)] hover:text-[var(--side-active-bg)]")}
      style={
        active
          ? { background: "var(--side-active-bg)", color: "var(--side-active-fg)", fontWeight: 600 }
          : { color: "var(--side-text)" }
      }
      aria-current={active ? "page" : undefined}
    >
      {content}
    </Link>
  );
}

/** Marca: la palabra en serif cursiva, como un sello. Sin logo inventado. */
function Brand({ orgName, dark }: { orgName: string; dark?: boolean }) {
  return (
    <div className="min-w-0">
      <p
        className="font-serif text-[28px] leading-none tracking-tight italic"
        style={{ color: dark ? "var(--side-active-bg)" : "var(--text)" }}
      >
        renta
      </p>
      <p
        className="caps mt-1.5 truncate text-[9px]"
        style={{ color: dark ? "var(--side-subtle)" : "var(--text-muted)" }}
      >
        {orgName}
      </p>
    </div>
  );
}

function initials(name: string) {
  return name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");
}
