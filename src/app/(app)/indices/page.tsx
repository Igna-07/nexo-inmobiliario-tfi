import type { Metadata } from "next";
import { requireStaff } from "@/backend/auth/auth";
import { db } from "@/backend/database/db";
import { getSeriesStatus } from "@/backend/services/rentals/index-import";
import { addMonths, formatDate, toDateInput, today } from "@/shared/utils/dates";
import { INDEX_KIND_LABELS } from "@/shared/domain/enums";
import {
  Alert,
  Badge,
  Card,
  CardBody,
  CardHeader,
  Money,
  PageHeader,
  Stat,
  Table,
  Td,
  Th,
  Tr,
} from "@/frontend/components/ui";
import { SeriesChart } from "./series-chart";
import { ImportButton } from "./import-button";
import { AdjustmentCalculator } from "./calculator";
import { IndexValueManager, type ValueRow } from "./value-manager";
import {
  MANUAL_INDEX_KINDS,
  formatIndexValue,
  indexStaleState,
  toIndexValueInput,
} from "@/shared/validation/index-value";

export const metadata: Metadata = { title: "Indices" };

export default async function IndicesPage() {
  const session = await requireStaff();

  const now = today();

  // La serie es global por pais, no por inmobiliaria (IndexValue no tiene
  // orgId: lo que publica el BCRA es el mismo numero para todos). Se lee el
  // pais de la organizacion y no una constante "AR" porque las acciones de
  // carga y borrado guardan con ese mismo pais: si la pantalla mostrara AR y la
  // accion escribiera otro pais, el boton de borrar apuntaria a una fila que no
  // existe.
  const org = await db.organization.findUnique({
    where: { id: session.orgId },
    select: { countryCode: true },
  });
  const countryCode = org?.countryCode ?? "AR";

  const status = await getSeriesStatus(countryCode);

  // Ultimos dos años de ICL para el grafico. Se toma un valor por mes: 730
  // puntos diarios en un SVG de 700 px de ancho serian ruido, no informacion.
  const [iclSeries, latestValues, latestUva] = await Promise.all([
    db.indexValue.findMany({
      where: {
        countryCode,
        kind: "ICL",
        date: { gte: addMonths(now, -24) },
      },
      orderBy: { date: "asc" },
      select: { date: true, value: true },
    }),
    db.indexValue.findMany({
      where: { countryCode, kind: "ICL", date: { lte: now } },
      orderBy: { date: "desc" },
      take: 20,
      select: { date: true, value: true },
    }),
    db.indexValue.findFirst({
      where: { countryCode, kind: "UVA", date: { lte: now } },
      orderBy: { date: "desc" },
      select: { date: true, value: true },
    }),
  ]);

  // Ultimos valores de cada serie, para poder corregirlos o borrarlos desde la
  // misma pantalla. Seis por indice alcanzan: lo que se arregla es casi siempre
  // lo que se acaba de cargar mal.
  const recentByKind = await Promise.all(
    MANUAL_INDEX_KINDS.map((kind) =>
      db.indexValue.findMany({
        where: { countryCode, kind },
        orderBy: { date: "desc" },
        take: 6,
        select: { id: true, kind: true, date: true, value: true, source: true },
      }),
    ),
  );

  const editableRows: ValueRow[] = recentByKind.flat().map((v) => ({
    id: v.id,
    kind: v.kind,
    dateInput: toDateInput(v.date),
    dateLabel: formatDate(v.date),
    valueLabel: formatIndexValue(v.value),
    valueInput: toIndexValueInput(v.value),
    source: v.source,
  }));

  const monthly = pickMonthly(iclSeries);

  // Estado de TODAS las series, incluidas las que no tienen ningun valor: un
  // indice sin datos no aparece en el groupBy y es justamente el caso mas grave
  // (un contrato en IPC sin un solo valor cargado no se puede ajustar nunca).
  const byKind = new Map(status.map((s) => [s.kind, s]));
  const seriesRows = MANUAL_INDEX_KINDS.map((kind) => {
    const s = byKind.get(kind);
    return {
      kind,
      count: s?.count ?? 0,
      firstDate: s?.firstDate ?? null,
      lastDate: s?.lastDate ?? null,
      state: indexStaleState(kind, s?.lastDate ?? null, now),
    };
  });

  const problems = seriesRows.filter(
    (r) => r.state.tone === "danger" || r.state.tone === "neutral",
  );

  // Variacion interanual: el numero que un operador usa para explicarle a un
  // propietario por que el alquiler sube lo que sube.
  const last = latestValues[0];
  const yearAgo = iclSeries.find((v) => v.date >= addMonths(now, -12));
  const yoy =
    last && yearAgo && yearAgo.value > 0 ? last.value / yearAgo.value - 1 : null;

  return (
    <>
      <PageHeader
        title="Indices"
        subtitle="Series oficiales que alimentan el motor de ajuste"
        action={<ImportButton />}
      />

      {problems.length > 0 ? (
        <div className="mb-6">
          <Alert
            tone="danger"
            title={
              problems.length === 1
                ? `Hay un indice sin valores al dia: ${problems[0]!.kind}`
                : `Hay ${problems.length} indices sin valores al dia`
            }
          >
            <ul className="mt-1 space-y-1">
              {problems.map((p) => (
                <li key={p.kind}>
                  <strong>{p.kind}:</strong> {p.state.label}. {p.state.detail}
                </li>
              ))}
            </ul>
          </Alert>
        </div>
      ) : null}

      <div className="stagger mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat
          label="ICL de hoy"
          value={last ? last.value.toFixed(2) : "—"}
          hint={last ? `al ${formatDate(last.date)}` : "sin datos"}
          tone="accent"
        />
        <Stat
          label="Variacion interanual"
          value={yoy !== null ? `${(yoy * 100).toFixed(1)}%` : "—"}
          hint="ICL de los ultimos 12 meses"
        />
        <Stat
          label="UVA de hoy"
          value={
            latestUva
              ? latestUva.value.toLocaleString("es-AR", {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })
              : "—"
          }
          hint={latestUva ? `al ${formatDate(latestUva.date)}` : "sin datos"}
        />
        <Stat
          label="Valores cargados"
          value={status.reduce((acc, s) => acc + s.count, 0).toLocaleString("es-AR")}
          hint={`${status.length} series`}
        />
      </div>

      <div className="grid gap-6 xl:grid-cols-3">
        <div className="space-y-6 xl:col-span-2">
          <Card>
            <CardHeader
              title="Evolucion del ICL"
              subtitle="Ultimos 24 meses · base 30/6/2020 = 1"
            />
            <CardBody>
              <SeriesChart
                points={monthly.map((p) => ({
                  date: p.date.toISOString().slice(0, 10),
                  value: p.value,
                }))}
              />
            </CardBody>
          </Card>

          <Card>
            <CardHeader
              title="Estado de las series"
              subtitle="Fuente y cobertura de cada indice"
            />
            <Table>
              <thead>
                <tr>
                  <Th>Indice</Th>
                  <Th align="right">Valores</Th>
                  <Th align="right">Desde</Th>
                  <Th align="right">Hasta</Th>
                  <Th>Estado</Th>
                </tr>
              </thead>
              <tbody>
                {seriesRows.map((s) => (
                  <Tr key={s.kind}>
                    <Td>
                      <p className="text-[13px] font-medium">{s.kind}</p>
                      <p
                        className="text-xs"
                        style={{ color: "var(--text-muted)" }}
                      >
                        {INDEX_KIND_LABELS[s.kind]}
                      </p>
                    </Td>
                    <Td align="right">
                      <Money className="text-[13px]">
                        {s.count.toLocaleString("es-AR")}
                      </Money>
                    </Td>
                    <Td align="right">
                      <span className="tnum text-[13px]">
                        {formatDate(s.firstDate)}
                      </span>
                    </Td>
                    <Td align="right">
                      <span className="tnum text-[13px]">
                        {formatDate(s.lastDate)}
                      </span>
                    </Td>
                    <Td>
                      <Badge tone={s.state.tone}>{s.state.label}</Badge>
                    </Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
            <div
              className="border-t px-5 py-3 text-xs"
              style={{ borderColor: "var(--border)", color: "var(--text-muted)" }}
            >
              ICL y UVA se descargan de la API v4.0 del BCRA. El IPC lo publica
              el INDEC, que no expone una API equivalente: se carga a mano con
              el formulario de abajo, igual que el CER y el CVS.
            </div>
          </Card>

          <IndexValueManager
            kinds={MANUAL_INDEX_KINDS.map((kind) => ({
              kind,
              label: INDEX_KIND_LABELS[kind],
            }))}
            rows={editableRows}
            defaultDate={toDateInput(now)}
          />

          <Card>
            <CardHeader
              title="Ultimos valores del ICL"
              subtitle="Tal como los publica el BCRA"
            />
            <Table>
              <thead>
                <tr>
                  <Th>Fecha</Th>
                  <Th align="right">Valor</Th>
                  <Th align="right">Variacion diaria</Th>
                </tr>
              </thead>
              <tbody>
                {latestValues.map((v, i) => {
                  const prev = latestValues[i + 1];
                  const change =
                    prev && prev.value > 0 ? v.value / prev.value - 1 : null;
                  return (
                    <Tr key={v.date.toISOString()}>
                      <Td>
                        <span className="tnum text-[13px]">
                          {formatDate(v.date)}
                        </span>
                      </Td>
                      <Td align="right">
                        <Money className="text-[13px] font-medium">
                          {v.value.toFixed(2)}
                        </Money>
                      </Td>
                      <Td align="right">
                        {change !== null ? (
                          <Money className="text-xs" tone="accent">
                            +{(change * 100).toFixed(3)}%
                          </Money>
                        ) : (
                          <span
                            className="text-xs"
                            style={{ color: "var(--text-subtle)" }}
                          >
                            —
                          </span>
                        )}
                      </Td>
                    </Tr>
                  );
                })}
              </tbody>
            </Table>
          </Card>
        </div>

        <div>
          <AdjustmentCalculator
            defaultFrom={addMonths(now, -12).toISOString().slice(0, 10)}
            defaultTo={now.toISOString().slice(0, 10)}
          />
        </div>
      </div>
    </>
  );
}

/**
 * Reduce una serie diaria a un punto por mes (el ultimo de cada mes).
 *
 * Dibujar 730 puntos en un grafico de 700 px de ancho no agrega informacion: el
 * ICL es monotono creciente y lo que importa es la pendiente.
 */
function pickMonthly(series: { date: Date; value: number }[]) {
  const byMonth = new Map<string, { date: Date; value: number }>();
  for (const point of series) {
    const key = `${point.date.getUTCFullYear()}-${point.date.getUTCMonth()}`;
    const existing = byMonth.get(key);
    if (!existing || point.date > existing.date) byMonth.set(key, point);
  }
  return [...byMonth.values()].sort(
    (a, b) => a.date.getTime() - b.date.getTime(),
  );
}
