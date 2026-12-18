import { type AdminOverview, CATEGORY_LABELS } from '@building-desk/shared';
import { Clock, Hourglass, Inbox, MessageSquareReply, Siren, Wrench } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';
import { TrendChart } from '../components/TrendChart';
import { Card, Duration, ErrorState } from '../components/ui';
import { formatHours } from '../lib/format';
import { useAdminOverview, useBuildingChoice, useBuildings } from '../lib/queries';

const hoursText = (h: number | null) => (h === null ? '–' : formatHours(h));

export function AdminOverviewPage() {
  const [params, setParams] = useSearchParams();
  const buildings = useBuildings();
  const choice = useBuildingChoice(params.get('building'));
  const buildingId = choice.buildingId;
  const overview = useAdminOverview(buildingId, choice.ready);
  const pick = (id?: string) => setParams({ building: id ?? 'all' }, { replace: true });

  return (
    <div className="mx-auto max-w-6xl">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-muted">Admin</p>
          <h1 className="mt-1 font-display text-3xl font-bold tracking-tight">Overview</h1>
          <p className="mt-1 text-sm text-muted">
            How every building is doing: what is waiting, how fast staff respond and fix.
          </p>
        </div>
        <fieldset className="flex flex-wrap gap-1.5">
          <legend className="sr-only">Building</legend>
          <Pill selected={!buildingId} onClick={() => pick()}>
            All buildings
          </Pill>
          {buildings.data?.map((b) => (
            <Pill key={b.id} selected={buildingId === b.id} onClick={() => pick(b.id)}>
              {b.name}
            </Pill>
          ))}
        </fieldset>
      </header>

      {!choice.ready || overview.isPending ? (
        <OverviewSkeleton />
      ) : overview.isError ? (
        <Card className="mt-6">
          <ErrorState message={overview.error.message} onRetry={() => overview.refetch()} />
        </Card>
      ) : (
        <Body data={overview.data} fading={overview.isPlaceholderData} />
      )}
    </div>
  );
}

function Pill({
  selected,
  onClick,
  children,
}: {
  selected: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className={`h-8 rounded-full border px-3 text-sm transition-colors ${
        selected
          ? 'border-brand bg-brand-soft font-medium text-brand-text'
          : 'border-line bg-panel text-muted hover:border-faint hover:text-ink'
      }`}
    >
      {children}
    </button>
  );
}

function OverviewSkeleton() {
  return (
    <div role="status" aria-label="Loading overview" className="mt-6 space-y-5">
      <div className="grid gap-3 sm:grid-cols-3 xl:grid-cols-6">
        {Array.from({ length: 6 }, (_, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: fixed placeholders
          <div key={i} className="skeleton h-28 rounded-2xl" />
        ))}
      </div>
      <div className="skeleton h-72 rounded-2xl" />
      <div className="grid gap-5 lg:grid-cols-2">
        <div className="skeleton h-56 rounded-2xl" />
        <div className="skeleton h-56 rounded-2xl" />
      </div>
    </div>
  );
}

function Body({ data, fading }: { data: AdminOverview; fading: boolean }) {
  const r = data.requests;
  const t = data.response;
  return (
    <div className={`mt-6 space-y-5 transition-opacity ${fading ? 'opacity-60' : ''}`}>
      <div className="grid gap-3 sm:grid-cols-3 xl:grid-cols-6">
        <Kpi icon={Inbox} label="Open now" value={String(r.open)}>
          {r.emergencyOpen > 0 ? (
            <span className="text-alarm-text">{r.emergencyOpen} emergency</span>
          ) : (
            'No emergencies'
          )}
        </Kpi>
        <Kpi icon={Siren} label="Reported" value={String(r.reported30)}>
          Last 30 days
        </Kpi>
        <Kpi icon={Wrench} label="Fixed" value={String(r.fixed30)}>
          Last 30 days
        </Kpi>
        <Kpi
          icon={MessageSquareReply}
          label="First response"
          value={<Duration hours={t.firstResponseHours} />}
        >
          Typical, last 90 days
        </Kpi>
        <Kpi icon={Clock} label="Time to fix" value={<Duration hours={t.fixHours} />}>
          Typical, last 90 days
        </Kpi>
        <Kpi
          icon={Hourglass}
          label="Answered in a day"
          value={t.answeredWithinDay === null ? '–' : `${Math.round(t.answeredWithinDay * 100)}%`}
        >
          Staff acted within 24 h
        </Kpi>
      </div>

      <Card className="p-5">
        <TrendChart
          weekly
          days={data.weekly.map((w) => ({
            date: w.weekStart,
            created: w.reported,
            resolved: w.fixed,
          }))}
        />
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        <Backlog age={data.backlogAge} />
        <ByKind rows={data.byCategory} />
      </div>

      <Buildings rows={data.buildings} />

      <div className="grid gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Technicians rows={data.technicians} />
        <PeopleCard people={data.people} />
      </div>
    </div>
  );
}

function Kpi({
  icon: Icon,
  label,
  value,
  children,
}: {
  icon: typeof Inbox;
  label: string;
  value: ReactNode;
  children: ReactNode;
}) {
  return (
    <Card className="animate-rise p-4">
      <p className="flex items-center gap-2 text-xs font-medium text-muted">
        <Icon className="size-3.5" aria-hidden />
        {label}
      </p>
      <p className="mt-2 font-display text-3xl font-bold tabular-nums">{value}</p>
      <p className="mt-0.5 text-xs text-muted">{children}</p>
    </Card>
  );
}

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <Card className="p-5">
      <h2 className="font-display text-lg font-semibold">{title}</h2>
      {hint ? <p className="text-sm text-muted">{hint}</p> : null}
      <div className="mt-4">{children}</div>
    </Card>
  );
}

/** One horizontal bar with its number at the end; the list beside it carries the words. */
function Bar({ value, max, tone = 'bg-brand' }: { value: number; max: number; tone?: string }) {
  return (
    <span className="h-2.5 overflow-hidden rounded-full bg-sunken" aria-hidden>
      <span
        className={`block h-full rounded-full ${tone} transition-[width] duration-500`}
        style={{ width: `${max > 0 ? (value / max) * 100 : 0}%` }}
      />
    </span>
  );
}

function Backlog({ age }: { age: AdminOverview['backlogAge'] }) {
  const rows = [
    { label: 'Under a day', n: age.underDay, tone: 'bg-brand' },
    { label: '1 to 3 days', n: age.oneToThree, tone: 'bg-brand' },
    { label: '3 to 7 days', n: age.threeToSeven, tone: 'bg-hold' },
    { label: 'Over a week', n: age.overWeek, tone: 'bg-alarm' },
  ];
  const max = Math.max(...rows.map((r) => r.n));
  return (
    <Section title="How long open requests have waited" hint="Everything not yet fixed, by age.">
      <ul className="space-y-3">
        {rows.map((r) => (
          <li key={r.label} className="grid grid-cols-[7rem_minmax(0,1fr)_3rem] items-center gap-3">
            <span className="text-sm">{r.label}</span>
            <Bar value={r.n} max={max} tone={r.tone} />
            <span className="text-right text-sm font-semibold tabular-nums">{r.n}</span>
          </li>
        ))}
      </ul>
    </Section>
  );
}

function ByKind({ rows }: { rows: AdminOverview['byCategory'] }) {
  const sorted = [...rows].sort((a, b) => b.reported90 - a.reported90);
  const max = Math.max(...rows.map((r) => r.reported90));
  return (
    <Section title="What breaks" hint="Reports in the last 90 days, and the typical time to fix.">
      <ul className="space-y-3">
        {sorted.map((r) => (
          <li
            key={r.category}
            className="grid grid-cols-[9.5rem_minmax(0,1fr)_2.5rem_4.5rem] items-center gap-3"
          >
            <span className="truncate text-sm">{CATEGORY_LABELS[r.category]}</span>
            <Bar value={r.reported90} max={max} />
            <span className="text-right text-sm font-semibold tabular-nums">{r.reported90}</span>
            <span className="text-right text-xs text-muted">{hoursText(r.fixHours)}</span>
          </li>
        ))}
      </ul>
    </Section>
  );
}

function Buildings({ rows }: { rows: AdminOverview['buildings'] }) {
  return (
    <Card className="overflow-hidden">
      <h2 className="px-5 pt-5 font-display text-lg font-semibold">Buildings</h2>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[40rem] text-left text-sm">
          <caption className="sr-only">Buildings</caption>
          <thead className="border-y border-line bg-raise text-xs text-muted">
            <tr>
              <th className="px-5 py-2 font-medium">Building</th>
              <th className="px-3 py-2 text-right font-medium">Flats lived in</th>
              <th className="px-3 py-2 text-right font-medium">Technicians</th>
              <th className="px-3 py-2 text-right font-medium">Open</th>
              <th className="px-3 py-2 text-right font-medium">Fixed, 30 days</th>
              <th className="px-5 py-2 text-right font-medium">Typical fix</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((b) => (
              <tr key={b.id}>
                <td className="px-5 py-3 font-medium">
                  <Link to={`/requests?building=${b.id}`} className="hover:text-brand-text">
                    {b.name}
                  </Link>
                </td>
                <td className="px-3 py-3 text-right tabular-nums">
                  {b.occupied} <span className="text-muted">of {b.units}</span>
                </td>
                <td className="px-3 py-3 text-right tabular-nums">{b.technicians}</td>
                <td className="px-3 py-3 text-right tabular-nums">{b.open}</td>
                <td className="px-3 py-3 text-right tabular-nums">{b.fixed30}</td>
                <td className="px-5 py-3 text-right tabular-nums">{hoursText(b.fixHours)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function Technicians({ rows }: { rows: AdminOverview['technicians'] }) {
  return (
    <Section title="Technicians" hint="Open jobs now, and what they fixed in the last 30 days.">
      {rows.length === 0 ? (
        <p className="text-sm text-muted">No technicians work here yet.</p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {rows.map((t) => (
            <li key={t.id} className="flex items-center gap-3 rounded-xl bg-raise p-3">
              <span
                aria-hidden
                className="grid size-9 shrink-0 place-items-center rounded-full bg-brand-soft text-xs font-semibold text-brand-text"
              >
                {initials(t.name)}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{t.name}</span>
                <span className="block text-xs text-muted">
                  {t.open} open · {t.fixed30} fixed · typically {hoursText(t.fixHours)}
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

function PeopleCard({ people }: { people: AdminOverview['people'] }) {
  const rows = [
    { label: 'Tenants', n: people.tenants, role: 'tenant' },
    { label: 'Technicians', n: people.technicians, role: 'technician' },
    { label: 'Managers', n: people.managers, role: 'manager' },
    { label: 'Admins', n: people.admins, role: 'admin' },
  ];
  return (
    <Section title="People" hint="Active accounts in the whole organisation.">
      <ul className="divide-y divide-line">
        {rows.map((r) => (
          <li key={r.role}>
            <Link
              to={`/admin/people?role=${r.role}`}
              className="flex items-center justify-between py-2 text-sm hover:text-brand-text"
            >
              {r.label}
              <span className="font-semibold tabular-nums">{r.n}</span>
            </Link>
          </li>
        ))}
      </ul>
      {people.suspended > 0 && (
        <Link
          to="/admin/people?status=disabled"
          className="mt-3 block text-xs text-alarm-text hover:underline"
        >
          {people.suspended} suspended
        </Link>
      )}
    </Section>
  );
}

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w.charAt(0).toUpperCase())
    .join('');
