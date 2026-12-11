import { formatMoney } from "@/shared/utils/money";

/**
 * Facturado contra cobrado, en barras agrupadas.
 *
 * SVG plano, sin libreria de graficos: son seis periodos y dos series. Meter
 * una dependencia de 40 kB para esto le agregaria peso a cada carga del tablero
 * sin ganar nada.
 *
 * La lectura importante es la BRECHA entre las dos barras, que es la morosidad
 * del mes. Por eso "facturado" va en gris tenue y "cobrado" en color: la vista
 * cae primero en lo que efectivamente entro, y la diferencia se ve como aire.
 */

interface Point {
  label: string;
  billed: number;
  collected: number;
}

const WIDTH = 720;
const HEIGHT = 220;
const PAD = { top: 16, right: 8, bottom: 28, left: 56 };

export function BillingChart({ data }: { data: Point[] }) {
  if (data.length === 0 || data.every((d) => d.billed === 0)) {
    return (
      <p className="py-12 text-center text-sm" style={{ color: "var(--text-muted)" }}>
        Todavia no hay cuotas emitidas.
      </p>
    );
  }

  const plotW = WIDTH - PAD.left - PAD.right;
  const plotH = HEIGHT - PAD.top - PAD.bottom;

  const max = Math.max(...data.map((d) => Math.max(d.billed, d.collected)));
  // Techo redondeado hacia arriba para que las lineas de guia caigan en
  // numeros legibles en vez de en 8.437.219.
  const ceiling = niceCeiling(max);

  const bandW = plotW / data.length;
  const barW = Math.min(bandW * 0.28, 26);
  const gap = 5;

  const y = (v: number) => PAD.top + plotH - (v / ceiling) * plotH;

  const ticks = [0, ceiling / 2, ceiling];

  return (
    <figure className="m-0">
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        className="h-auto w-full"
        role="img"
        aria-label={`Facturado contra cobrado en los ultimos ${data.length} meses`}
      >
        {/* Lineas de guia */}
        {ticks.map((t) => (
          <g key={t}>
            <line
              x1={PAD.left}
              x2={WIDTH - PAD.right}
              y1={y(t)}
              y2={y(t)}
              stroke="var(--border)"
              strokeWidth={1}
            />
            <text
              x={PAD.left - 10}
              y={y(t) + 4}
              textAnchor="end"
              fontSize={10}
              fill="var(--text-subtle)"
              style={{ fontVariantNumeric: "tabular-nums" }}
            >
              {compact(t)}
            </text>
          </g>
        ))}

        {data.map((d, i) => {
          const cx = PAD.left + bandW * i + bandW / 2;
          const xBilled = cx - barW - gap / 2;
          const xCollected = cx + gap / 2;
          const rate = d.billed > 0 ? d.collected / d.billed : 0;

          return (
            <g key={d.label}>
              <rect
                x={xBilled}
                y={y(d.billed)}
                width={barW}
                height={Math.max(plotH - (y(d.billed) - PAD.top), 0)}
                rx={3}
                fill="var(--border-strong)"
              >
                <title>{`${d.label} · facturado ${formatMoney(d.billed, { hideDecimals: true })}`}</title>
              </rect>

              <rect
                x={xCollected}
                y={y(d.collected)}
                width={barW}
                height={Math.max(plotH - (y(d.collected) - PAD.top), 0)}
                rx={3}
                fill="var(--accent)"
              >
                <title>{`${d.label} · cobrado ${formatMoney(d.collected, { hideDecimals: true })} (${(rate * 100).toFixed(0)}%)`}</title>
              </rect>

              <text
                x={cx}
                y={HEIGHT - 8}
                textAnchor="middle"
                fontSize={10}
                fill="var(--text-subtle)"
                style={{ fontVariantNumeric: "tabular-nums" }}
              >
                {d.label}
              </text>
            </g>
          );
        })}
      </svg>

      <figcaption className="mt-3 flex items-center gap-5 text-xs">
        <Legend color="var(--border-strong)" label="Facturado" />
        <Legend color="var(--accent)" label="Cobrado" />
      </figcaption>
    </figure>
  );
}

function Legend({ color, label }: { color: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span
        className="inline-block size-2.5 rounded-sm"
        style={{ background: color }}
        aria-hidden
      />
      <span style={{ color: "var(--text-muted)" }}>{label}</span>
    </span>
  );
}

/** Redondea el maximo al proximo 1, 2 o 5 por potencia de diez. */
function niceCeiling(max: number): number {
  if (max <= 0) return 1;
  const exp = Math.floor(Math.log10(max));
  const base = 10 ** exp;
  const norm = max / base;
  const step = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10;
  return step * base;
}

/** Importes en centavos a "12,4 M" / "840 k". */
function compact(cents: number): string {
  const units = cents / 100;
  if (units >= 1_000_000) {
    return `${(units / 1_000_000).toLocaleString("es-AR", { maximumFractionDigits: 1 })} M`;
  }
  if (units >= 1_000) {
    return `${Math.round(units / 1_000)} k`;
  }
  return String(Math.round(units));
}
