import Link from "next/link";
import { getTrustCheck } from "@/backend/services/finance/accounting";
import { formatMoney } from "@/shared/utils/money";
import { Alert, Card, CardBody, CardHeader, Table, Td, Th, Tr } from "@/frontend/components/ui";

/**
 * Control de fondos de terceros (ROADMAP 3.3). Es la vista por defecto de la
 * pantalla: para quien administra plata ajena, esto importa mas que cualquier
 * balance tecnico.
 *
 * Dos tarjetas porque son dos preguntas distintas (ver el comentario de
 * `getTrustCheck` en accounting.ts): una es "¿el libro esta bien llevado?" y la
 * otra es "¿hay plata de verdad para lo que hay que girar?". Mezclarlas
 * confunde una cartera sana (con cuotas impagas, que es normal) con una que
 * tiene un problema real.
 */
export async function FondosView({ orgId }: { orgId: string }) {
  const trust = await getTrustCheck(orgId);
  const money = (c: number) => formatMoney(c);

  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader
            title="Integridad estructural"
            subtitle="¿El libro esta bien llevado?"
          />
          <CardBody>
            <p className="mb-4 text-xs" style={{ color: "var(--text-muted)" }}>
              Todo lo que se administra a nombre de un propietario o un
              consorcio (cobrado o todavia por cobrar) tiene que tener su
              contrapartida exacta en lo que la inmobiliaria les debe. Si esta
              cuenta no da cero, hay un error de carga en algun lado.
            </p>

            <dl className="space-y-2 text-sm">
              <Row label="Activos de terceros" value={money(trust.trustAssetsCents)} />
              <Row label="Pasivos con terceros" value={money(trust.trustLiabilitiesCents)} />
              <Row
                label="Diferencia"
                value={money(trust.structuralDiffCents)}
                strong
                tone={trust.structurallyOk ? "ok" : "danger"}
              />
            </dl>

            <div className="mt-4">
              {trust.structurallyOk ? (
                <Alert tone="ok">OK: cada peso administrado tiene su contrapartida.</Alert>
              ) : (
                <Alert tone="danger" title="Error contable">
                  Los activos de terceros no igualan a los pasivos. Revisa el
                  libro diario: falta o sobra un asiento.
                </Alert>
              )}
            </div>
          </CardBody>
        </Card>

        <Card>
          <CardHeader
            title="Cobertura de caja"
            subtitle="¿Hay plata de verdad para girar?"
          />
          <CardBody>
            <p className="mb-4 text-xs" style={{ color: "var(--text-muted)" }}>
              De lo que ya se cobro y todavia no se rindio, esto muestra si
              alcanza la plata que hay hoy en la cuenta de terceros. Que no
              alcance para lo que TODAVIA no se cobro es normal; que no
              alcance para lo YA cobrado es una alarma grave: significaria que
              se uso plata que no es de la inmobiliaria.
            </p>

            <dl className="space-y-2 text-sm">
              <Row label="En cuenta de terceros" value={money(trust.cashCents)} />
              <Row label="Exigible hoy (ya cobrado, sin girar)" value={money(trust.owedNowCents)} />
              <Row
                label="Cobertura"
                value={money(trust.coverageCents)}
                strong
                tone={trust.coverageOk ? "ok" : "danger"}
              />
              <Row
                label="Pendiente de cobro (no exigible todavia)"
                value={money(trust.receivableCents)}
                muted
              />
            </dl>

            <div className="mt-4">
              {trust.coverageOk ? (
                <Alert tone="ok">OK: alcanza para girar lo que ya se cobro.</Alert>
              ) : (
                <Alert tone="danger" title="Alerta grave">
                  Falta caja para lo exigible: se uso plata de terceros. Hay
                  que reponerla antes de girar nada.
                </Alert>
              )}
            </div>
          </CardBody>
        </Card>
      </div>

      <Card>
        <CardHeader
          title="Detalle por cuenta"
          subtitle="Cuentas de terceros y deudores por alquileres"
        />
        {trust.detail.length === 0 ? (
          <CardBody>
            <p className="text-sm" style={{ color: "var(--text-muted)" }}>
              Todavia no hay movimientos contables.
            </p>
          </CardBody>
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Cuenta</Th>
                <Th>Naturaleza</Th>
                <Th align="right">Saldo</Th>
              </tr>
            </thead>
            <tbody>
              {trust.detail.map((d) => (
                <Tr key={d.code}>
                  <Td>
                    <Link
                      href={`/contabilidad/cuentas/${d.code}`}
                      className="font-medium hover:underline"
                    >
                      {d.code} · {d.name}
                    </Link>
                  </Td>
                  <Td>{d.isAsset ? "Activo" : "Pasivo"}</Td>
                  <Td align="right" className="tnum">
                    {money(d.balanceCents)}
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </div>
  );
}

function Row({
  label,
  value,
  strong,
  muted,
  tone,
}: {
  label: string;
  value: string;
  strong?: boolean;
  muted?: boolean;
  tone?: "ok" | "danger";
}) {
  const color = tone === "ok" ? "var(--ok)" : tone === "danger" ? "var(--danger)" : undefined;
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt style={{ color: muted ? "var(--text-subtle)" : "var(--text-muted)" }}>{label}</dt>
      <dd
        className={strong ? "tnum font-semibold" : "tnum"}
        style={{ color: color ?? (muted ? "var(--text-subtle)" : undefined) }}
      >
        {value}
      </dd>
    </div>
  );
}
