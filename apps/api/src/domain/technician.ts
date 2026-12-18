import { CATEGORIES, type Category, type TechnicianCard } from '@building-desk/shared';
import { and, desc, eq, gte, inArray, isNotNull, sql } from 'drizzle-orm';
import type { Db } from '../db/client';
import { buildings, maintenanceRequests, requestEvents, users } from '../db/schema';
import type { AuthUser } from '../types';
import { loadVisible } from './requests';

/** Fewer finished jobs than this say little about how long a repair usually takes. */
export const MIN_JOBS_FOR_TYPICAL = 3;
/** A kind of repair counts as a strength once it has been done this many times. */
export const MIN_JOBS_FOR_STRENGTH = 3;
const TYPICAL_WINDOW_DAYS = 180;
const FINISHED = ['resolved', 'closed'] as const;

/**
 * The technician on a request the caller may see. A request the caller may not see is a 404,
 * as everywhere else; a request nobody is assigned to yet has no technician.
 */
export async function technicianOnRequest(
  db: Db,
  user: AuthUser,
  id: string,
): Promise<TechnicianCard | null> {
  const request = await loadVisible(db, user, id);
  const techId = request.assigneeId;
  if (!techId) return null;

  const [[person], [building], assigned] = await Promise.all([
    db.select({ name: users.name }).from(users).where(eq(users.id, techId)),
    db.select({ name: buildings.name }).from(buildings).where(eq(buildings.id, request.buildingId)),
    db
      .select({ at: requestEvents.createdAt })
      .from(requestEvents)
      .where(
        and(
          eq(requestEvents.requestId, id),
          eq(requestEvents.type, 'assigned'),
          sql`${requestEvents.data}->>'assigneeId' = ${techId}`,
        ),
      )
      .orderBy(desc(requestEvents.createdAt))
      .limit(1),
  ]);
  if (!person || !building) return null;
  const assignedAt = assigned[0]?.at ?? null;

  const [startEvent] = assignedAt
    ? await db
        .select({ at: requestEvents.createdAt })
        .from(requestEvents)
        .where(
          and(
            eq(requestEvents.requestId, id),
            eq(requestEvents.type, 'status_changed'),
            sql`${requestEvents.data}->>'to' = 'in_progress'`,
            gte(requestEvents.createdAt, assignedAt),
          ),
        )
        .orderBy(requestEvents.createdAt)
        .limit(1)
    : [];
  // Handed over while already under way: the new technician starts when they take it on.
  const underWay = ['in_progress', 'on_hold', 'resolved', 'closed'].includes(request.status);
  const startedAt = startEvent?.at ?? (underWay ? assignedAt : null);

  // All their finished work, not just this building's, so the figures say nothing about what
  // particular neighbours reported.
  const finished = and(
    eq(maintenanceRequests.assigneeId, techId),
    inArray(maintenanceRequests.status, [...FINISHED]),
    isNotNull(maintenanceRequests.resolvedAt),
  );
  const [byCategory, [typical]] = await Promise.all([
    db
      .select({ category: maintenanceRequests.category, jobs: sql<number>`count(*)::int` })
      .from(maintenanceRequests)
      .where(finished)
      .groupBy(maintenanceRequests.category),
    db
      .select({
        jobs: sql<number>`count(*)::int`,
        hours: sql<number | null>`percentile_cont(0.5) within group (order by
          extract(epoch from ${maintenanceRequests.resolvedAt} - assigned.at) / 3600)`,
      })
      .from(maintenanceRequests)
      .innerJoin(
        sql`lateral (
          select max(${requestEvents.createdAt}) as at from ${requestEvents}
          where ${requestEvents.requestId} = ${maintenanceRequests.id}
            and ${requestEvents.type} = 'assigned'
            and ${requestEvents.createdAt} <= ${maintenanceRequests.resolvedAt}
        ) assigned`,
        sql`assigned.at is not null`,
      )
      .where(
        and(
          finished,
          sql`${maintenanceRequests.resolvedAt} > now() - make_interval(days => ${TYPICAL_WINDOW_DAYS})`,
        ),
      ),
  ]);

  return {
    id: techId,
    name: person.name,
    buildingName: building.name,
    assignedAt: assignedAt?.toISOString() ?? null,
    startedAt: startedAt?.toISOString() ?? null,
    jobsFinished: byCategory.reduce((sum, c) => sum + c.jobs, 0),
    typicalFixHours:
      typical && typical.jobs >= MIN_JOBS_FOR_TYPICAL && typical.hours !== null
        ? Math.round(Number(typical.hours) * 10) / 10
        : null,
    strengths: topCategories(byCategory),
  };
}

/**
 * Kinds done at least MIN_JOBS_FOR_STRENGTH times, most first; ties keep the usual category
 * order so the answer is stable.
 */
export function topCategories(rows: { category: Category; jobs: number }[]): Category[] {
  return rows
    .filter((r) => r.jobs >= MIN_JOBS_FOR_STRENGTH)
    .sort(
      (a, b) => b.jobs - a.jobs || CATEGORIES.indexOf(a.category) - CATEGORIES.indexOf(b.category),
    )
    .slice(0, 3)
    .map((r) => r.category);
}
