import { type AdminInvite, type Person, ROLE_LABELS } from '@building-desk/shared';
import type { UseQueryResult } from '@tanstack/react-query';
import {
  Ban,
  Building2,
  CalendarDays,
  Mail,
  Pencil,
  Phone,
  RotateCcw,
  Search,
  UserPlus,
  X,
} from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { AddPersonDialog, BuildingChecks } from '../components/AddPersonDialog';
import { Button, Card, EmptyState, ErrorState, inputClass, SkeletonRows } from '../components/ui';
import { formatDateTime, timeAgo } from '../lib/format';
import {
  type PeopleFilters,
  useAdminInvites,
  useBuildings,
  usePeople,
  useRevokeAdminInvite,
  useSetAccess,
  useSetStaffBuildings,
} from '../lib/queries';
import { initials } from './AdminOverviewPage';

const TABS: { role?: Person['role']; label: string; count: keyof CountsKey }[] = [
  { label: 'Everyone', count: 'all' },
  { role: 'tenant', label: 'Tenants', count: 'tenant' },
  { role: 'technician', label: 'Technicians', count: 'technician' },
  { role: 'manager', label: 'Managers', count: 'manager' },
  { role: 'admin', label: 'Admins', count: 'admin' },
];
type CountsKey = { all: 0; tenant: 0; technician: 0; manager: 0; admin: 0 };

const ROLE_TONE: Record<Person['role'], string> = {
  tenant: 'bg-sunken text-muted',
  technician: 'bg-brand-soft text-brand-text',
  manager: 'bg-ok-soft text-ok-text',
  admin: 'bg-hold-soft text-hold-text',
};

export function PeoplePage() {
  const [params, setParams] = useSearchParams();
  const filters: PeopleFilters = {
    role: (params.get('role') as Person['role']) || undefined,
    status: (params.get('status') as Person['status']) || undefined,
    q: params.get('q') || undefined,
    page: Number(params.get('page')) || 1,
  };
  const set = (key: string, value: string | undefined) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key !== 'page') next.delete('page');
    setParams(next, { replace: true });
  };

  // The search box updates the address after a short pause, not on every key.
  const [text, setText] = useState(filters.q ?? '');
  // biome-ignore lint/correctness/useExhaustiveDependencies: set only changes with the address
  useEffect(() => {
    const timer = setTimeout(() => {
      if (text.trim() !== (filters.q ?? '')) set('q', text.trim() || undefined);
    }, 250);
    return () => clearTimeout(timer);
  }, [text]);

  const people = usePeople(filters);
  const invites = useAdminInvites();
  const [adding, setAdding] = useState(false);
  const showInvites = params.get('view') === 'invites';
  const pendingInvites = invites.data?.filter((i) => i.status === 'pending').length ?? 0;
  const [openId, setOpenId] = useState<string | null>(null);
  const open = people.data?.items.find((p) => p.id === openId) ?? null;
  const pages = people.data ? Math.max(1, Math.ceil(people.data.total / people.data.pageSize)) : 1;

  return (
    <div className="mx-auto max-w-6xl">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-muted">Admin</p>
          <h1 className="mt-1 font-display text-3xl font-bold tracking-tight">People</h1>
          <p className="mt-1 text-sm text-muted">
            Everyone with an account. Add people of any role, choose where staff work, and suspend
            or restore access.
          </p>
        </div>
        <Button onClick={() => setAdding(true)}>
          <UserPlus className="size-4" aria-hidden />
          Add person
        </Button>
      </header>
      {adding && (
        <AddPersonDialog
          onClose={() => {
            setAdding(false);
            invites.refetch();
          }}
        />
      )}

      <div
        role="tablist"
        aria-label="Role"
        className="mt-6 flex gap-1 overflow-x-auto border-b border-line"
      >
        {TABS.map((t) => {
          const selected = !showInvites && filters.role === t.role;
          return (
            <button
              key={t.label}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => {
                const next = new URLSearchParams(params);
                next.delete('view');
                next.delete('page');
                if (t.role) next.set('role', t.role);
                else next.delete('role');
                setParams(next, { replace: true });
              }}
              className={`-mb-px flex shrink-0 items-center gap-2 border-b-2 px-3 py-2.5 text-sm transition-colors ${
                selected
                  ? 'border-brand font-medium text-ink'
                  : 'border-transparent text-muted hover:text-ink'
              }`}
            >
              {t.label}
              <span className="rounded-full bg-sunken px-1.5 text-xs tabular-nums text-muted">
                {people.data?.counts[t.count] ?? '…'}
              </span>
            </button>
          );
        })}
        <button
          type="button"
          role="tab"
          aria-selected={showInvites}
          onClick={() => setParams({ view: 'invites' }, { replace: true })}
          className={`-mb-px flex shrink-0 items-center gap-2 border-b-2 px-3 py-2.5 text-sm transition-colors ${
            showInvites
              ? 'border-brand font-medium text-ink'
              : 'border-transparent text-muted hover:text-ink'
          }`}
        >
          Invites
          {pendingInvites > 0 && (
            <span className="rounded-full bg-brand-soft px-1.5 text-xs tabular-nums text-brand-text">
              {pendingInvites}
            </span>
          )}
        </button>
      </div>

      {showInvites ? (
        <InvitesView invites={invites} />
      ) : (
        <>
          <div className="mt-4 flex flex-col gap-2 sm:flex-row">
            <label className="relative flex-1">
              <span className="sr-only">Search by name or email</span>
              <Search
                className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint"
                aria-hidden
              />
              <input
                type="search"
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="Search by name or email"
                className={`${inputClass} pl-9`}
              />
            </label>
            <select
              aria-label="Status"
              value={filters.status ?? ''}
              onChange={(e) => set('status', e.target.value || undefined)}
              className={`${inputClass} sm:w-44`}
            >
              <option value="">Any status</option>
              <option value="active">Active</option>
              <option value="disabled">Suspended</option>
            </select>
          </div>

          <div className="mt-4 grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
            {open && (
              <div className="lg:sticky lg:top-6 lg:order-last">
                <PersonPanel person={open} onClose={() => setOpenId(null)} />
              </div>
            )}
            <Card className={`overflow-hidden ${open ? '' : 'lg:col-span-2'}`}>
              {people.isPending ? (
                <SkeletonRows label="Loading people" />
              ) : people.isError ? (
                <ErrorState message={people.error.message} onRetry={() => people.refetch()} />
              ) : people.data.items.length === 0 ? (
                <EmptyState icon={Search} title="Nobody matches">
                  <Button
                    variant="quiet"
                    onClick={() => {
                      setText('');
                      setParams({}, { replace: true });
                    }}
                  >
                    Clear filters
                  </Button>
                </EmptyState>
              ) : (
                <div
                  className={`overflow-x-auto transition-opacity ${people.isPlaceholderData ? 'opacity-60' : ''}`}
                >
                  <table className="w-full min-w-[42rem] text-left text-sm">
                    <caption className="sr-only">People</caption>
                    <thead className="border-b border-line bg-raise text-xs text-muted">
                      <tr>
                        <th className="px-4 py-2 font-medium">Name</th>
                        <th className="px-3 py-2 font-medium">Role</th>
                        <th className="px-3 py-2 font-medium">Where</th>
                        <th className="px-3 py-2 font-medium">Last seen</th>
                        <th className="px-3 py-2 text-right font-medium">Requests</th>
                        <th className="px-4 py-2 font-medium">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {people.data.items.map((p) => (
                        <tr
                          key={p.id}
                          className={`transition-colors hover:bg-raise ${openId === p.id ? 'bg-brand-soft/50' : ''}`}
                        >
                          <td className="px-4 py-2.5">
                            <button
                              type="button"
                              onClick={() => setOpenId(p.id)}
                              aria-expanded={openId === p.id}
                              className="flex items-center gap-3 text-left"
                            >
                              <Initials name={p.name} />
                              <span className="min-w-0">
                                <span className="block font-medium hover:text-brand-text">
                                  {p.name}
                                </span>
                                <span className="block truncate text-xs text-muted">{p.email}</span>
                              </span>
                            </button>
                          </td>
                          <td className="px-3 py-2.5">
                            <span
                              className={`rounded-full px-2 py-0.5 text-xs ${ROLE_TONE[p.role]}`}
                            >
                              {ROLE_LABELS[p.role]}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 text-muted">{where(p) || '–'}</td>
                          <td className="whitespace-nowrap px-3 py-2.5 text-muted">
                            {p.lastSeenAt ? timeAgo(p.lastSeenAt) : 'Never'}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums">
                            {p.requests.total}
                            {p.requests.open > 0 && (
                              <span className="text-muted"> · {p.requests.open} open</span>
                            )}
                          </td>
                          <td className="px-4 py-2.5">
                            <AccessBadge status={p.status} movedOut={p.movedOut} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {people.data && pages > 1 && (
                <nav
                  aria-label="Pages"
                  className="flex items-center justify-between border-t border-line px-4 py-2.5 text-sm"
                >
                  <Button
                    variant="quiet"
                    disabled={filters.page <= 1}
                    onClick={() => set('page', String(filters.page - 1))}
                  >
                    Previous
                  </Button>
                  <span className="text-muted">
                    Page {filters.page} of {pages}
                  </span>
                  <Button
                    variant="quiet"
                    disabled={filters.page >= pages}
                    onClick={() => set('page', String(filters.page + 1))}
                  >
                    Next
                  </Button>
                </nav>
              )}
            </Card>
          </div>
        </>
      )}
    </div>
  );
}

const where = (p: Person) => [p.buildings.join(', '), p.unit].filter(Boolean).join(', ');

function Initials({ name, large = false }: { name: string; large?: boolean }) {
  return (
    <span
      aria-hidden
      className={`grid shrink-0 place-items-center rounded-full bg-sunken font-semibold text-muted ${
        large ? 'size-14 text-lg' : 'size-8 text-xs'
      }`}
    >
      {initials(name)}
    </span>
  );
}

function AccessBadge({ status, movedOut }: { status: Person['status']; movedOut: boolean }) {
  if (movedOut)
    return (
      <span className="inline-flex items-center gap-1.5 text-xs text-muted">
        <span className="size-1.5 rounded-full bg-faint" aria-hidden />
        Moved out
      </span>
    );
  return status === 'active' ? (
    <span className="inline-flex items-center gap-1.5 text-xs text-ok-text">
      <span className="size-1.5 rounded-full bg-ok" aria-hidden />
      Active
    </span>
  ) : (
    <span className="inline-flex items-center gap-1.5 text-xs text-alarm-text">
      <span className="size-1.5 rounded-full bg-alarm" aria-hidden />
      Suspended
    </span>
  );
}

function PersonPanel({ person: p, onClose }: { person: Person; onClose: () => void }) {
  const setAccess = useSetAccess();
  const [confirming, setConfirming] = useState(false);
  const confirmRef = useRef<HTMLDivElement>(null);
  // Move focus into the confirmation, so keyboard and screen reader users land on it.
  useEffect(() => {
    if (confirming) confirmRef.current?.querySelector('button')?.focus();
  }, [confirming]);
  // A different person starts without a pending confirmation.
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset when the person changes
  useEffect(() => setConfirming(false), [p.id]);

  const suspend = () =>
    setAccess.mutate({ id: p.id, status: 'disabled' }, { onSuccess: () => setConfirming(false) });

  return (
    <Card className="animate-rise p-5">
      <section aria-label={`${p.name}'s details`}>
        <div className="flex items-start gap-3">
          <Initials name={p.name} large />
          <div className="min-w-0 flex-1">
            <h2 className="font-display text-xl font-semibold">{p.name}</h2>
            <p className="mt-0.5 flex flex-wrap items-center gap-2 text-sm">
              <span className={`rounded-full px-2 py-0.5 text-xs ${ROLE_TONE[p.role]}`}>
                {ROLE_LABELS[p.role]}
              </span>
              <AccessBadge status={p.status} movedOut={p.movedOut} />
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close details"
            className="rounded-lg p-1.5 text-muted hover:bg-sunken hover:text-ink"
          >
            <X className="size-4" aria-hidden />
          </button>
        </div>

        <dl className="mt-5 space-y-2.5 text-sm">
          <Fact icon={Mail} label="Email">
            <a href={`mailto:${p.email}`} className="break-all hover:text-brand-text">
              {p.email}
            </a>
          </Fact>
          <Fact icon={Phone} label="Phone">
            {p.phone ?? <span className="text-muted">Not given</span>}
          </Fact>
          <Fact icon={Building2} label={p.role === 'tenant' ? 'Home' : 'Works in'}>
            {p.role === 'technician' || p.role === 'manager' ? (
              <StaffBuildings person={p} />
            ) : p.role === 'admin' ? (
              'Whole organisation'
            ) : (
              where(p) || <span className="text-muted">Moved out</span>
            )}
          </Fact>
          <Fact icon={CalendarDays} label="Joined">
            {formatDateTime(p.joinedAt)}
            <span className="block text-xs text-muted">
              Last seen {p.lastSeenAt ? timeAgo(p.lastSeenAt) : 'never'}
            </span>
          </Fact>
        </dl>

        <div className="mt-4 grid grid-cols-2 gap-2">
          <div className="rounded-xl bg-raise px-3 py-2">
            <p className="text-xs text-muted">{p.role === 'tenant' ? 'Reported' : 'Jobs'}</p>
            <p className="text-lg font-semibold tabular-nums">{p.requests.total}</p>
          </div>
          <div className="rounded-xl bg-raise px-3 py-2">
            <p className="text-xs text-muted">Still open</p>
            <p className="text-lg font-semibold tabular-nums">{p.requests.open}</p>
          </div>
        </div>

        <div className="mt-5 border-t border-line pt-4">
          {p.lockedReason ? (
            <p className="text-sm text-muted">{p.lockedReason}</p>
          ) : p.status === 'disabled' ? (
            <Button
              variant="secondary"
              busy={setAccess.isPending}
              onClick={() => setAccess.mutate({ id: p.id, status: 'active' })}
            >
              <RotateCcw className="size-4" aria-hidden />
              Restore access
            </Button>
          ) : confirming ? (
            <div
              ref={confirmRef}
              role="alertdialog"
              aria-label="Suspend access"
              className="space-y-3"
            >
              <p className="text-sm">
                {p.name} is signed out everywhere at once and cannot sign in until you restore
                access. Their requests and history stay as they are.
              </p>
              {p.role === 'technician' && p.requests.open > 0 && (
                <p className="rounded-lg bg-hold-soft px-3 py-2 text-sm text-hold-text">
                  {p.requests.open} open {p.requests.open === 1 ? 'job stays' : 'jobs stay'}{' '}
                  assigned to them. Ask the building's manager to reassign{' '}
                  {p.requests.open === 1 ? 'it' : 'them'}.
                </p>
              )}
              <div className="flex gap-2">
                <Button variant="danger" busy={setAccess.isPending} onClick={suspend}>
                  Suspend {p.name.split(' ')[0]}
                </Button>
                <Button variant="quiet" onClick={() => setConfirming(false)}>
                  Keep access
                </Button>
              </div>
            </div>
          ) : (
            <Button variant="quiet" className="text-alarm-text" onClick={() => setConfirming(true)}>
              <Ban className="size-4" aria-hidden />
              Suspend access
            </Button>
          )}
        </div>
      </section>
    </Card>
  );
}

function Fact({
  icon: Icon,
  label,
  children,
}: {
  icon: typeof Mail;
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="flex gap-3">
      <Icon className="mt-0.5 size-4 shrink-0 text-faint" aria-hidden />
      <dt className="sr-only">{label}</dt>
      <dd className="min-w-0">{children}</dd>
    </div>
  );
}

/** Where a technician or manager works, with an inline editor. */
function StaffBuildings({ person: p }: { person: Person }) {
  const [editing, setEditing] = useState(false);
  const [selected, setSelected] = useState(p.buildingIds);
  const buildings = useBuildings(editing);
  const save = useSetStaffBuildings();
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset when the person changes
  useEffect(() => {
    setEditing(false);
    setSelected(p.buildingIds);
  }, [p.id]);

  if (!editing)
    return (
      <span className="flex items-start justify-between gap-2">
        <span>{p.buildings.join(', ') || <span className="text-muted">No building yet</span>}</span>
        <button
          type="button"
          onClick={() => {
            setSelected(p.buildingIds);
            setEditing(true);
          }}
          className="inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium text-brand-text hover:bg-brand-soft"
          aria-label={`Change the buildings ${p.name} works in`}
        >
          <Pencil className="size-3" aria-hidden />
          Change
        </button>
      </span>
    );
  return (
    <fieldset>
      <legend className="text-xs text-muted">Choose the buildings {p.name} works in</legend>
      {buildings.isPending ? (
        <p className="mt-2 text-xs text-muted">Loading buildings…</p>
      ) : (
        <BuildingChecks
          buildings={buildings.data ?? []}
          selected={selected}
          onChange={setSelected}
        />
      )}
      <div className="mt-3 flex gap-2">
        <Button
          busy={save.isPending}
          disabled={selected.length === 0}
          onClick={() =>
            save.mutate({ id: p.id, buildingIds: selected }, { onSuccess: () => setEditing(false) })
          }
        >
          Save
        </Button>
        <Button variant="quiet" onClick={() => setEditing(false)}>
          Cancel
        </Button>
      </div>
    </fieldset>
  );
}

const INVITE_TONE: Record<AdminInvite['status'], string> = {
  pending: 'bg-brand-soft text-brand-text',
  used: 'bg-ok-soft text-ok-text',
  expired: 'bg-sunken text-muted',
  revoked: 'bg-sunken text-muted',
};
const INVITE_LABEL: Record<AdminInvite['status'], string> = {
  pending: 'Waiting',
  used: 'Joined',
  expired: 'Expired',
  revoked: 'Cancelled',
};

function InvitesView({ invites }: { invites: UseQueryResult<AdminInvite[]> }) {
  const revoke = useRevokeAdminInvite();
  return (
    <Card className="mt-4 overflow-hidden">
      {invites.isPending ? (
        <SkeletonRows label="Loading invites" />
      ) : invites.isError ? (
        <ErrorState message={invites.error.message} onRetry={() => invites.refetch()} />
      ) : invites.data.length === 0 ? (
        <EmptyState icon={UserPlus} title="No invites yet">
          Use Add person to invite a tenant, technician, manager or admin.
        </EmptyState>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[44rem] text-left text-sm">
            <caption className="sr-only">Invites</caption>
            <thead className="border-b border-line bg-raise text-xs text-muted">
              <tr>
                <th className="px-4 py-2 font-medium">Person</th>
                <th className="px-3 py-2 font-medium">Role</th>
                <th className="px-3 py-2 font-medium">Where</th>
                <th className="px-3 py-2 font-medium">Status</th>
                <th className="px-3 py-2 font-medium">Invited</th>
                <th className="px-4 py-2">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {invites.data.map((i) => (
                <tr key={i.id}>
                  <td className="px-4 py-2.5">
                    <span className="block font-medium">{i.name}</span>
                    <span className="block text-xs text-muted">{i.email}</span>
                  </td>
                  <td className="px-3 py-2.5">
                    <span className={`rounded-full px-2 py-0.5 text-xs ${ROLE_TONE[i.role]}`}>
                      {ROLE_LABELS[i.role]}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 text-muted">{i.place}</td>
                  <td className="whitespace-nowrap px-3 py-2.5">
                    <span className={`rounded-full px-2 py-0.5 text-xs ${INVITE_TONE[i.status]}`}>
                      {INVITE_LABEL[i.status]}
                    </span>
                    {i.status === 'pending' && (
                      <span className="ml-2 text-xs text-muted">
                        until {formatDateTime(i.expiresAt)}
                      </span>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-muted">
                    {timeAgo(i.createdAt)}
                    {i.invitedBy && <span className="block text-xs">by {i.invitedBy}</span>}
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    {i.status === 'pending' && (
                      <Button
                        variant="quiet"
                        busy={revoke.isPending && revoke.variables === i.id}
                        onClick={() => revoke.mutate(i.id)}
                        aria-label={`Cancel the invite for ${i.name}`}
                      >
                        Cancel invite
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
