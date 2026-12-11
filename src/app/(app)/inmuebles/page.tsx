import type { Metadata } from "next";
import Link from "next/link";
import { Building2, Plus, Search } from "lucide-react";
import { requireStaff } from "@/backend/auth/auth";
import { listProperties } from "@/backend/services/properties/portfolio";
import { formatMoney, sumBy } from "@/shared/utils/money";
import { PROPERTY_KIND_LABELS, type PropertyKind } from "@/shared/domain/enums";
import {
  Badge,
  Card,
  EmptyState,
  LinkButton,
  Meter,
  Money,
  PageHeader,
  Stat,
  Table,
  Td,
  Th,
  Tr,
} from "@/frontend/components/ui";

export const metadata: Metadata = { title: "Inmuebles" };

export default async function InmueblesPage({
  searchParams,
}: PageProps<"/inmuebles">) {
  const session = await requireStaff();
  const params = await searchParams;
  const search = typeof params.q === "string" ? params.q : "";

  const properties = await listProperties(session.orgId, search);

  const totalUnits = sumBy(properties, (p) => p.unitCount);
  const totalOccupied = sumBy(properties, (p) => p.occupiedCount);
  const totalRent = sumBy(properties, (p) => p.monthlyRentCents);
  const occupancy = totalUnits > 0 ? totalOccupied / totalUnits : 0;

  const money = (c: number) => formatMoney(c, { hideDecimals: true });

  return (
    <>
      <PageHeader
        title="Inmuebles"
        subtitle={`${properties.length} propiedades · ${totalUnits} unidades`}
        action={
          <LinkButton href="/inmuebles/nuevo" variant="primary">
            <Plus size={15} />
            Nuevo inmueble
          </LinkButton>
        }
      />

      <div className="stagger mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Propiedades" value={properties.length} hint={`${totalUnits} unidades`} />
        <Stat
          label="Ocupacion"
          value={`${(occupancy * 100).toFixed(0)}%`}
          hint={`${totalOccupied} de ${totalUnits} ocupadas`}
          tone={occupancy >= 0.9 ? "ok" : occupancy >= 0.7 ? "warn" : "danger"}
        />
        <Stat
          label="Unidades libres"
          value={sumBy(properties, (p) => p.availableCount)}
          hint="Disponibles para alquilar"
          tone={sumBy(properties, (p) => p.availableCount) > 0 ? "info" : "ok"}
        />
        <Stat
          label="Alquiler mensual"
          value={money(totalRent)}
          hint="Contratos vigentes"
          tone="accent"
        />
      </div>

      <div className="mb-4 flex justify-end">
        <form className="relative">
          <Search
            size={14}
            className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2"
            style={{ color: "var(--text-subtle)" }}
          />
          <input
            name="q"
            defaultValue={search}
            placeholder="Buscar por nombre, direccion o barrio"
            className="h-9 w-72 rounded-lg border bg-[var(--surface)] pl-9 text-sm placeholder:text-[var(--text-subtle)] focus:border-[var(--accent)] focus:outline-none"
            style={{ borderColor: "var(--border-strong)" }}
          />
        </form>
      </div>

      <Card>
        {properties.length === 0 ? (
          <EmptyState
            title="No hay inmuebles que coincidan"
            description={
              search
                ? "Proba cambiando la busqueda."
                : "Todavia no se cargo ninguna propiedad."
            }
            icon={<Building2 size={28} />}
            action={
              <LinkButton href="/inmuebles/nuevo" variant="primary">
                <Plus size={15} />
                Crear el primero
              </LinkButton>
            }
          />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Propiedad</Th>
                <Th>Tipo</Th>
                <Th>Propietarios</Th>
                <Th align="center">Unidades</Th>
                <Th>Ocupacion</Th>
                <Th align="right">Alquiler mensual</Th>
              </tr>
            </thead>
            <tbody>
              {properties.map((p) => (
                <Tr key={p.id}>
                  <Td>
                    <Link
                      href={`/inmuebles/${p.id}`}
                      className="text-[13px] font-medium hover:underline"
                    >
                      {p.name}
                    </Link>
                    <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                      {p.addressLine} {p.addressNumber ?? ""}
                      {p.neighborhood ? `, ${p.neighborhood}` : ""}
                    </p>
                  </Td>

                  <Td>
                    <Badge tone="neutral">
                      {PROPERTY_KIND_LABELS[p.kind as PropertyKind] ?? p.kind}
                    </Badge>
                  </Td>

                  <Td>
                    {p.ownerNames.length === 0 ? (
                      <span className="text-xs" style={{ color: "var(--text-subtle)" }}>
                        sin titular
                      </span>
                    ) : (
                      <span className="text-[13px]">
                        {p.ownerNames[0]}
                        {p.ownerNames.length > 1 ? (
                          <span style={{ color: "var(--text-muted)" }}>
                            {" "}
                            +{p.ownerNames.length - 1}
                          </span>
                        ) : null}
                      </span>
                    )}
                  </Td>

                  <Td align="center">
                    <span className="tnum text-[13px] font-medium">
                      {p.unitCount}
                    </span>
                    {p.availableCount > 0 ? (
                      <p className="tnum text-xs" style={{ color: "var(--info)" }}>
                        {p.availableCount} libre{p.availableCount > 1 ? "s" : ""}
                      </p>
                    ) : null}
                  </Td>

                  <Td className="w-40">
                    <Meter
                      value={p.occupancyRate}
                      tone={
                        p.occupancyRate >= 0.9
                          ? "ok"
                          : p.occupancyRate >= 0.5
                            ? "warn"
                            : "danger"
                      }
                      label={`${p.occupiedCount}/${p.unitCount}`}
                    />
                  </Td>

                  <Td align="right">
                    <Money className="text-[13px] font-medium">
                      {money(p.monthlyRentCents)}
                    </Money>
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  );
}
