import {
  ACTIVE_STATUSES,
  ASSIGNABLE_STATUSES,
  allowedTransitions,
  type CreateRequestBody,
  canTransition,
  formatRef,
  type ListRequestsQuery,
  PHOTO_LIMITS,
  REOPEN_WINDOW_DAYS,
  type RequestDetail,
  type RequestEvent,
  type RequestStatus,
  type RequestSummary,
  type UpdateRequestBody,
} from '@building-desk/shared';
import { and, asc, count, desc, eq, inArray, isNull, or, type SQL, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import type { Db, DbOrTx } from '../db/client';
import {
  attachments,
  buildings,
  duplicateHints,
  requestEvents,
  maintenanceRequests as requests,
  staffBuildings,
  units,
  users,
} from '../db/schema';
import { sha256 } from '../lib/crypto';
import { conflict, forbidden, HttpError, notFound } from '../lib/problem';
import type { AuthUser } from '../types';

const tenantUser = alias(users, 'tenant');
const assigneeUser = alias(users, 'assignee');
const duplicateOf = alias(requests, 'duplicate_of');

/**
 * The rows a user may see. Every query that touches requests starts from this condition,
 * so access control cannot be forgotten in one place and remembered in another.
 */
export function visibleTo(user: AuthUser): SQL {
  switch (user.role) {
    case 'tenant':
      return eq(requests.tenantId, user.id);
    case 'technician':
      // Assigned to them, and only while they still work in that building.
      return and(eq(requests.assigneeId, user.id), inBuildings(user)) as SQL;
    case 'manager':
      return inBuildings(user);
    case 'admin':
      // Admins oversee every building. They read requests but never change them.
      return sql`true`;
  }
}

const inBuildings = (user: AuthUser): SQL =>
  user.buildingIds.length > 0 ? inArray(requests.buildingId, user.buildingIds) : sql`false`;

// Reading --------------------------------------------------------------------

const summaryColumns = {
  id: requests.id,
  number: requests.number,
  title: requests.title,
  category: requests.category,
  urgency: requests.urgency,
  status: requests.status,
  location: requests.location,
  createdAt: requests.createdAt,
  updatedAt: requests.updatedAt,
  resolvedAt: requests.resolvedAt,
  buildingId: buildings.id,
  buildingName: buildings.name,
  unitId: units.id,
  unitLabel: units.label,
  tenantId: tenantUser.id,
  tenantName: tenantUser.name,
  assigneeId: assigneeUser.id,
  assigneeName: assigneeUser.name,
  duplicateOfId: duplicateOf.id,
  duplicateOfNumber: duplicateOf.number,
  cursorTs: sql<string>`${requests.createdAt}::text`,
  attachmentCount: sql<number>`(select count(*)::int from ${attachments} where ${attachments.requestId} = ${requests.id})`,
};

export function baseQuery(db: DbOrTx) {
  return db
    .select(summaryColumns)
    .from(requests)
    .innerJoin(buildings, eq(buildings.id, requests.buildingId))
    .innerJoin(units, eq(units.id, requests.unitId))
    .innerJoin(tenantUser, eq(tenantUser.id, requests.tenantId))
    .leftJoin(assigneeUser, eq(assigneeUser.id, requests.assigneeId))
    .leftJoin(duplicateOf, eq(duplicateOf.id, requests.duplicateOfId));
}

type SummaryRow = Awaited<ReturnType<ReturnType<typeof baseQuery>['execute']>>[number];

export function toSummary(r: SummaryRow): RequestSummary {
  return {
    id: r.id,
    ref: formatRef(r.number),
    title: r.title,
    category: r.category,
    urgency: r.urgency,
    status: r.status,
    location: r.location,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
    resolvedAt: r.resolvedAt?.toISOString() ?? null,
    building: { id: r.buildingId, name: r.buildingName },
    unit: { id: r.unitId, label: r.unitLabel },
    tenant: { id: r.tenantId, name: r.tenantName },
    assignee: r.assigneeId && r.assigneeName ? { id: r.assigneeId, name: r.assigneeName } : null,
    duplicateOf:
      r.duplicateOfId && r.duplicateOfNumber
        ? { id: r.duplicateOfId, ref: formatRef(r.duplicateOfNumber) }
        : null,
    attachmentCount: r.attachmentCount,
  };
}

/** The cursor keeps the database's own timestamp text, so microsecond precision is not lost. */
const cursorSchema = z.object({ createdAt: z.string().max(40), id: z.uuid() });
type Cursor = z.infer<typeof cursorSchema>;
const encodeCursor = (c: Cursor) => Buffer.from(JSON.stringify(c)).toString('base64url');
function decodeCursor(raw: string): Cursor {
  try {
    const parsed = cursorSchema.safeParse(JSON.parse(Buffer.from(raw, 'base64url').toString()));
    if (parsed.success && !Number.isNaN(Date.parse(parsed.data.createdAt))) return parsed.data;
  } catch {
    // fall through
  }
  throw new HttpError(400, 'invalid_cursor', 'Invalid pagination cursor');
}

/** Newest first, keyset-paginated so pages stay stable while new requests arrive. */
export async function listRequests(db: Db, user: AuthUser, query: ListRequestsQuery) {
  const conditions: SQL[] = [visibleTo(user)];

  if (query.status === 'active') conditions.push(inArray(requests.status, [...ACTIVE_STATUSES]));
  else if (query.status) conditions.push(eq(requests.status, query.status));
  if (query.urgency === 'urgent') {
    conditions.push(inArray(requests.urgency, ['high', 'emergency']));
  } else if (query.urgency) {
    conditions.push(eq(requests.urgency, query.urgency));
  }
  if (query.category) conditions.push(eq(requests.category, query.category));
  if (query.buildingId) conditions.push(eq(requests.buildingId, query.buildingId));
  if (query.assigneeId === 'unassigned') conditions.push(isNull(requests.assigneeId));
  else if (query.assigneeId) conditions.push(eq(requests.assigneeId, query.assigneeId));

  if (query.q) {
    const refMatch = /^(?:bd-?)?(\d{1,9})$/i.exec(query.q);
    const pattern = `%${query.q.replace(/[\\%_]/g, '\\$&')}%`;
    const text = sql`(${requests.title} || ' ' || ${requests.description}) ilike ${pattern}`;
    conditions.push(
      refMatch?.[1] ? (or(text, eq(requests.number, Number(refMatch[1]))) as SQL) : text,
    );
  }

  if (query.cursor) {
    const c = decodeCursor(query.cursor);
    conditions.push(
      sql`(${requests.createdAt}, ${requests.id}) < (${c.createdAt}::timestamptz, ${c.id}::uuid)`,
    );
  }

  const rows = await baseQuery(db)
    .where(and(...conditions))
    .orderBy(desc(requests.createdAt), desc(requests.id))
    .limit(query.limit + 1);

  const page = rows.slice(0, query.limit);
  const last = page.at(-1);
  return {
    items: page.map(toSummary),
    nextCursor:
      rows.length > query.limit && last
        ? encodeCursor({ createdAt: last.cursorTs, id: last.id })
        : null,
  };
}

/** Loads a request the user may see, or throws 404 (also when it exists but is not theirs). */
export async function loadVisible(db: DbOrTx, user: AuthUser, id: string) {
  const [row] = await db
    .select()
    .from(requests)
    .where(and(eq(requests.id, id), visibleTo(user)));
  if (!row) throw notFound('Request');
  return row;
}

export async function getRequestDetail(db: Db, user: AuthUser, id: string): Promise<RequestDetail> {
  const [row] = await baseQuery(db)
    .where(and(eq(requests.id, id), visibleTo(user)))
    .limit(1);
  if (!row) throw notFound('Request');

  const [extra] = await db
    .select({
      description: requests.description,
      resolvedAt: requests.resolvedAt,
      entryAllowed: requests.entryAllowed,
      bestTime: requests.bestTime,
      tenantEmail: users.email,
      tenantPhone: users.phone,
    })
    .from(requests)
    .innerJoin(users, eq(users.id, requests.tenantId))
    .where(eq(requests.id, id));
  if (!extra) throw notFound('Request');

  const actor = alias(users, 'actor');
  const eventRows = await db
    .select({
      id: requestEvents.id,
      type: requestEvents.type,
      createdAt: requestEvents.createdAt,
      visibility: requestEvents.visibility,
      data: requestEvents.data,
      actorId: actor.id,
      actorName: actor.name,
      actorRole: actor.role,
    })
    .from(requestEvents)
    .leftJoin(actor, eq(actor.id, requestEvents.actorId))
    .where(
      and(
        eq(requestEvents.requestId, id),
        user.role === 'tenant' ? eq(requestEvents.visibility, 'all') : undefined,
      ),
    )
    .orderBy(asc(requestEvents.createdAt), asc(requestEvents.id));

  const uploader = alias(users, 'uploader');
  const photoRows = await db
    .select({
      id: attachments.id,
      status: attachments.status,
      width: attachments.width,
      height: attachments.height,
      createdAt: attachments.createdAt,
      uploaderId: uploader.id,
      uploaderName: uploader.name,
    })
    .from(attachments)
    .innerJoin(uploader, eq(uploader.id, attachments.uploaderId))
    .where(eq(attachments.requestId, id))
    .orderBy(asc(attachments.createdAt), asc(attachments.id));

  const summary = toSummary(row);
  const isManager = user.role === 'manager';
  return {
    ...summary,
    description: extra.description,
    tenant: {
      ...summary.tenant,
      ...(isManager ? { email: extra.tenantEmail, phone: extra.tenantPhone } : {}),
    },
    allowedTransitions: transitionsFor(user, summary.status, extra.resolvedAt),
    canAssign: isManager && ASSIGNABLE_STATUSES.includes(summary.status),
    canEdit:
      (user.role === 'tenant' && summary.status === 'open') ||
      (isManager && (ACTIVE_STATUSES as readonly string[]).includes(summary.status)),
    events: eventRows.map(
      (e): RequestEvent => ({
        id: e.id,
        type: e.type,
        createdAt: e.createdAt.toISOString(),
        actor:
          e.actorId && e.actorName && e.actorRole
            ? { id: e.actorId, name: e.actorName, role: e.actorRole }
            : null,
        internal: e.visibility === 'staff',
        data: e.data,
      }),
    ),
    attachments: photoRows.map((p) => ({
      id: p.id,
      status: p.status,
      width: p.width,
      height: p.height,
      createdAt: p.createdAt.toISOString(),
      uploadedBy: { id: p.uploaderId, name: p.uploaderName },
    })),
    canAddPhotos: user.role !== 'admin' && canAddPhotos(summary.status, photoRows.length),
    access: { entryAllowed: extra.entryAllowed, bestTime: extra.bestTime },
  };
}

/** Anyone who can see a request may add photos while it is still being worked on. */
export const canAddPhotos = (status: RequestStatus, photoCount: number) =>
  status !== 'closed' && status !== 'cancelled' && photoCount < PHOTO_LIMITS.maxPerRequest;

function transitionsFor(user: AuthUser, status: RequestStatus, resolvedAt: Date | null) {
  return allowedTransitions(status, user.role).filter(
    (to) =>
      !(
        user.role === 'tenant' &&
        status === 'resolved' &&
        to === 'in_progress' &&
        !withinReopenWindow(resolvedAt)
      ),
  );
}

const withinReopenWindow = (resolvedAt: Date | null) =>
  resolvedAt !== null && Date.now() - resolvedAt.getTime() <= REOPEN_WINDOW_DAYS * 86_400_000;

// Writing --------------------------------------------------------------------

export type CreateResult = { id: string; replayed: boolean };

/**
 * Idempotent create. The (tenant, key) pair is unique in the database, so a retried request
 * cannot insert a second row even when two retries arrive at the same moment.
 */
export async function createRequest(
  db: Db,
  user: AuthUser,
  body: CreateRequestBody,
  idempotencyKey: string,
): Promise<CreateResult> {
  if (user.role !== 'tenant') throw forbidden('Only tenants can raise requests');
  if (!user.unit)
    throw new HttpError(403, 'no_active_tenancy', 'Your account is not linked to a unit');
  const unit = user.unit;

  // Access details join the hash only when given, so a body without them hashes as before.
  const access =
    body.entryAllowed || body.bestTime ? [body.entryAllowed ?? false, body.bestTime ?? null] : [];
  const requestHash = sha256(
    JSON.stringify([
      body.title,
      body.description,
      body.category,
      body.urgency,
      body.location ?? null,
      ...access,
    ]),
  );

  return db.transaction(async (tx) => {
    const [inserted] = await tx
      .insert(requests)
      .values({
        buildingId: unit.buildingId,
        unitId: unit.id,
        tenantId: user.id,
        title: body.title,
        description: body.description,
        location: body.location ?? null,
        entryAllowed: body.entryAllowed ?? null,
        bestTime: body.bestTime ?? null,
        category: body.category,
        urgency: body.urgency,
        idempotencyKey,
        requestHash,
      })
      .onConflictDoNothing({ target: [requests.tenantId, requests.idempotencyKey] })
      .returning({ id: requests.id });

    if (inserted) {
      await tx
        .insert(requestEvents)
        .values({ requestId: inserted.id, actorId: user.id, type: 'created' });
      return { id: inserted.id, replayed: false };
    }

    const [existing] = await tx
      .select({ id: requests.id, requestHash: requests.requestHash })
      .from(requests)
      .where(and(eq(requests.tenantId, user.id), eq(requests.idempotencyKey, idempotencyKey)));
    if (!existing) throw new Error('Idempotency conflict without an existing row');
    if (existing.requestHash !== requestHash) {
      throw new HttpError(
        422,
        'idempotency_key_reused',
        'This Idempotency-Key was already used for a different request',
      );
    }
    return { id: existing.id, replayed: true };
  });
}

export async function updateRequest(
  db: Db,
  user: AuthUser,
  id: string,
  changes: UpdateRequestBody,
) {
  await db.transaction(async (tx) => {
    const current = await loadVisible(tx, user, id);
    if (user.role === 'technician') throw forbidden('Technicians cannot edit request details');
    if (user.role === 'tenant') {
      if (current.status !== 'open') {
        throw conflict('not_editable', 'Requests can only be edited while they are open');
      }
    } else if (!(ACTIVE_STATUSES as readonly string[]).includes(current.status)) {
      throw conflict('not_editable', 'Closed requests cannot be edited');
    }

    // Managers triage (category, urgency); the description stays the tenant's own words.
    const allowed =
      user.role === 'tenant' ? changes : { category: changes.category, urgency: changes.urgency };
    const diff = Object.fromEntries(
      Object.entries(allowed).filter(
        ([k, v]) => v !== undefined && v !== current[k as keyof typeof current],
      ),
    );
    if (Object.keys(diff).length === 0) return;

    await tx.update(requests).set(diff).where(eq(requests.id, id));
    // New wording may match a different earlier report, or none: check again next time.
    if ('title' in diff || 'description' in diff) {
      await tx.delete(duplicateHints).where(eq(duplicateHints.requestId, id));
    }
    await tx.insert(requestEvents).values({
      requestId: id,
      actorId: user.id,
      type: 'updated',
      data: {
        fields: Object.keys(diff),
        ...('urgency' in diff ? { urgency: diff.urgency } : {}),
        ...('category' in diff ? { category: diff.category } : {}),
      },
    });
  });
}

export async function transitionRequest(
  db: Db,
  user: AuthUser,
  id: string,
  to: RequestStatus,
  note?: string,
) {
  if (user.role === 'admin') throw forbidden('Admins can read requests but not change them');
  await db.transaction(async (tx) => {
    const current = await loadVisible(tx, user, id);
    if (!canTransition(current.status, to, user.role)) {
      throw conflict('invalid_transition', `Cannot move a request from ${current.status} to ${to}`);
    }
    if (
      user.role === 'tenant' &&
      current.status === 'resolved' &&
      to === 'in_progress' &&
      !withinReopenWindow(current.resolvedAt)
    ) {
      throw conflict(
        'reopen_window_passed',
        `Requests can be reopened within ${REOPEN_WINDOW_DAYS} days`,
      );
    }

    // Guarded on the status we read, so a concurrent change makes this fail instead of being overwritten.
    const updated = await tx
      .update(requests)
      .set({
        status: to,
        resolvedAt:
          to === 'resolved' ? new Date() : to === 'in_progress' ? null : current.resolvedAt,
      })
      .where(and(eq(requests.id, id), eq(requests.status, current.status)))
      .returning({ id: requests.id });
    if (updated.length === 0)
      throw conflict('stale_status', 'The request changed. Reload and try again.');

    await tx.insert(requestEvents).values({
      requestId: id,
      actorId: user.id,
      type: 'status_changed',
      data: { from: current.status, to, ...(note ? { note } : {}) },
    });
  });
}

export async function assignRequest(
  db: Db,
  user: AuthUser,
  id: string,
  assigneeId: string,
  note?: string,
) {
  if (user.role !== 'manager') throw forbidden('Only managers can assign requests');

  await db.transaction(async (tx) => {
    const current = await loadVisible(tx, user, id);
    if (!ASSIGNABLE_STATUSES.includes(current.status)) {
      throw conflict('not_assignable', `A ${current.status} request cannot be assigned`);
    }

    // The assignee must be a technician who works in this building.
    const [assignee] = await tx
      .select({ id: users.id, name: users.name })
      .from(users)
      .innerJoin(staffBuildings, eq(staffBuildings.userId, users.id))
      .where(
        and(
          eq(users.id, assigneeId),
          eq(users.role, 'technician'),
          eq(users.status, 'active'),
          eq(staffBuildings.buildingId, current.buildingId),
        ),
      );
    if (!assignee) {
      throw new HttpError(400, 'invalid_assignee', 'Choose an active technician for this building');
    }
    if (current.assigneeId === assignee.id) return;

    const nextStatus = current.status === 'open' ? 'assigned' : current.status;
    // Guarded on the status we read, so a concurrent transition is not silently undone.
    const updated = await tx
      .update(requests)
      .set({ assigneeId: assignee.id, status: nextStatus })
      .where(and(eq(requests.id, id), eq(requests.status, current.status)))
      .returning({ id: requests.id });
    if (updated.length === 0) {
      throw conflict('stale_status', 'The request changed. Reload and try again.');
    }
    await tx.insert(requestEvents).values({
      requestId: id,
      actorId: user.id,
      type: 'assigned',
      data: { assigneeId: assignee.id, assigneeName: assignee.name, ...(note ? { note } : {}) },
    });
    if (nextStatus !== current.status) {
      await tx.insert(requestEvents).values({
        requestId: id,
        actorId: user.id,
        type: 'status_changed',
        data: { from: current.status, to: nextStatus },
      });
    }
  });
}

export async function addComment(
  db: Db,
  user: AuthUser,
  id: string,
  body: string,
  internal: boolean,
) {
  if (user.role === 'admin') throw forbidden('Admins can read requests but not change them');
  const current = await loadVisible(db, user, id);
  if (current.status === 'cancelled' || current.status === 'closed') {
    throw conflict('request_closed', 'This request is closed');
  }
  const staffOnly = internal && user.role !== 'tenant';
  const [event] = await db
    .insert(requestEvents)
    .values({
      requestId: id,
      actorId: user.id,
      type: 'comment',
      visibility: staffOnly ? 'staff' : 'all',
      data: { body },
    })
    .returning({ id: requestEvents.id });
  await db.update(requests).set({ updatedAt: new Date() }).where(eq(requests.id, id));
  return event?.id;
}

// Staff and stats ------------------------------------------------------------

export async function listTechnicians(db: Db, user: AuthUser) {
  const active = sql<number>`count(${requests.id}) filter (where ${inArray(requests.status, [...ACTIVE_STATUSES])})::int`;
  const rows = await db
    .selectDistinctOn([users.id], { id: users.id, name: users.name, role: users.role })
    .from(users)
    .innerJoin(staffBuildings, eq(staffBuildings.userId, users.id))
    .where(
      and(
        eq(users.role, 'technician'),
        eq(users.status, 'active'),
        inArray(
          staffBuildings.buildingId,
          user.buildingIds.length ? user.buildingIds : ['00000000-0000-0000-0000-000000000000'],
        ),
      ),
    )
    .orderBy(users.id);

  if (rows.length === 0) return [];
  const loads = await db
    .select({ assigneeId: requests.assigneeId, active })
    .from(requests)
    .where(
      inArray(
        requests.assigneeId,
        rows.map((r) => r.id),
      ),
    )
    .groupBy(requests.assigneeId);

  return rows
    .map((r) => ({
      ...r,
      activeAssignments: loads.find((l) => l.assigneeId === r.id)?.active ?? 0,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function getStats(db: Db, user: AuthUser) {
  const scope = visibleTo(user);
  const byStatusRows = await db
    .select({ status: requests.status, n: count() })
    .from(requests)
    .where(scope)
    .groupBy(requests.status);
  const urgencyRows = await db
    .select({ urgency: requests.urgency, n: count() })
    .from(requests)
    .where(and(scope, inArray(requests.status, [...ACTIVE_STATUSES])))
    .groupBy(requests.urgency);
  const [unassigned] = await db
    .select({ n: count() })
    .from(requests)
    .where(and(scope, eq(requests.status, 'open'), isNull(requests.assigneeId)));
  const [median] = await db
    .select({
      hours: sql<
        number | null
      >`percentile_cont(0.5) within group (order by extract(epoch from (${requests.resolvedAt} - ${requests.createdAt})) / 3600)`,
    })
    .from(requests)
    .where(and(scope, sql`${requests.resolvedAt} is not null`));

  const zeroStatus = {
    open: 0,
    assigned: 0,
    in_progress: 0,
    on_hold: 0,
    resolved: 0,
    closed: 0,
    cancelled: 0,
  };
  const zeroUrgency = { low: 0, medium: 0, high: 0, emergency: 0 };
  return {
    byStatus: { ...zeroStatus, ...Object.fromEntries(byStatusRows.map((r) => [r.status, r.n])) },
    activeByUrgency: {
      ...zeroUrgency,
      ...Object.fromEntries(urgencyRows.map((r) => [r.urgency, r.n])),
    },
    unassigned: unassigned?.n ?? 0,
    medianResolutionHours:
      median?.hours == null ? null : Math.round(Number(median.hours) * 10) / 10,
  };
}
