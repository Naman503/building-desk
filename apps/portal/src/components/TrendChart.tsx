import type { Dashboard } from '@building-desk/shared';
import { useState } from 'react';

type Day = Dashboard['trend'][number];

const W = 640;
const H = 180;
const PAD = { top: 12, right: 8, bottom: 24, left: 28 };
const SERIES = [
  { key: 'created', label: 'Reported', fill: 'var(--color-brand)' },
  { key: 'resolved', label: 'Fixed', fill: 'var(--color-series-2)' },
] as const;

const short = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const long = new Intl.DateTimeFormat('en-GB', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  timeZone: 'UTC',
});
const asDate = (iso: string) => new Date(`${iso}T00:00:00Z`);

/** A bar with a 4 px rounded top, standing on the baseline. */
function bar(x: number, w: number, y: number, base: number) {
  const h = base - y;
  if (h <= 0) return '';
  const r = Math.min(4, w / 2, h);
  return `M${x},${base}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${base}Z`;
}

/** Requests reported and fixed per day over the last two weeks, or per week with `weekly`. */
export function TrendChart({ days, weekly = false }: { days: Day[]; weekly?: boolean }) {
  const span = weekly ? `the last ${days.length} weeks` : 'the last 14 days';
  const [hover, setHover] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const max = Math.max(1, ...days.flatMap((d) => [d.created, d.resolved]));
  // An even top keeps the middle gridline on a whole number, so it always gets a label.
  const top = Math.max(2, Math.ceil(max / 2) * 2);
  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;
  const base = PAD.top + plotH;
  const slot = plotW / days.length;
  const barW = Math.min(10, (slot - 8) / 2);
  const y = (n: number) => base - (n / top) * plotH;
  const totals = {
    created: days.reduce((n, d) => n + d.created, 0),
    resolved: days.reduce((n, d) => n + d.resolved, 0),
  };
  const hovered = hover === null ? null : days[hover];
  const slotPct = (slot / W) * 100;
  const pct = (i: number) => ((PAD.left + slot * i + slot / 2) / W) * 100;

  return (
    <figure>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-semibold">
            {weekly ? `Last ${days.length} weeks` : 'Last 14 days'}
          </h2>
          <p className="text-sm text-muted">
            {totals.created} reported, {totals.resolved} fixed
          </p>
        </div>
        <div className="flex items-center gap-4">
          <ul className="flex gap-3 text-xs text-muted" aria-label="Legend">
            {SERIES.map((s) => (
              <li key={s.key} className="flex items-center gap-1.5">
                <span aria-hidden className="size-2.5 rounded-sm" style={{ background: s.fill }} />
                {s.label}
              </li>
            ))}
          </ul>
          <button
            type="button"
            onClick={() => setTable((t) => !t)}
            className="rounded-md px-2 py-1 text-xs font-medium text-brand-text hover:bg-brand-soft"
            aria-pressed={table}
          >
            {table ? 'Show chart' : 'Show table'}
          </button>
        </div>
      </div>

      {table ? (
        <table className="mt-4 w-full text-left text-sm">
          <caption className="sr-only">Requests reported and fixed per day</caption>
          <thead className="text-xs text-muted">
            <tr>
              <th scope="col" className="py-1.5 font-medium">
                {weekly ? 'Week of' : 'Day'}
              </th>
              <th scope="col" className="py-1.5 text-right font-medium">
                Reported
              </th>
              <th scope="col" className="py-1.5 text-right font-medium">
                Fixed
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line tabular-nums">
            {days.map((d) => (
              <tr key={d.date}>
                <th scope="row" className="py-1.5 font-normal">
                  {short.format(asDate(d.date))}
                </th>
                <td className="py-1.5 text-right">{d.created}</td>
                <td className="py-1.5 text-right">{d.resolved}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        // biome-ignore lint/a11y/noStaticElementInteractions: only clears the mouse hover; the table view gives the same numbers by keyboard
        <div className="relative mt-4" onMouseLeave={() => setHover(null)}>
          <svg
            viewBox={`0 0 ${W} ${H}`}
            className="h-auto w-full overflow-visible"
            role="img"
            aria-label={`Bar chart: ${totals.created} requests reported and ${totals.resolved} fixed in ${span}. Use Show table for the numbers.`}
          >
            {[0, top / 2, top].map((v) => (
              <g key={v}>
                <line
                  x1={PAD.left}
                  x2={W - PAD.right}
                  y1={y(v)}
                  y2={y(v)}
                  stroke="var(--color-line)"
                  strokeDasharray={v === 0 ? undefined : '3 4'}
                />
                <text
                  x={PAD.left - 8}
                  y={y(v)}
                  dy="0.32em"
                  textAnchor="end"
                  className="fill-faint text-[10px] tabular-nums"
                >
                  {v}
                </text>
              </g>
            ))}
            {days.map((d, i) => {
              const cx = PAD.left + slot * i + slot / 2;
              const dim = hover !== null && hover !== i;
              return (
                <g key={d.date} opacity={dim ? 0.45 : 1} className="transition-opacity">
                  {hover === i && (
                    <rect
                      x={cx - slot / 2 + 2}
                      y={PAD.top}
                      width={slot - 4}
                      height={plotH}
                      rx={6}
                      fill="var(--color-sunken)"
                    />
                  )}
                  <path d={bar(cx - barW - 1, barW, y(d.created), base)} fill={SERIES[0].fill} />
                  <path d={bar(cx + 1, barW, y(d.resolved), base)} fill={SERIES[1].fill} />
                  {(i === 0 || i === days.length - 1 || i === Math.floor(days.length / 2)) && (
                    <text x={cx} y={H - 6} textAnchor="middle" className="fill-faint text-[10px]">
                      {i === days.length - 1
                        ? weekly
                          ? 'This week'
                          : 'Today'
                        : short.format(asDate(d.date))}
                    </text>
                  )}
                  {/* biome-ignore lint/a11y/noStaticElementInteractions: mouse hover hit area, wider than the bars; keyboard and screen readers use the table view */}
                  <rect
                    x={cx - slot / 2}
                    y={PAD.top}
                    width={slot}
                    height={plotH + PAD.bottom}
                    fill="transparent"
                    onMouseEnter={() => setHover(i)}
                  />
                </g>
              );
            })}
          </svg>
          {hovered && hover !== null && (
            <div
              role="status"
              className="pointer-events-none absolute top-0 z-10 w-44 rounded-xl border border-line bg-panel p-3 text-xs shadow-lift"
              // Beside the hovered day, on whichever side has room, so it never covers the bars.
              style={
                hover < days.length / 2
                  ? { left: `calc(${pct(hover)}% + ${slotPct / 2}% + 6px)` }
                  : { right: `calc(${100 - pct(hover)}% + ${slotPct / 2}% + 6px)` }
              }
            >
              <p className="font-medium text-ink">
                {weekly
                  ? `Week of ${short.format(asDate(hovered.date))}`
                  : long.format(asDate(hovered.date))}
              </p>
              {SERIES.map((s) => (
                <p key={s.key} className="mt-1 flex items-center justify-between text-muted">
                  <span className="flex items-center gap-1.5">
                    <span
                      aria-hidden
                      className="size-2 rounded-sm"
                      style={{ background: s.fill }}
                    />
                    {s.label}
                  </span>
                  <span className="tabular-nums text-ink">{hovered[s.key]}</span>
                </p>
              ))}
            </div>
          )}
        </div>
      )}
    </figure>
  );
}
