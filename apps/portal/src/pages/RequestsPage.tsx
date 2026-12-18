import {
  CATEGORIES,
  CATEGORY_LABELS,
  type RequestStatus,
  type RequestSummary,
  URGENCIES,
  URGENCY_LABELS,
} from '@building-desk/shared';
import { Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { StatusBadge, URGENCY_STRIP, UrgencyLabel } from '../components/badges';
import { Kpis } from '../components/Kpis';
import { Button, Card, EmptyState, ErrorState, inputClass, SkeletonRows } from '../components/ui';
import { useUser } from '../lib/auth';
import { timeAgo } from '../lib/format';
import {
  type Filters,
  useBuildingChoice,
  useBuildings,
  useRequestList,
  useStaff,
  useStats,
} from '../lib/queries';

const TABS: { value: Filters['status'] | 'all'; label: string }[] = [
  { value: 'active', label: 'Active' },
  { value: 'open', label: 'Open' },
  { value: 'assigned', label: 'Assigned' },
  { value: 'in_progress', label: 'In progress' },
  { value: 'on_hold', label: 'On hold' },
  { value: 'resolved', label: 'Resolved' },
  { value: 'closed', label: 'Closed' },
  { value: 'all', label: 'All' },
];

export function RequestsPage() {
  const user = useUser();
  const isAdmin = user.role === 'admin';
  // Managers and the admin see every request they cover; a technician sees their own work.
  const isManager = user.role === 'manager' || isAdmin;
  const [params, setParams] = useSearchParams();
  const choice = useBuildingChoice(params.get('building'), isAdmin);
  const status = (params.get('status') ?? 'active') as Filters['status'] | 'all';
  const filters: Filters = {
    status: status === 'all' ? undefined : status,
    urgency: (params.get('urgency') as Filters['urgency']) || undefined,
    category: (params.get('category') as Filters['category']) || undefined,
    buildingId: choice.buildingId,
    assigneeId: params.get('assignee') || undefined,
    q: params.get('q') || undefined,
  };

  const setParam = (key: string, value: string | undefined) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };

  const stats = useStats();
  const staff = useStaff(user.role === 'manager');
  const buildings = useBuildings(isAdmin);
  const list = useRequestList(filters, choice.ready);
  const items = list.data?.pages.flatMap((p) => p.items) ?? [];
  const hasFilters = Boolean(
    filters.urgency || filters.category || filters.buildingId || filters.assigneeId || filters.q,
  );

  return (
    <div className="mx-auto max-w-6xl">
      <header>
        <h1 className="font-display text-3xl font-bold tracking-tight">
          {isManager ? 'Requests' : 'My work'}
        </h1>
        <p className="mt-1 text-sm text-muted">
          {isAdmin
            ? 'Every request in every building. You can read them all; managers make the changes.'
            : isManager
              ? 'Everything reported in your buildings.'
              : 'Requests assigned to you.'}
        </p>
      </header>

      <Kpis isManager={isManager} />

      <nav
        aria-label="Filter by status"
        className="mt-8 flex gap-1 overflow-x-auto border-b border-line"
      >
        {TABS.map((t) => {
          const active = status === t.value;
          const count = tabCount(t.value, stats.data?.byStatus);
          return (
            <button
              key={t.value}
              type="button"
              aria-current={active ? 'page' : undefined}
              onClick={() => setParam('status', t.value === 'active' ? undefined : t.value)}
              className={`-mb-px flex shrink-0 items-center gap-1.5 border-b-2 px-3 pb-2.5 pt-1 text-sm ${
                active
                  ? 'border-brand font-medium text-ink'
                  : 'border-transparent text-muted hover:text-ink'
              }`}
            >
              {t.label}
              {count !== null && <span className="text-xs text-muted">{count}</span>}
            </button>
          );
        })}
      </nav>

      <div className="mt-4 grid gap-2 sm:grid-cols-[1fr_auto_auto_auto]">
        <SearchBox value={filters.q ?? ''} onChange={(q) => setParam('q', q)} />
        <select
          aria-label="Urgency"
          value={filters.urgency ?? ''}
          onChange={(e) => setParam('urgency', e.target.value)}
          className={`${inputClass} sm:w-36`}
        >
          <option value="">Any urgency</option>
          <option value="urgent">High or emergency</option>
          {URGENCIES.map((u) => (
            <option key={u} value={u}>
              {URGENCY_LABELS[u]}
            </option>
          ))}
        </select>
        <select
          aria-label="Category"
          value={filters.category ?? ''}
          onChange={(e) => setParam('category', e.target.value)}
          className={`${inputClass} sm:w-44`}
        >
          <option value="">Any category</option>
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {CATEGORY_LABELS[c]}
            </option>
          ))}
        </select>
        {isAdmin && (
          <select
            aria-label="Building"
            value={filters.buildingId ?? ''}
            onChange={(e) => setParam('building', e.target.value || 'all')}
            className={`${inputClass} sm:w-44`}
          >
            <option value="">Every building</option>
            {buildings.data?.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        )}
        {user.role === 'manager' && (
          <select
            aria-label="Technician"
            value={filters.assigneeId ?? ''}
            onChange={(e) => setParam('assignee', e.target.value)}
            className={`${inputClass} sm:w-44`}
          >
            <option value="">Anyone</option>
            <option value="unassigned">Unassigned</option>
            {staff.data?.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        )}
      </div>

      <Card className="mt-4 overflow-hidden">
        {list.isPending ? (
          <SkeletonRows label="Loading requests" />
        ) : list.isError ? (
          <ErrorState message={list.error.message} onRetry={() => list.refetch()} />
        ) : items.length === 0 ? (
          <EmptyState
            icon={hasFilters ? Search : undefined}
            title={hasFilters ? 'No requests match these filters' : 'Nothing here'}
          >
            {hasFilters ? (
              <Button
                variant="quiet"
                onClick={() =>
                  setParams({
                    ...(status === 'active' ? {} : { status: status ?? '' }),
                    // An admin's saved building is a filter too; clearing shows every building.
                    ...(isAdmin ? { building: 'all' } : {}),
                  })
                }
              >
                Clear filters
              </Button>
            ) : isManager ? (
              'New requests from tenants will show up here.'
            ) : (
              'When a manager assigns you a request, it will show up here.'
            )}
          </EmptyState>
        ) : (
          <RequestTable items={items} />
        )}
      </Card>

      {list.hasNextPage && (
        <div className="mt-4 flex justify-center">
          <Button
            variant="secondary"
            busy={list.isFetchingNextPage}
            onClick={() => list.fetchNextPage()}
          >
            Show more
          </Button>
        </div>
      )}
    </div>
  );
}

function RequestTable({ items }: { items: RequestSummary[] }) {
  const navigate = useNavigate();
  return (
    <table className="w-full text-left text-sm">
      <caption className="sr-only">Maintenance requests</caption>
      <thead className="border-b border-line bg-raise text-xs text-muted">
        <tr>
          <th scope="col" className="w-1 p-0">
            <span className="sr-only">Urgency colour</span>
          </th>
          <th scope="col" className="py-2.5 pl-4 pr-2 font-medium">
            Request
          </th>
          <th scope="col" className="hidden px-2 font-medium md:table-cell">
            Unit
          </th>
          <th scope="col" className="hidden px-2 font-medium lg:table-cell">
            Urgency
          </th>
          <th scope="col" className="px-2 font-medium">
            Status
          </th>
          <th scope="col" className="hidden px-2 font-medium md:table-cell">
            Technician
          </th>
          <th scope="col" className="hidden py-2.5 pl-2 pr-4 text-right font-medium sm:table-cell">
            Updated
          </th>
        </tr>
      </thead>
      <tbody>
        {items.map((r, i) => (
          <tr
            key={r.id}
            onClick={() => navigate(`/requests/${r.id}`)}
            className="animate-rise cursor-pointer border-b border-line transition-colors last:border-0 hover:bg-raise"
            style={{ animationDelay: `${Math.min(i, 12) * 18}ms` }}
          >
            <td className={`w-1 p-0 ${URGENCY_STRIP[r.urgency]}`} aria-hidden />
            <td className="py-3 pl-4 pr-2">
              <Link
                to={`/requests/${r.id}`}
                className="font-medium hover:underline"
                onClick={(e) => e.stopPropagation()}
              >
                {r.title}
              </Link>
              <div className="mt-0.5 text-xs text-muted">
                <span className="font-mono">{r.ref}</span> · {CATEGORY_LABELS[r.category]}
                {r.location ? ` · ${r.location}` : ''}
              </div>
            </td>
            <td className="hidden px-2 md:table-cell">
              <div>{r.unit.label}</div>
              <div className="text-xs text-muted">{r.building.name}</div>
            </td>
            <td className="hidden px-2 lg:table-cell">
              <UrgencyLabel urgency={r.urgency} />
            </td>
            <td className="px-2">
              <StatusBadge status={r.status} />
            </td>
            <td className="hidden px-2 md:table-cell">
              {r.assignee?.name ?? <span className="text-muted">Unassigned</span>}
            </td>
            <td className="hidden py-3 pl-2 pr-4 text-right text-muted sm:table-cell">
              <time dateTime={r.updatedAt}>{timeAgo(r.updatedAt)}</time>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function SearchBox({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  useEffect(() => {
    if (text === value) return;
    const t = setTimeout(() => onChange(text.trim()), 300);
    return () => clearTimeout(t);
  }, [text, value, onChange]);
  return (
    <label className="relative block">
      <span className="sr-only">Search requests</span>
      <Search
        className="pointer-events-none absolute left-3 top-2.5 size-4 text-muted"
        aria-hidden
      />
      <input
        type="search"
        placeholder="Search by title, description or BD number"
        value={text}
        onChange={(e) => setText(e.target.value)}
        className={`${inputClass} pl-9`}
      />
    </label>
  );
}

function tabCount(value: Filters['status'] | 'all', byStatus?: Record<RequestStatus, number>) {
  if (!byStatus) return null;
  if (value === 'all') return Object.values(byStatus).reduce((a, b) => a + b, 0);
  if (value === 'active')
    return byStatus.open + byStatus.assigned + byStatus.in_progress + byStatus.on_hold;
  return value ? byStatus[value as RequestStatus] : null;
}
