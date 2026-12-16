import { AlarmClock, Hourglass, Siren, Wrench } from 'lucide-react';
import { formatHours } from '../lib/format';
import { useStats } from '../lib/queries';

/** The four numbers a manager checks first; for a technician, their own queue. */
export function Kpis({ isManager }: { isManager: boolean }) {
  const stats = useStats();
  const s = stats.data;
  const active = s
    ? s.byStatus.open + s.byStatus.assigned + s.byStatus.in_progress + s.byStatus.on_hold
    : 0;
  const urgent = s ? (s.activeByUrgency.emergency ?? 0) + (s.activeByUrgency.high ?? 0) : 0;
  const tiles = [
    { label: 'Active', value: active, icon: Wrench, tone: 'text-brand-text bg-brand-soft' },
    isManager
      ? {
          label: 'Waiting for a technician',
          value: s?.unassigned ?? 0,
          icon: Hourglass,
          tone: 'text-hold-text bg-hold-soft',
        }
      : {
          label: 'In progress',
          value: s?.byStatus.in_progress ?? 0,
          icon: Hourglass,
          tone: 'text-glow-text bg-glow-soft',
        },
    {
      label: 'Urgent or emergency',
      value: urgent,
      icon: Siren,
      tone: 'text-alarm-text bg-alarm-soft',
    },
    {
      label: 'Median time to fix',
      value: s?.medianResolutionHours == null ? '–' : formatHours(s.medianResolutionHours),
      icon: AlarmClock,
      tone: 'text-ok-text bg-ok-soft',
    },
  ];
  if (stats.isError) return null;
  return (
    <dl className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
      {tiles.map((t) => (
        <div
          key={t.label}
          className="animate-rise rounded-2xl border border-line bg-panel p-4 shadow-card"
        >
          <dt className="flex items-start justify-between gap-2 text-sm text-muted">
            {t.label}
            <span className={`grid size-8 shrink-0 place-items-center rounded-lg ${t.tone}`}>
              <t.icon className="size-4" aria-hidden />
            </span>
          </dt>
          <dd className="mt-2 font-display text-3xl font-bold tabular-nums tracking-tight">
            {s ? (
              t.value
            ) : (
              <span className="skeleton inline-block h-8 w-12 align-middle">
                <span className="sr-only">Loading</span>
              </span>
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}
