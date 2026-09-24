/**
 * Evolucion de una serie de indice.
 *
 * Area con linea, no barras: el ICL es una magnitud continua y acumulativa, y
 * lo que un operador necesita leer es la PENDIENTE — si el ritmo de aumento se
 * acelera o se aplaca. Las barras invitarian a comparar alturas absolutas, que
 * en una serie con base 2020 = 1 no dice nada util.
 */

interface Point {
  /** ISO yyyy-mm-dd. */
  date: string;
  value: number;
}

const WIDTH = 720;
const HEIGHT = 240;
const PAD = { top: 16, right: 12, bottom: 28, left: 44 };

const MONTHS = [
  "ene", "feb", "mar", "abr", "may", "jun",
  "jul", "ago", "sep", "oct", "nov", "dic",
];

export function SeriesChart({ points }: { points: Point[] }) {
  if (points.length < 2) {
    return (
      <p className="py-12 text-center text-sm" style={{ color: "var(--text-muted)" }}>
        No hay suficientes valores cargados para dibujar la serie.
      </p>
    );
  }

  const plotW = WIDTH - PAD.left - PAD.right;
  const plotH = HEIGHT - PAD.top - PAD.bottom;

  const values = points.map((p) => p.value);
  const min = Math.min(...values);
  const max = Math.max(...values);
  // Se deja un 8% de aire arriba y abajo para que la linea no toque el borde.
  const span = max - min || 1;
  const lo = min - span * 0.08;
  const hi = max + span * 0.08;

  const x = (i: number) => PAD.left + (i / (points.length - 1)) * plotW;
  const y = (v: number) => PAD.top + plotH - ((v - lo) / (hi - lo)) * plotH;

  const line = points.map((p, i) => `${x(i)},${y(p.value)}`).join(" ");
  const area = `${PAD.left},${PAD.top + plotH} ${line} ${PAD.left + plotW},${PAD.top + plotH}`;

  const ticks = [lo + (hi - lo) * 0.15, (lo + hi) / 2, hi - (hi - lo) * 0.15];

  // Una etiqueta cada dos o tres meses, segun cuantos puntos haya.
  const labelEvery = Math.max(1, Math.ceil(points.length / 8));

  const first = points[0]!;
  const last = points[points.length - 1]!;
  const growth = first.value > 0 ? last.value / first.value - 1 : 0;

  return (
    <figure className="m-0">
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        className="h-auto w-full"
        role="img"
        aria-label={`Evolucion del ICL entre ${first.date} y ${last.date}: de ${first.value.toFixed(2)} a ${last.value.toFixed(2)}`}
      >
        <defs>
          <linearGradient id="iclFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.22" />
            <stop offset="100%" stopColor="var(--accent)" stopOpacity="0" />
          </linearGradient>
        </defs>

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
              x={PAD.left - 8}
              y={y(t) + 4}
              textAnchor="end"
              fontSize={10}
              fill="var(--text-subtle)"
              style={{ fontVariantNumeric: "tabular-nums" }}
            >
              {t.toFixed(1)}
            </text>
          </g>
        ))}

        <polygon points={area} fill="url(#iclFill)" />
        <polyline
          points={line}
          fill="none"
          stroke="var(--accent)"
          strokeWidth={2}
          strokeLinejoin="round"
          strokeLinecap="round"
        />

        {/* Punto final destacado: es el valor vigente. */}
        <circle
          cx={x(points.length - 1)}
          cy={y(last.value)}
          r={3.5}
          fill="var(--accent)"
          stroke="var(--surface)"
          strokeWidth={2}
        />

        {points.map((p, i) =>
          i % labelEvery === 0 || i === points.length - 1 ? (
            <text
              key={p.date}
              x={x(i)}
              y={HEIGHT - 8}
              textAnchor={i === points.length - 1 ? "end" : "middle"}
              fontSize={10}
              fill="var(--text-subtle)"
              style={{ fontVariantNumeric: "tabular-nums" }}
            >
              {shortLabel(p.date)}
            </text>
          ) : null,
        )}

        {/* Puntos invisibles con title, para que el navegador muestre el valor
            al pasar el mouse sin necesidad de JavaScript. */}
        {points.map((p, i) => (
          <circle key={`h-${p.date}`} cx={x(i)} cy={y(p.value)} r={7} fill="transparent">
            <title>{`${p.date} · ICL ${p.value.toFixed(2)}`}</title>
          </circle>
        ))}
      </svg>

      <figcaption
        className="mt-3 flex flex-wrap items-baseline gap-x-5 gap-y-1 text-xs"
        style={{ color: "var(--text-muted)" }}
      >
        <span>
          <span className="tnum font-medium" style={{ color: "var(--text)" }}>
            {first.value.toFixed(2)}
          </span>{" "}
          en {shortLabel(first.date)}
        </span>
        <span>
          <span className="tnum font-medium" style={{ color: "var(--text)" }}>
            {last.value.toFixed(2)}
          </span>{" "}
          en {shortLabel(last.date)}
        </span>
        <span className="tnum font-medium" style={{ color: "var(--accent-text)" }}>
          +{(growth * 100).toFixed(1)}% acumulado
        </span>
      </figcaption>
    </figure>
  );
}

function shortLabel(iso: string): string {
  const [y, m] = iso.split("-").map(Number);
  return `${MONTHS[(m ?? 1) - 1]} ${String(y ?? 0).slice(2)}`;
}
