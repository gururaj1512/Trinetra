import { useId, useState, type PointerEvent } from 'react';

export interface Point {
  label: string;
  value: number;
  forecast?: boolean;
}

const W = 640;
const H = 200;
const PAD = { left: 52, right: 12, top: 12, bottom: 26 };

function niceMax(value: number): number {
  if (value <= 0) return 1;
  const size = 10 ** Math.floor(Math.log10(value));
  return ([1, 2, 2.5, 5, 10].find((step) => step * size >= value) ?? 10) * size;
}

const line = (points: [number, number][]) => points.map(([x, y], i) => `${i ? 'L' : 'M'}${x},${y}`).join('');

/** One measure over time: a line with a crosshair, plus the same numbers as a table. */
export function LineChart({ title, unit, points, fromZero = true, digits = 0 }: {
  title: string;
  unit: string;
  points: Point[];
  fromZero?: boolean;
  digits?: number;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const id = useId();
  if (points.length < 2) return null;

  const values = points.map((p) => p.value);
  const low = fromZero ? 0 : Math.floor(Math.min(...values) - 1);
  const high = fromZero ? niceMax(Math.max(...values)) : Math.ceil(Math.max(...values) + 1);
  const x = (i: number) => PAD.left + (i / (points.length - 1)) * (W - PAD.left - PAD.right);
  const y = (v: number) => H - PAD.bottom - ((v - low) / (high - low)) * (H - PAD.top - PAD.bottom);
  const show = (v: number) => v.toLocaleString(undefined, { maximumFractionDigits: digits });

  const start = points.findIndex((p) => p.forecast);
  const xy = points.map((p, i): [number, number] => [x(i), y(p.value)]);
  const past = start === -1 ? xy : xy.slice(0, start);
  const ahead = start === -1 ? [] : xy.slice(Math.max(0, start - 1));
  const ticks = [low, (low + high) / 2, high];
  const names = [...new Set([0, Math.floor((points.length - 1) / 2), points.length - 1])];

  const move = (event: PointerEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const at = ((event.clientX - box.left) / box.width) * W;
    const index = Math.round(((at - PAD.left) / (W - PAD.left - PAD.right)) * (points.length - 1));
    setHover(Math.max(0, Math.min(points.length - 1, index)));
  };
  const active = hover === null ? null : points[hover];

  return (
    <figure aria-labelledby={id}>
      <figcaption id={id} className="mb-1 flex flex-wrap justify-between gap-2 text-sm">
        <span className="font-medium text-stone-800">
          {title} ({unit})
        </span>
        <span className="text-stone-600 tabular-nums" aria-live="polite">
          {active ? `${active.label}: ${show(active.value)} ${unit}` : ahead.length > 0 && 'Dashed: forecast'}
        </span>
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full touch-pan-y" onPointerMove={move} onPointerLeave={() => setHover(null)}>
        {ticks.map((tick) => (
          <g key={tick}>
            <line x1={PAD.left} x2={W - PAD.right} y1={y(tick)} y2={y(tick)} className="stroke-stone-200" />
            <text x={PAD.left - 8} y={y(tick) + 4} textAnchor="end" className="fill-stone-600 text-[12px]">
              {show(tick)}
            </text>
          </g>
        ))}
        {names.map((i, n) => (
          <text
            key={i}
            x={x(i)}
            y={H - 6}
            textAnchor={n === 0 ? 'start' : n === names.length - 1 ? 'end' : 'middle'}
            className="fill-stone-600 text-[12px]"
          >
            {points[i].label}
          </text>
        ))}
        <path d={line(past)} fill="none" strokeWidth={2} strokeLinejoin="round" className="stroke-saffron-700" />
        <path d={line(ahead)} fill="none" strokeWidth={2} strokeDasharray="5 5" className="stroke-saffron-700" />
        {hover !== null && (
          <>
            <line x1={x(hover)} x2={x(hover)} y1={PAD.top} y2={H - PAD.bottom} className="stroke-stone-400" />
            <circle cx={x(hover)} cy={y(points[hover].value)} r={5} strokeWidth={2} className="fill-saffron-700 stroke-white" />
          </>
        )}
      </svg>
      <details className="mt-1 text-sm">
        <summary className="text-stone-600">Show as table</summary>
        <div className="mt-2 max-h-48 overflow-auto">
          <table className="w-full tabular-nums">
            <tbody>
              {points.map((p, i) => (
                <tr key={i} className="border-t border-stone-100">
                  <th className="py-1 text-left font-normal">
                    {p.label}
                    {p.forecast && ' (forecast)'}
                  </th>
                  <td className="py-1 text-right">{show(p.value)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}
