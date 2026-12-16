import {
  type ActivityItem,
  CATEGORIES,
  CATEGORY_LABELS,
  type Dashboard,
  type RequestStatus,
  type RequestSummary,
  STATUS_LABELS,
} from '@building-desk/shared';
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  KanbanSquare,
  MessageSquare,
  PartyPopper,
  Plus,
  RefreshCw,
  Siren,
  Sparkles,
  UserPlus,
  Wrench,
} from 'lucide-react';
import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { AssignDialog } from '../components/AssignDialog';
import { StatusBadge, URGENCY_STRIP, UrgencyLabel } from '../components/badges';
import { Kpis } from '../components/Kpis';
import { TrendChart } from '../components/TrendChart';
import { Button, Card, ErrorState } from '../components/ui';
import { useUser } from '../lib/auth';
import { timeAgo } from '../lib/format';
import { useDashboard, useMoveRequest, useStaff } from '../lib/queries';

type QueueKey = keyof Dashboard['queues'];

const QUEUES: {
  key: QueueKey;
  label: string;
  empty: string;
  icon: typeof Siren;
  /** The request list showing the same requests; none when the list cannot reproduce the queue. */
  seeAll?: string;
  managerOnly?: boolean;
}[] = [
  {
    key: 'urgent',
    label: 'Urgent',
    empty: 'No urgent or emergency requests are open.',
    icon: Siren,
    seeAll: '/requests?status=active&urgency=urgent',
  },
  {
    key: 'unassigned',
    label: 'Needs a technician',
    empty: 'Every open request has a technician.',
    icon: UserPlus,
    seeAll: '/requests?status=open&assignee=unassigned',
    managerOnly: true,
  },
  {
    key: 'stale',
    label: 'No update in 2 days',
    empty: 'All active work has moved in the last two days.',
    icon: Clock,
  },
  {
    key: 'resolved',
    label: 'Waiting for the tenant',
    empty: 'Nothing is waiting for a tenant to confirm.',
    icon: CheckCircle2,
    seeAll: '/requests?status=resolved',
  },
];

export function DashboardPage() {
  const user = useUser();
  const isManager = user.role === 'manager';
  const dashboard = useDashboard();
  const d = dashboard.data;
  const firstName = user.name.split(' ')[0];

  const needYou = d ? d.needsAttention : null;

  return (
    <div className="mx-auto max-w-6xl">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm text-muted">
            {new Intl.DateTimeFormat('en-GB', {
              weekday: 'long',
              day: 'numeric',
              month: 'long',
            }).format(new Date())}
          </p>
          <h1 className="mt-1 font-display text-3xl font-bold tracking-tight">
            {greeting()}, {firstName}
          </h1>
          <p className="mt-1 text-sm text-muted" aria-live="polite">
            {needYou === null
              ? ' '
              : needYou === 0
                ? 'Nothing needs you right now. Nice work.'
                : `${needYou} ${needYou === 1 ? 'thing needs' : 'things need'} your attention.`}
          </p>
        </div>
        <div className="flex gap-2">
          <Link
            to="/board"
            className="inline-flex h-9 items-center gap-2 rounded-lg border border-line bg-panel px-3.5 text-sm font-medium hover:border-faint"
          >
            <KanbanSquare className="size-4" aria-hidden />
            Open the board
          </Link>
          {isManager && (
            <Link
              to="/tenants"
              className="inline-flex h-9 items-center gap-2 rounded-lg bg-brand px-3.5 text-sm font-medium text-brand-ink hover:bg-brand-strong"
            >
              <Plus className="size-4" aria-hidden />
              Invite a tenant
            </Link>
          )}
        </div>
      </header>

      <Kpis isManager={isManager} />

      {dashboard.isError ? (
        <Card className="mt-6">
          <ErrorState message="Could not load the dashboard." onRetry={() => dashboard.refetch()} />
        </Card>
      ) : (
        <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
          <div className="min-w-0 space-y-6">
            <Attention dashboard={d} isManager={isManager} />
            <Card className="p-5">
              {d ? <TrendChart days={d.trend} /> : <div className="skeleton h-56" />}
            </Card>
          </div>
          <div className="space-y-6">
            {isManager && <Workload />}
            <Categories counts={d?.activeByCategory} />
            <Activity items={d?.activity} />
          </div>
        </div>
      )}
    </div>
  );
}

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

function Attention({ dashboard: d, isManager }: { dashboard?: Dashboard; isManager: boolean }) {
  const queues = useMemo(() => QUEUES.filter((q) => isManager || !q.managerOnly), [isManager]);
  const [picked, setPicked] = useState<QueueKey | null>(null);
  const [assigning, setAssigning] = useState<RequestSummary | null>(null);
  const move = useMoveRequest();
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  // Open once on the first queue with something in it; later refreshes never switch tabs.
  useEffect(() => {
    if (picked === null && d) {
      setPicked(queues.find((q) => d.queues[q.key].total > 0)?.key ?? 'urgent');
    }
  }, [picked, d, queues]);
  const active = picked ?? 'urgent';
  const current = queues.find((q) => q.key === active) ?? queues[0];

  /** Arrow keys, Home and End move between tabs, as in the WAI-ARIA tabs pattern. */
  const onTabKey = (e: KeyboardEvent, index: number) => {
    const last = queues.length - 1;
    const next =
      e.key === 'ArrowRight'
        ? index === last
          ? 0
          : index + 1
        : e.key === 'ArrowLeft'
          ? index === 0
            ? last
            : index - 1
          : e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? last
              : null;
    if (next === null) return;
    e.preventDefault();
    const q = queues[next];
    if (q) setPicked(q.key);
    tabs.current[next]?.focus();
  };
  const queue = d?.queues[active];

  return (
    <Card className="overflow-hidden">
      <div className="flex items-center justify-between gap-3 px-5 pt-4">
        <h2 className="font-display text-lg font-semibold">Needs attention</h2>
        {current?.seeAll && (
          <Link
            to={current.seeAll}
            className="inline-flex items-center gap-1 text-sm text-brand-text hover:underline"
          >
            See all <ArrowRight className="size-3.5" aria-hidden />
          </Link>
        )}
      </div>
      <div
        role="tablist"
        aria-label="Queues"
        className="mt-3 flex gap-1 overflow-x-auto border-b border-line px-3"
      >
        {queues.map((q, index) => {
          const total = d?.queues[q.key].total;
          const selected = q.key === active;
          return (
            <button
              key={q.key}
              ref={(el) => {
                tabs.current[index] = el;
              }}
              type="button"
              role="tab"
              id={`queue-tab-${q.key}`}
              aria-controls="queue-panel"
              aria-selected={selected}
              tabIndex={selected ? 0 : -1}
              onClick={() => setPicked(q.key)}
              onKeyDown={(e) => onTabKey(e, index)}
              className={`-mb-px flex shrink-0 items-center gap-2 border-b-2 px-2.5 pb-2.5 pt-1 text-sm ${
                selected
                  ? 'border-brand font-medium text-ink'
                  : 'border-transparent text-muted hover:text-ink'
              }`}
            >
              <q.icon className="size-4" aria-hidden />
              {q.label}
              {total !== undefined && (
                <span
                  className={`rounded-full px-1.5 text-xs tabular-nums ${
                    total > 0 && (q.key === 'urgent' || q.key === 'unassigned')
                      ? 'bg-alarm-soft text-alarm-text'
                      : 'bg-sunken text-muted'
                  }`}
                >
                  {total}
                </span>
              )}
            </button>
          );
        })}
      </div>
      <div role="tabpanel" id="queue-panel" aria-labelledby={`queue-tab-${active}`}>
        {!queue ? (
          <div className="space-y-3 p-5">
            {[0, 1, 2].map((i) => (
              <div key={i} className="skeleton h-10" />
            ))}
          </div>
        ) : queue.items.length === 0 ? (
          <div className="flex flex-col items-center px-6 py-10 text-center">
            <span className="grid size-11 place-items-center rounded-2xl bg-ok-soft text-ok-text">
              <PartyPopper className="size-5" aria-hidden />
            </span>
            <p className="mt-3 font-medium">All clear</p>
            <p className="mt-1 text-sm text-muted">{current?.empty}</p>
          </div>
        ) : (
          <ul className="divide-y divide-line">
            {queue.items.map((r) => (
              <li key={r.id} className="relative flex items-center gap-4 py-3 pl-6 pr-5">
                <span
                  aria-hidden
                  className={`absolute inset-y-2 left-0 w-1 rounded-r ${URGENCY_STRIP[r.urgency]}`}
                />
                <div className="min-w-0 flex-1">
                  <Link
                    to={`/requests/${r.id}`}
                    className="block truncate font-medium hover:text-brand-text"
                  >
                    {r.title}
                  </Link>
                  <p className="mt-0.5 flex flex-wrap items-center gap-x-3 text-xs text-muted">
                    <span className="font-mono">{r.ref}</span>
                    <span>
                      {r.building.name}, {r.unit.label}
                    </span>
                    <span>
                      {active === 'stale'
                        ? `last change ${timeAgo(r.updatedAt)}`
                        : `reported ${timeAgo(r.createdAt)}`}
                    </span>
                    {r.assignee && <span>{r.assignee.name}</span>}
                  </p>
                </div>
                <span className="hidden sm:block">
                  <UrgencyLabel urgency={r.urgency} />
                </span>
                {active === 'unassigned' && isManager ? (
                  <Button className="h-8" onClick={() => setAssigning(r)}>
                    Assign
                  </Button>
                ) : (
                  <StatusBadge status={r.status} />
                )}
              </li>
            ))}
            {queue.total > queue.items.length && (
              <li className="px-5 py-2.5 text-center text-sm text-muted">
                {current?.seeAll ? (
                  <Link to={current.seeAll} className="text-brand-text hover:underline">
                    {queue.total - queue.items.length} more
                  </Link>
                ) : (
                  `The ${queue.items.length} oldest of ${queue.total}`
                )}
              </li>
            )}
          </ul>
        )}
      </div>
      <AssignDialog
        request={assigning}
        onClose={() => setAssigning(null)}
        onAssign={(assigneeId) => {
          if (assigning) move.mutate({ id: assigning.id, to: 'assigned', assigneeId });
          setAssigning(null);
        }}
      />
    </Card>
  );
}

function Workload() {
  const staff = useStaff();
  const max = Math.max(1, ...(staff.data?.map((s) => s.activeAssignments) ?? [1]));
  return (
    <Card className="p-5">
      <h2 className="font-display text-lg font-semibold">Technicians</h2>
      <p className="text-xs text-muted">Active jobs each</p>
      {staff.isPending ? (
        <div className="mt-4 space-y-3">
          <div className="skeleton h-6" />
          <div className="skeleton h-6" />
        </div>
      ) : staff.isError ? (
        <p className="mt-3 text-sm text-alarm-text">Could not load technicians.</p>
      ) : staff.data.length === 0 ? (
        <p className="mt-3 text-sm text-muted">No technicians work in your buildings yet.</p>
      ) : (
        <ul className="mt-4 space-y-3">
          {staff.data.map((s) => (
            <li key={s.id}>
              <Link
                to={`/requests?assignee=${s.id}`}
                className="group flex items-center gap-3 text-sm"
              >
                <span className="grid size-7 shrink-0 place-items-center rounded-full bg-brand-soft text-xs font-semibold text-brand-text">
                  {s.name[0]}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex justify-between">
                    <span className="truncate group-hover:text-brand-text">{s.name}</span>
                    <span className="tabular-nums text-muted">{s.activeAssignments}</span>
                  </span>
                  <span className="mt-1 block h-1.5 rounded-full bg-sunken">
                    <span
                      className="block h-full rounded-full bg-brand"
                      style={{ width: `${(s.activeAssignments / max) * 100}%` }}
                    />
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function Categories({ counts }: { counts?: Dashboard['activeByCategory'] }) {
  const rows = counts
    ? CATEGORIES.map((c) => ({ c, n: counts[c] }))
        .filter((r) => r.n > 0)
        .sort((a, b) => b.n - a.n)
    : [];
  const max = Math.max(1, ...rows.map((r) => r.n));
  return (
    <Card className="p-5">
      <h2 className="font-display text-lg font-semibold">Active by category</h2>
      {!counts ? (
        <div className="skeleton mt-4 h-24" />
      ) : rows.length === 0 ? (
        <p className="mt-3 text-sm text-muted">No active requests.</p>
      ) : (
        <ul className="mt-4 space-y-2.5">
          {rows.map(({ c, n }) => (
            <li key={c}>
              <Link to={`/requests?category=${c}`} className="group block text-sm">
                <span className="flex justify-between">
                  <span className="group-hover:text-brand-text">{CATEGORY_LABELS[c]}</span>
                  <span className="tabular-nums text-muted">{n}</span>
                </span>
                <span className="mt-1 block h-1.5 rounded-full bg-sunken">
                  <span
                    className="block h-full rounded-full bg-brand"
                    style={{ width: `${(n / max) * 100}%` }}
                  />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

const ACTIVITY_ICON: Record<ActivityItem['type'], typeof Siren> = {
  created: Sparkles,
  updated: RefreshCw,
  assigned: UserPlus,
  status_changed: Wrench,
  comment: MessageSquare,
  attachment_added: Plus,
  marked_duplicate: RefreshCw,
};

function activityText(a: ActivityItem) {
  switch (a.type) {
    case 'created':
      return 'reported';
    case 'assigned':
      return `assigned ${a.to ?? 'a technician'} to`;
    case 'status_changed':
      return `moved to ${STATUS_LABELS[a.to as RequestStatus] ?? a.to}:`;
    case 'comment':
      return a.internal ? 'left a staff note on' : 'wrote on';
    case 'attachment_added':
      return 'added a photo to';
    case 'marked_duplicate':
      return 'linked as a duplicate:';
    default:
      return 'updated';
  }
}

function Activity({ items }: { items?: ActivityItem[] }) {
  return (
    <Card className="p-5">
      <h2 className="font-display text-lg font-semibold">Recent activity</h2>
      {!items ? (
        <div className="mt-4 space-y-3">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="skeleton h-8" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <p className="mt-3 text-sm text-muted">Nothing has happened yet.</p>
      ) : (
        <ol className="mt-4 space-y-4">
          {items.map((a) => {
            const Icon = ACTIVITY_ICON[a.type];
            return (
              <li key={a.id} className="flex gap-3 text-sm">
                <span
                  className={`grid size-7 shrink-0 place-items-center rounded-full ${
                    a.internal ? 'bg-hold-soft text-hold-text' : 'bg-sunken text-muted'
                  }`}
                >
                  <Icon className="size-3.5" aria-hidden />
                </span>
                <div className="min-w-0">
                  <p className="leading-snug">
                    <span className="font-medium">{a.actor?.name ?? 'System'}</span>{' '}
                    {activityText(a)}{' '}
                    <Link
                      to={`/requests/${a.request.id}`}
                      className="text-brand-text hover:underline"
                    >
                      {a.request.ref}
                    </Link>
                  </p>
                  {a.excerpt && (
                    <p className="mt-0.5 line-clamp-2 text-xs text-muted">“{a.excerpt}”</p>
                  )}
                  <time dateTime={a.createdAt} className="text-xs text-faint">
                    {timeAgo(a.createdAt)}
                  </time>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </Card>
  );
}
