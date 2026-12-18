import {
  ACTIVE_STATUSES,
  type ActivityPage,
  type AdminOverview,
  CATEGORIES,
  type ConsoleActivityItem,
  formatRef,
  type PeoplePage,
  type Person,
  type Role,
} from '@building-desk/shared';
import { type SQL, sql } from 'drizzle-orm';
import type { Db } from '../db/client';
import { forbidden, notFound } from '../lib/problem';
import type { AuthUser } from '../types';
import { audit } from './audit';

/*
 * The admin console: the whole organisation at a glance. Admins read across every building
 * but change only accounts and system settings; managers keep running the requests.
 */

const PEOPLE_PAGE_SIZE = 25;
const ACTIVITY_PAGE_SIZE = 40;
/** Medians and shares look back this far, so one old outlier does not colour today. */
const WINDOW_DAYS = 90;
const WEEKS = 12;

const active = sql.raw(`(${ACTIVE_STATUSES.map((s) => `'${s}'`).join(', ')})`);
const hours = (from: string, to: string) => sql.raw(`extract(epoch from (${to} - ${from})) / 3600`);
/** A tenant with no active tenancy: a manager ended it, which also turned the account off. */
const movedOut = sql`(u.role = 'tenant' and not exists (
  select 1 from tenancies t where t.user_id = u.id and t.active))`;

const median = (expr: SQL, where?: SQL) =>
  sql`(percentile_cont(0.5) within group (order by ${expr})${where ? sql` filter (where ${where})` : sql``})::float8`;
const round1 = (n: number | null) => (n === null ? null : Math.round(n * 10) / 10);

async function rows<T>(db: Db, query: SQL): Promise<T[]> {
  return (await db.execute(query)).rows as T[];
}

// Overview ------------------------------------------------------------------------------------

export async function getOverview(
  db: Db,
  buildingId?: string,
  timeZone = 'UTC',
): Promise<AdminOverview> {
  // Every request query below aliases the table as r.
  const inBuilding = buildingId ? sql`and r.building_id = ${buildingId}` : sql``;
  const since = sql`now() - make_interval(days => ${WINDOW_DAYS})`;
  const fixHours = hours('r.created_at', 'r.resolved_at');

  const [people, totals, response, weekly, backlog, buildings, byCategory, technicians] =
    await Promise.all([
      rows<{ role: Role; status: string; n: number }>(
        db,
        sql`select u.role, case when ${movedOut} then 'moved_out' else u.status::text end as status,
          count(*)::int as n from users u group by 1, 2`,
      ),
      rows<{ open: number; emergency: number; reported: number; fixed: number }>(
        db,
        sql`select
          count(*) filter (where r.status in ${active})::int as open,
          count(*) filter (where r.status in ${active} and r.urgency = 'emergency')::int as emergency,
          count(*) filter (where r.created_at > now() - interval '30 days')::int as reported,
          count(*) filter (where r.resolved_at > now() - interval '30 days')::int as fixed
        from maintenance_requests r where true ${inBuilding}`,
      ),
      // First response: the first thing a technician or manager did on the request.
      rows<{ first: number | null; within_day: number | null; fix: number | null }>(
        db,
        sql`with firsts as (
          select r.id, r.created_at,
            (select min(e.created_at) from request_events e join users u on u.id = e.actor_id
              where e.request_id = r.id and u.role in ('technician', 'manager')) as answered_at
          from maintenance_requests r
          where r.created_at > ${since} ${inBuilding}
        )
        select
          ${median(hours('created_at', 'answered_at'), sql`answered_at is not null`)} as first,
          (avg(case when answered_at <= created_at + interval '1 day' then 1.0 else 0.0 end)
            filter (where created_at < now() - interval '1 day'))::float8 as within_day,
          (select ${median(fixHours)} from maintenance_requests r
            where r.resolved_at > ${since} ${inBuilding}) as fix
        from firsts`,
      ),
      rows<{ week: string; reported: number; fixed: number; fix: number | null }>(
        db,
        // Weeks start on Monday at midnight in the viewer's time zone.
        sql`select lw::date::text as week,
          (select count(*)::int from maintenance_requests r
            where r.created_at >= w.s and r.created_at < w.e ${inBuilding}) as reported,
          (select count(*)::int from maintenance_requests r
            where r.resolved_at >= w.s and r.resolved_at < w.e ${inBuilding}) as fixed,
          (select ${median(fixHours)} from maintenance_requests r
            where r.resolved_at >= w.s and r.resolved_at < w.e ${inBuilding}) as fix
        from generate_series(
            date_trunc('week', now() at time zone ${timeZone}) - make_interval(weeks => ${WEEKS - 1}::int),
            date_trunc('week', now() at time zone ${timeZone}), interval '1 week') as lw
          cross join lateral (select lw at time zone ${timeZone} as s,
                                     (lw + interval '1 week') at time zone ${timeZone} as e) w
        order by lw`,
      ),
      rows<{ a: number; b: number; c: number; d: number }>(
        db,
        sql`select
          count(*) filter (where r.created_at > now() - interval '1 day')::int as a,
          count(*) filter (where r.created_at <= now() - interval '1 day'
                             and r.created_at > now() - interval '3 days')::int as b,
          count(*) filter (where r.created_at <= now() - interval '3 days'
                             and r.created_at > now() - interval '7 days')::int as c,
          count(*) filter (where r.created_at <= now() - interval '7 days')::int as d
        from maintenance_requests r where r.status in ${active} ${inBuilding}`,
      ),
      rows<{
        id: string;
        name: string;
        units: number;
        occupied: number;
        technicians: number;
        open: number;
        fixed: number;
        fix: number | null;
      }>(
        db,
        sql`select b.id, b.name,
          (select count(*)::int from units un where un.building_id = b.id) as units,
          (select count(*)::int from tenancies t join units un on un.id = t.unit_id
            where un.building_id = b.id and t.active) as occupied,
          (select count(*)::int from staff_buildings sb join users u on u.id = sb.user_id
            where sb.building_id = b.id and u.role = 'technician' and u.status = 'active') as technicians,
          (select count(*)::int from maintenance_requests r
            where r.building_id = b.id and r.status in ${active}) as open,
          (select count(*)::int from maintenance_requests r
            where r.building_id = b.id and r.resolved_at > now() - interval '30 days') as fixed,
          (select ${median(fixHours)} from maintenance_requests r
            where r.building_id = b.id and r.resolved_at > ${since}) as fix
        from buildings b order by b.name`,
      ),
      rows<{ category: (typeof CATEGORIES)[number]; n: number; fix: number | null }>(
        db,
        sql`select r.category, count(*)::int as n,
          ${median(fixHours, sql`r.resolved_at is not null`)} as fix
        from maintenance_requests r where r.created_at > ${since} ${inBuilding}
        group by r.category`,
      ),
      rows<{ id: string; name: string; open: number; fixed: number; fix: number | null }>(
        db,
        sql`select u.id, u.name,
          (select count(*)::int from maintenance_requests r
            where r.assignee_id = u.id and r.status in ${active} ${inBuilding}) as open,
          (select count(*)::int from maintenance_requests r
            where r.assignee_id = u.id and r.resolved_at > now() - interval '30 days' ${inBuilding}) as fixed,
          (select ${median(fixHours)} from maintenance_requests r
            where r.assignee_id = u.id and r.resolved_at > ${since} ${inBuilding}) as fix
        from users u
        where u.role = 'technician' and u.status = 'active'
          ${buildingId ? sql`and exists (select 1 from staff_buildings sb where sb.user_id = u.id and sb.building_id = ${buildingId})` : sql``}
        order by open desc, u.name
        limit 20`,
      ),
    ]);

  const count = (role: Role) =>
    people.filter((p) => p.role === role && p.status === 'active').reduce((n, p) => n + p.n, 0);
  const t = totals[0];
  const r = response[0];
  const b = backlog[0];
  const categories = new Map(byCategory.map((c) => [c.category, c]));

  return {
    people: {
      tenants: count('tenant'),
      technicians: count('technician'),
      managers: count('manager'),
      admins: count('admin'),
      suspended: people.filter((p) => p.status === 'disabled').reduce((n, p) => n + p.n, 0),
    },
    requests: {
      open: t?.open ?? 0,
      emergencyOpen: t?.emergency ?? 0,
      reported30: t?.reported ?? 0,
      fixed30: t?.fixed ?? 0,
    },
    response: {
      firstResponseHours: round1(r?.first ?? null),
      fixHours: round1(r?.fix ?? null),
      answeredWithinDay: r?.within_day ?? null,
    },
    weekly: weekly.map((w) => ({
      weekStart: w.week,
      reported: w.reported,
      fixed: w.fixed,
      fixHours: round1(w.fix),
    })),
    backlogAge: {
      underDay: b?.a ?? 0,
      oneToThree: b?.b ?? 0,
      threeToSeven: b?.c ?? 0,
      overWeek: b?.d ?? 0,
    },
    buildings: buildings
      .filter((x) => !buildingId || x.id === buildingId)
      .map((x) => ({
        id: x.id,
        name: x.name,
        units: x.units,
        occupied: x.occupied,
        technicians: x.technicians,
        open: x.open,
        fixed30: x.fixed,
        fixHours: round1(x.fix),
      })),
    byCategory: CATEGORIES.map((category) => ({
      category,
      reported90: categories.get(category)?.n ?? 0,
      fixHours: round1(categories.get(category)?.fix ?? null),
    })),
    technicians: technicians.map((x) => ({
      id: x.id,
      name: x.name,
      open: x.open,
      fixed30: x.fixed,
      fixHours: round1(x.fix),
    })),
  };
}

/** The building list for the overview's filter. */
export async function listBuildings(db: Db) {
  return rows<{ id: string; name: string }>(db, sql`select id, name from buildings order by name`);
}

// People --------------------------------------------------------------------------------------

type PersonRow = {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  role: Role;
  status: 'active' | 'disabled';
  buildings: string[] | null;
  building_ids: string[] | null;
  unit: string | null;
  joined_at: Date;
  last_seen_at: Date | null;
  total: number;
  open: number;
  moved_out: boolean;
};

const personColumns = sql`u.id, u.name, u.email::text as email, u.phone, u.role, u.status,
  array(
    select b.name from tenancies t join units un on un.id = t.unit_id
      join buildings b on b.id = un.building_id where t.user_id = u.id and t.active
    union
    select b.name from staff_buildings sb join buildings b on b.id = sb.building_id
      where sb.user_id = u.id
    order by 1) as buildings,
  array(select sb.building_id from staff_buildings sb where sb.user_id = u.id) as building_ids,
  (select un.label from tenancies t join units un on un.id = t.unit_id
    where t.user_id = u.id and t.active limit 1) as unit,
  u.created_at as joined_at,
  (select max(rt.created_at) from refresh_tokens rt where rt.user_id = u.id) as last_seen_at,
  (select count(*)::int from maintenance_requests r
    where r.tenant_id = u.id or r.assignee_id = u.id) as total,
  (select count(*)::int from maintenance_requests r
    where (r.tenant_id = u.id or r.assignee_id = u.id) and r.status in ${active}) as open,
  ${movedOut} as moved_out`;

/** Why `admin` may not change this account's access, or null when they may. */
function lockedReason(admin: AuthUser, row: { id: string; role: Role; moved_out: boolean }) {
  if (row.id === admin.id) return 'You cannot suspend your own account.';
  if (row.role === 'admin') return 'Admins cannot suspend other admins.';
  // Restoring would let a former tenant back into requests from a flat they have left.
  if (row.moved_out) return 'Their tenancy has ended. A manager can invite them to a unit again.';
  return null;
}

const toPerson = (admin: AuthUser, r: PersonRow): Person => ({
  id: r.id,
  name: r.name,
  email: r.email,
  phone: r.phone,
  role: r.role,
  status: r.status,
  buildings: r.buildings ?? [],
  buildingIds: r.building_ids ?? [],
  unit: r.unit,
  joinedAt: new Date(r.joined_at).toISOString(),
  lastSeenAt: r.last_seen_at ? new Date(r.last_seen_at).toISOString() : null,
  requests: { total: r.total, open: r.open },
  movedOut: r.moved_out,
  lockedReason: lockedReason(admin, r),
});

export async function listPeople(
  db: Db,
  admin: AuthUser,
  query: { role?: Role; status?: 'active' | 'disabled'; q?: string; page: number },
): Promise<PeoplePage> {
  // The search is matched as plain text: % and _ in it are not wildcards.
  const pattern = query.q ? `%${query.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%` : null;
  const filter = sql`true
    ${query.status ? sql`and u.status = ${query.status}` : sql``}
    ${pattern ? sql`and (u.name ilike ${pattern} or u.email::text ilike ${pattern})` : sql``}`;
  const byRole = query.role ? sql`and u.role = ${query.role}` : sql``;

  const [items, counts] = await Promise.all([
    rows<PersonRow>(
      db,
      sql`select ${personColumns} from users u where ${filter} ${byRole}
        order by case u.role when 'admin' then 0 when 'manager' then 1
                             when 'technician' then 2 else 3 end, u.name, u.id
        limit ${PEOPLE_PAGE_SIZE} offset ${(query.page - 1) * PEOPLE_PAGE_SIZE}`,
    ),
    rows<{ role: Role; n: number }>(
      db,
      sql`select u.role, count(*)::int as n from users u where ${filter} group by u.role`,
    ),
  ]);
  const n = (role: Role) => counts.find((c) => c.role === role)?.n ?? 0;
  const all = counts.reduce((s, c) => s + c.n, 0);
  return {
    items: items.map((r) => toPerson(admin, r)),
    total: query.role ? n(query.role) : all,
    pageSize: PEOPLE_PAGE_SIZE,
    counts: {
      all,
      tenant: n('tenant'),
      technician: n('technician'),
      manager: n('manager'),
      admin: n('admin'),
    },
  };
}

export async function getPerson(db: Db, admin: AuthUser, id: string) {
  const [row] = await rows<PersonRow>(
    db,
    sql`select ${personColumns} from users u where u.id = ${id}`,
  );
  if (!row) throw notFound('Person');
  return toPerson(admin, row);
}

/**
 * Suspends or restores an account. Suspending signs the person out everywhere at once: every
 * request checks the account is active, and their sessions are revoked as well.
 */
export async function setAccess(
  db: Db,
  admin: AuthUser,
  id: string,
  status: 'active' | 'disabled',
): Promise<Person> {
  const person = await getPerson(db, admin, id);
  if (person.lockedReason) throw forbidden(person.lockedReason);
  if (person.status === status) return person;
  await db.transaction(async (tx) => {
    await tx.execute(sql`update users set status = ${status}, updated_at = now() where id = ${id}`);
    if (status === 'disabled') {
      await tx.execute(
        sql`update refresh_tokens set revoked_at = now() where user_id = ${id} and revoked_at is null`,
      );
    }
    await audit(tx, admin.id, status === 'disabled' ? 'account_suspended' : 'account_restored', {
      subjectId: id,
    });
  });
  return getPerson(db, admin, id);
}

// Activity ------------------------------------------------------------------------------------

type ActivityRow = {
  id: string;
  cursor: string;
  kind: ConsoleActivityItem['kind'];
  action: string;
  at: Date;
  actor_name: string | null;
  actor_role: Role | null;
  request_id: string | null;
  number: number | null;
  title: string | null;
  subject: string | null;
  data: Record<string, unknown>;
  internal: boolean;
};

const SETTINGS_ACTIONS = [
  'ai_settings_changed',
  'ai_key_saved',
  'ai_key_removed',
  'ai_model_downloaded',
];

/** Request changes and account or settings changes, newest first, in one list. */
export async function listActivity(
  db: Db,
  query: { kind?: ConsoleActivityItem['kind']; before?: string },
): Promise<ActivityPage> {
  const [beforeAt, beforeId] = query.before?.split('|') ?? [];
  const before =
    beforeAt && beforeId
      ? sql`and (at, id) < (${beforeAt}::timestamptz, ${beforeId}::uuid)`
      : sql``;
  const kind = query.kind ? sql`and kind = ${query.kind}` : sql``;
  const found = await rows<ActivityRow>(
    db,
    sql`select x.*, x.at::text || '|' || x.id as cursor from (
      select e.id, 'requests' as kind, e.type::text as action, e.created_at as at,
        a.name as actor_name, a.role as actor_role, r.id as request_id, r.number, r.title,
        null as subject, e.data, e.visibility = 'staff' as internal
      from request_events e
      join maintenance_requests r on r.id = e.request_id
      left join users a on a.id = e.actor_id
      union all
      select l.id,
        case when l.action::text in (${sql.join(
          SETTINGS_ACTIONS.map((s) => sql`${s}`),
          sql`, `,
        )}) then 'settings' else 'accounts' end as kind,
        l.action::text, l.created_at, a.name, a.role, null, null, null,
        coalesce(s.name, l.data->>'name') as subject, l.data, false
      from audit_log l
      left join users a on a.id = l.actor_id
      left join users s on s.id = l.subject_id
    ) x where true ${kind} ${before}
    order by at desc, id desc
    limit ${ACTIVITY_PAGE_SIZE}`,
  );

  const items = found.map((r): ConsoleActivityItem => {
    const at = new Date(r.at).toISOString();
    return {
      id: r.id,
      kind: r.kind,
      action: r.action,
      at,
      actor: r.actor_name && r.actor_role ? { name: r.actor_name, role: r.actor_role } : null,
      request:
        r.request_id && r.number !== null && r.title !== null
          ? { id: r.request_id, ref: formatRef(r.number), title: r.title }
          : null,
      subject: r.subject,
      detail: activityDetail(r),
      internal: r.internal,
    };
  });
  const last = found.at(-1);
  return {
    items,
    // The database's own timestamp text keeps microseconds, so no item is skipped or repeated.
    nextBefore: found.length === ACTIVITY_PAGE_SIZE && last ? last.cursor : null,
  };
}

/** One short fact per change. Message text is never shown here: the request page has it. */
function activityDetail(r: ActivityRow): string | null {
  const d = r.data;
  const text = (v: unknown) => (typeof v === 'string' && v ? v : null);
  switch (r.action) {
    case 'assigned':
      return text(d.assigneeName);
    case 'status_changed':
      return text(d.to);
    case 'ai_settings_changed':
      return d.provider ? `${d.provider} · ${d.model ?? ''}` : 'off';
    case 'ai_key_saved':
      return d.provider ? `${d.provider} · key ending ${d.hint ?? ''}` : null;
    case 'ai_key_removed':
      return text(d.provider);
    case 'ai_model_downloaded':
      return text(d.model);
    case 'tenant_invited':
      return text(d.unit);
    case 'staff_invited':
    case 'staff_buildings_changed':
      return text(d.place);
    default:
      return null;
  }
}
