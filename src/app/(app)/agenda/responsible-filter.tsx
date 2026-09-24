"use client";

import { useRouter } from "next/navigation";

/** Select que navega solo al elegir responsable. Filtro, no formulario. */
export function ResponsibleFilter({
  users,
  userId,
  baseHref,
}: {
  users: { id: string; fullName: string }[];
  userId: string;
  baseHref: string;
}) {
  const router = useRouter();
  return (
    <select
      defaultValue={userId}
      onChange={(e) => {
        const url = new URL(baseHref, window.location.origin);
        if (e.target.value === "todos") url.searchParams.delete("responsable");
        else url.searchParams.set("responsable", e.target.value);
        router.push(`${url.pathname}${url.search}`);
      }}
      className="h-[30px] rounded-lg border bg-[var(--surface)] px-2 text-xs"
      style={{ borderColor: "var(--border-strong)" }}
    >
      <option value="todos">Cualquier responsable</option>
      {users.map((u) => (
        <option key={u.id} value={u.id}>
          {u.fullName}
        </option>
      ))}
    </select>
  );
}
