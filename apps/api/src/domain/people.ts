import type {
  AdminInvite,
  AdminInviteBody,
  AdminPreferences,
  CreatedAdminInvite,
  Role,
  Unit,
} from '@building-desk/shared';
import { and, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import type { Db } from '../db/client';
import {
  buildings,
  invites,
  staffBuildings,
  tenancies,
  units,
  userPreferences,
  users,
} from '../db/schema';
import { inviteCode, sha256 } from '../lib/crypto';
import { badRequest, conflict, notFound } from '../lib/problem';
import type { AuthUser } from '../types';
import { audit } from './audit';
import { getPerson } from './console';
import { unitsIn } from './invites';

const INVITE_TTL_DAYS = 7;
const WHOLE_ORGANISATION = 'Whole organisation';

const inviteStatus = (r: { usedAt: Date | null; revokedAt: Date | null; expiresAt: Date }) =>
  r.usedAt
    ? ('used' as const)
    : r.revokedAt
      ? ('revoked' as const)
      : r.expiresAt.getTime() <= Date.now()
        ? ('expired' as const)
        : ('pending' as const);

/** Every unit in every building, for inviting a tenant to an empty one. */
export async function allUnits(db: Db): Promise<Unit[]> {
  const ids = await db.select({ id: buildings.id }).from(buildings);
  return unitsIn(
    db,
    ids.map((b) => b.id),
  );
}

/** Names of these buildings in alphabetical order; throws when any is unknown. */
async function buildingNames(db: Pick<Db, 'select'>, ids: string[]) {
  const unique = [...new Set(ids)];
  const rows = await db
    .select({ id: buildings.id, name: buildings.name })
    .from(buildings)
    .where(inArray(buildings.id, unique))
    .orderBy(buildings.name);
  if (rows.length !== unique.length)
    throw badRequest('unknown_building', 'Choose buildings from the list');
  return rows;
}

/** Invites of every kind, newest first, for the People page. */
export async function listAdminInvites(db: Db): Promise<AdminInvite[]> {
  const rows = await db.execute<{
    id: string;
    name: string;
    email: string;
    role: Role;
    place: string | null;
    expires_at: Date;
    used_at: Date | null;
    revoked_at: Date | null;
    created_at: Date;
    invited_by: string | null;
  }>(sql`
    select i.id, i.name, i.email::text as email, i.role, i.expires_at, i.used_at, i.revoked_at,
      i.created_at, creator.name as invited_by,
      case
        when i.role = 'tenant' then b.name || ', unit ' || un.label
        when i.role = 'admin' then null
        else (select string_agg(sb.name, ', ' order by sb.name) from buildings sb
              where sb.id = any(i.building_ids))
      end as place
    from invites i
      left join units un on un.id = i.unit_id
      left join buildings b on b.id = un.building_id
      left join users creator on creator.id = i.created_by_id
    order by i.created_at desc
    limit 200`);
  return rows.rows.map((r) => ({
    id: r.id,
    name: r.name,
    email: r.email,
    role: r.role,
    place: r.place ?? (r.role === 'admin' ? WHOLE_ORGANISATION : 'No buildings (removed)'),
    status: inviteStatus({
      usedAt: r.used_at && new Date(r.used_at),
      revokedAt: r.revoked_at && new Date(r.revoked_at),
      expiresAt: new Date(r.expires_at),
    }),
    expiresAt: new Date(r.expires_at).toISOString(),
    createdAt: new Date(r.created_at).toISOString(),
    invitedBy: r.invited_by,
  }));
}

/**
 * Invites anyone: a tenant to an empty unit in any building, a technician or manager to the
 * buildings they will work in, or another admin. The code is shown once; the person sets their
 * own password with it (tenants in the app, everyone else in the portal).
 */
export async function createAdminInvite(
  db: Db,
  admin: AuthUser,
  body: AdminInviteBody,
): Promise<CreatedAdminInvite> {
  return db.transaction(async (tx) => {
    const existing = await tx.query.users.findFirst({
      columns: { id: true },
      where: eq(users.email, body.email),
    });
    if (existing) throw conflict('account_exists', 'An account with this email already exists');

    let unitId: string | null = null;
    let buildingIds: string[] = [];
    let place = WHOLE_ORGANISATION;
    if (body.role === 'tenant') {
      const [unit] = await tx
        .select({ id: units.id, label: units.label, buildingName: buildings.name })
        .from(units)
        .innerJoin(buildings, eq(buildings.id, units.buildingId))
        .where(eq(units.id, body.unitId));
      if (!unit) throw notFound('Unit');
      const occupied = await tx.query.tenancies.findFirst({
        columns: { id: true },
        where: and(eq(tenancies.unitId, unit.id), eq(tenancies.active, true)),
      });
      if (occupied) throw conflict('unit_occupied', 'This unit already has a tenant');
      unitId = unit.id;
      place = `${unit.buildingName}, unit ${unit.label}`;
    } else if (body.role !== 'admin') {
      const named = await buildingNames(tx, body.buildingIds);
      buildingIds = named.map((b) => b.id);
      place = named.map((b) => b.name).join(', ');
    }

    // One live invite per email, and per unit for tenants: a new invite replaces the old one.
    await tx
      .update(invites)
      .set({ revokedAt: new Date() })
      .where(
        and(
          unitId
            ? or(eq(invites.unitId, unitId), eq(invites.email, body.email))
            : eq(invites.email, body.email),
          isNull(invites.usedAt),
          isNull(invites.revokedAt),
        ),
      );

    const code = inviteCode();
    const expiresAt = new Date(Date.now() + INVITE_TTL_DAYS * 86_400_000);
    const [row] = await tx
      .insert(invites)
      .values({
        role: body.role,
        unitId,
        buildingIds,
        email: body.email,
        name: body.name,
        phone: body.phone ?? null,
        codeHash: sha256(code),
        expiresAt,
        createdById: admin.id,
      })
      .returning();
    if (!row) throw new Error('Failed to create invite');
    await audit(tx, admin.id, body.role === 'tenant' ? 'tenant_invited' : 'staff_invited', {
      data:
        body.role === 'tenant'
          ? { name: row.name, unit: place }
          : { name: row.name, role: body.role, place },
    });
    return {
      id: row.id,
      name: row.name,
      email: row.email,
      role: row.role,
      place,
      status: 'pending',
      expiresAt: expiresAt.toISOString(),
      createdAt: row.createdAt.toISOString(),
      invitedBy: admin.name,
      code,
    };
  });
}

export async function revokeAdminInvite(db: Db, admin: AuthUser, id: string) {
  const row = await db.query.invites.findFirst({
    columns: { id: true, usedAt: true, name: true },
    where: eq(invites.id, id),
  });
  if (!row) throw notFound('Invite');
  if (row.usedAt) throw conflict('invite_used', 'This invite was already used');
  await db.transaction(async (tx) => {
    await tx.update(invites).set({ revokedAt: new Date() }).where(eq(invites.id, id));
    await audit(tx, admin.id, 'invite_revoked', { data: { name: row.name } });
  });
}

/** Where a technician or manager works. Their open jobs stay theirs wherever they are. */
export async function setStaffBuildings(db: Db, admin: AuthUser, id: string, ids: string[]) {
  const person = await getPerson(db, admin, id);
  if (person.role !== 'technician' && person.role !== 'manager') {
    throw conflict('not_staff', 'Only technicians and managers work in particular buildings');
  }
  await db.transaction(async (tx) => {
    const named = await buildingNames(tx, ids);
    await tx.delete(staffBuildings).where(eq(staffBuildings.userId, id));
    await tx.insert(staffBuildings).values(named.map((b) => ({ userId: id, buildingId: b.id })));
    await audit(tx, admin.id, 'staff_buildings_changed', {
      subjectId: id,
      data: { place: named.map((b) => b.name).join(', ') },
    });
  });
  return getPerson(db, admin, id);
}

export async function getPreferences(db: Db, user: AuthUser): Promise<AdminPreferences> {
  const row = await db.query.userPreferences.findFirst({
    columns: { defaultBuildingId: true },
    where: eq(userPreferences.userId, user.id),
  });
  return { defaultBuildingId: row?.defaultBuildingId ?? null };
}

export async function savePreferences(
  db: Db,
  user: AuthUser,
  prefs: AdminPreferences,
): Promise<AdminPreferences> {
  if (prefs.defaultBuildingId) await buildingNames(db, [prefs.defaultBuildingId]);
  await db
    .insert(userPreferences)
    .values({ userId: user.id, defaultBuildingId: prefs.defaultBuildingId })
    .onConflictDoUpdate({
      target: userPreferences.userId,
      set: { defaultBuildingId: prefs.defaultBuildingId, updatedAt: new Date() },
    });
  return prefs;
}
