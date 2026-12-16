import { ACTIVE_STATUSES, CATEGORIES, type Dashboard, formatRef } from '@building-desk/shared';
import { and, asc, count, desc, eq, inArray, isNull, lt, or, type SQL, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { Db } from '../db/client';
import { requestEvents, maintenanceRequests as requests, users } from '../db/schema';
import type { AuthUser } from '../types';
import { baseQuery, toSummary, visibleTo } from './requests';

const QUEUE_SIZE = 5;
const STALE_AFTER_DAYS = 2;
const TREND_DAYS = 14;
const ACTIVITY_SIZE = 15;

/**
 * What a staff member should look at first, scoped exactly like the request list:
 * a manager sees their buildings, a technician only the work assigned to them.
 */
export async function getDashboard(db: Db, user: AuthUser, timeZone = 'UTC'): Promise<Dashboard> {
  const scope = visibleTo(user);
  const active = inArray(requests.status, [...ACTIVE_STATUSES]);
  const urgencyRank = sql`case ${requests.urgency} when 'emergency' then 0 else 1 end`;

  const queue = async (where: SQL, order: SQL[]) => {
    const [rows, [total]] = await Promise.all([
      baseQuery(db)
        .where(and(scope, where))
        .orderBy(...order)
        .limit(QUEUE_SIZE),
      db.select({ n: count() }).from(requests).where(and(scope, where)),
    ]);
    return { items: rows.map(toSummary), total: total?.n ?? 0 };
  };

  const isUrgent = and(active, inArray(requests.urgency, ['high', 'emergency'])) as SQL;
  const isUnassigned = and(eq(requests.status, 'open'), isNull(requests.assigneeId)) as SQL;
  const isStale = and(
    inArray(requests.status, ['assigned', 'in_progress', 'on_hold']),
    lt(requests.updatedAt, sql`now() - make_interval(days => ${STALE_AFTER_DAYS})`),
  ) as SQL;

  const [urgent, unassigned, stale, resolved, attention, trend, byCategory, activity] =
    await Promise.all([
      queue(isUrgent, [asc(urgencyRank), asc(requests.createdAt)]),
      queue(isUnassigned, [asc(requests.createdAt)]),
      queue(isStale, [asc(requests.updatedAt)]),
      queue(eq(requests.status, 'resolved'), [asc(requests.resolvedAt)]),
      // The queues overlap (an urgent request can also be unassigned), so count each request once.
      db
        .select({ n: count() })
        .from(requests)
        .where(and(scope, or(isUrgent, isUnassigned, isStale))),
      getTrend(db, scope, timeZone),
      db
        .select({ category: requests.category, n: count() })
        .from(requests)
        .where(and(scope, active))
        .groupBy(requests.category),
      getActivity(db, scope),
    ]);

  return {
    needsAttention: attention[0]?.n ?? 0,
    queues: { urgent, unassigned, stale, resolved },
    trend,
    activeByCategory: {
      ...(Object.fromEntries(CATEGORIES.map((c) => [c, 0])) as Record<
        (typeof CATEGORIES)[number],
        number
      >),
      ...Object.fromEntries(byCategory.map((r) => [r.category, r.n])),
    },
    activity,
  };
}

/** Requests reported and fixed per day in the caller's time zone, with empty days filled in. */
async function getTrend(db: Db, scope: SQL, timeZone: string) {
  // Grouped by position: the zone is a bound parameter, so Postgres would not see the select
  // and group-by expressions as the same.
  const day = (col: typeof requests.createdAt | typeof requests.resolvedAt) =>
    sql<string>`(${col} at time zone ${timeZone})::date`;
  const since = sql`(now() at time zone ${timeZone})::date - ${TREND_DAYS - 1}::int`;
  const [created, fixed] = await Promise.all([
    db
      .select({ date: day(requests.createdAt), n: count() })
      .from(requests)
      .where(and(scope, sql`${day(requests.createdAt)} >= ${since}`))
      .groupBy(sql`1`),
    db
      .select({ date: day(requests.resolvedAt), n: count() })
      .from(requests)
      .where(and(scope, sql`${day(requests.resolvedAt)} >= ${since}`))
      .groupBy(sql`1`),
  ]);
  const toMap = (rows: { date: string; n: number }[]) =>
    new Map(rows.map((r) => [String(r.date).slice(0, 10), r.n]));
  const c = toMap(created);
  const f = toMap(fixed);
  // Today's date where the caller is, e.g. "2026-12-17" in Asia/Kolkata while UTC is still the 16th.
  const [y, m, dd] = new Intl.DateTimeFormat('en-CA', { timeZone })
    .format(new Date())
    .split('-')
    .map(Number) as [number, number, number];
  return Array.from({ length: TREND_DAYS }, (_, i) => {
    const d = new Date(Date.UTC(y, m - 1, dd - (TREND_DAYS - 1 - i)));
    const date = d.toISOString().slice(0, 10);
    return { date, created: c.get(date) ?? 0, resolved: f.get(date) ?? 0 };
  });
}

/** The latest changes on requests the user may see. Staff see staff-only notes too. */
async function getActivity(db: Db, scope: SQL) {
  const actor = alias(users, 'actor');
  const rows = await db
    .select({
      id: requestEvents.id,
      type: requestEvents.type,
      createdAt: requestEvents.createdAt,
      visibility: requestEvents.visibility,
      data: requestEvents.data,
      actorName: actor.name,
      actorRole: actor.role,
      requestId: requests.id,
      number: requests.number,
      title: requests.title,
    })
    .from(requestEvents)
    .innerJoin(requests, eq(requests.id, requestEvents.requestId))
    .leftJoin(actor, eq(actor.id, requestEvents.actorId))
    .where(scope)
    .orderBy(desc(requestEvents.createdAt), desc(requestEvents.id))
    .limit(ACTIVITY_SIZE);

  return rows.map((r) => {
    const data = r.data as Record<string, unknown>;
    const to =
      r.type === 'assigned'
        ? String(data.assigneeName ?? '')
        : r.type === 'status_changed'
          ? String(data.to ?? '')
          : null;
    const body = r.type === 'comment' && typeof data.body === 'string' ? data.body : null;
    return {
      id: r.id,
      type: r.type,
      createdAt: r.createdAt.toISOString(),
      actor: r.actorName && r.actorRole ? { name: r.actorName, role: r.actorRole } : null,
      request: { id: r.requestId, ref: formatRef(r.number), title: r.title },
      internal: r.visibility === 'staff',
      to: to || null,
      excerpt: body ? (body.length > 160 ? `${body.slice(0, 157)}…` : body) : null,
    };
  });
}
