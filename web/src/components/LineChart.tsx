import { useEffect, useRef, useState } from 'react';
import { niceScale } from '../lib/format';

interface Props {
  points: { x: string; y: number }[];
  label: string;
  unit?: string;
  /** Horizontal reference, such as the usual level. */
  reference?: { value: number; label: string };
  /** Index from which values are forecasts. */
  forecastFrom?: number;
  bars?: boolean;
}

const HEIGHT = 200, LEFT = 48, RIGHT = 12, TOP = 20, BOTTOM = 26;

export default function LineChart({ points, label, unit = '', reference, forecastFrom, bars }: Props) {
  const [active, setActive] = useState<number | null>(null);
  const [width, setWidth] = useState(600);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!box.current) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(entry.contentRect.width, 240)));
    observer.observe(box.current);
    return () => observer.disconnect();
  }, []);

  const { top, step } = niceScale(Math.max(...points.map((p) => p.y), reference?.value ?? 0));
  const inner = width - LEFT - RIGHT;
  const slot = inner / points.length;
  const x = (i: number) => (bars ? LEFT + slot * (i + 0.5) : LEFT + (points.length > 1 ? (inner * i) / (points.length - 1) : inner / 2));
  const y = (value: number) => TOP + (HEIGHT - TOP - BOTTOM) * (1 - value / top);
  const path = (from: number, to: number) =>
    points.slice(from, to).map((p, i) => `${i ? 'L' : 'M'}${x(from + i).toFixed(1)},${y(p.y).toFixed(1)}`).join('');
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);
  const every = Math.max(1, Math.ceil(points.length / Math.max(2, Math.floor(inner / 80))));
  const split = forecastFrom ?? points.length;
  const show = (value: number) => `${value.toLocaleString('en-IN', { maximumFractionDigits: 1 })}${unit}`;

  const move = (clientX: number) => {
    const left = box.current?.getBoundingClientRect().left ?? 0;
    const at = clientX - left - LEFT;
    const index = bars ? Math.floor(at / slot) : Math.round((at / inner) * (points.length - 1));
    setActive(Math.min(points.length - 1, Math.max(0, index)));
  };

  return (
    <div>
      <div ref={box} className="relative" onPointerMove={(e) => move(e.clientX)} onPointerDown={(e) => move(e.clientX)}
        onPointerLeave={() => setActive(null)}>
        <svg width={width} height={HEIGHT} role="img" aria-label={label} className="block">
          {ticks.map((tick) => (
            <g key={tick}>
              <line x1={LEFT} x2={width - RIGHT} y1={y(tick)} y2={y(tick)} stroke="var(--line)" />
              <text x={LEFT - 8} y={y(tick) + 4} textAnchor="end" fontSize="11" fill="var(--muted)">{tick.toLocaleString('en-IN')}</text>
            </g>
          ))}
          {points.map((p, i) => i % every === 0 && (
            <text key={i} x={x(i)} y={HEIGHT - 8} textAnchor={i === 0 && !bars ? 'start' : 'middle'} fontSize="11" fill="var(--muted)">{p.x}</text>
          ))}
          {bars ? points.map((p, i) => p.y > 0 && (
            <path key={i} fill="var(--series)" d={column(x(i), y(p.y), y(0), Math.min(24, slot - 2))} />
          )) : (
            <>
              <path d={path(0, split + 1)} fill="none" stroke="var(--series)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
              {split < points.length && (
                <>
                  <path d={path(split, points.length)} fill="none" stroke="var(--series)" strokeWidth="2" strokeDasharray="2 5" strokeLinecap="round" />
                  <text x={Math.min(x(split) + 6, width - RIGHT)} y={12} fontSize="11" fill="var(--muted)">Forecast →</text>
                </>
              )}
              {points.length === 1 && <circle cx={x(0)} cy={y(points[0].y)} r="4" fill="var(--series)" />}
            </>
          )}
          {reference && (
            <g>
              <line x1={LEFT} x2={width - RIGHT} y1={y(reference.value)} y2={y(reference.value)} stroke="var(--muted)" strokeWidth="1.5" strokeDasharray="6 4" />
              <text x={LEFT + 6} y={y(reference.value) - 5} fontSize="11" fill="var(--muted)">{`${reference.label} ${show(reference.value)}`}</text>
            </g>
          )}
          {active !== null && points[active] && (
            <g>
              <line x1={x(active)} x2={x(active)} y1={TOP} y2={y(0)} stroke="var(--line-strong)" />
              {!bars && <circle cx={x(active)} cy={y(points[active].y)} r="5" fill="var(--series)" stroke="var(--surface)" strokeWidth="2" />}
            </g>
          )}
        </svg>
        {active !== null && points[active] && (
          <div className="pointer-events-none absolute top-0 rounded-md bg-ink px-2 py-1 text-xs whitespace-nowrap text-canvas"
            style={{ left: x(active), transform: `translateX(${active > points.length / 2 ? '-110%' : '10%'})` }}>
            <b>{show(points[active].y)}</b> · {points[active].x}
          </div>
        )}
      </div>
      <details className="mt-2 text-sm">
        <summary className="cursor-pointer text-muted">Show as table</summary>
        <div className="mt-2 max-h-56 overflow-auto">
          <table className="w-full text-left">
            <tbody>{points.map((p, i) => (
              <tr key={i} className="border-t border-line"><th className="py-1 font-normal">{p.x}</th><td className="tabular-nums">{show(p.y)}</td></tr>
            ))}</tbody>
          </table>
        </div>
      </details>
    </div>
  );
}

function column(center: number, top: number, base: number, width: number) {
  const r = Math.min(4, width / 2, base - top), left = center - width / 2, right = center + width / 2;
  return `M${left},${base}V${top + r}Q${left},${top} ${left + r},${top}H${right - r}Q${right},${top} ${right},${top + r}V${base}Z`;
}
