import type { Invite, Unit } from '@building-desk/shared';
import { and, desc, eq, gt, inArray, isNull, ne, not, or } from 'drizzle-orm';
import type { Db } from '../db/client';
import { buildings, invites, tenancies, units, users } from '../db/schema';
import { inviteCode, sha256 } from '../lib/crypto';
import { conflict, notFound } from '../lib/problem';
import type { AuthUser } from '../types';
import { audit } from './audit';

const INVITE_TTL_DAYS = 7;
const NONE = ['00000000-0000-0000-0000-000000000000'];
const scopeIds = (user: AuthUser) => (user.buildingIds.length ? user.buildingIds : NONE);

/** Units in the manager's buildings, with who lives there and any pending invite. */
export const listUnits = (db: Db, user: AuthUser) => unitsIn(db, scopeIds(user));

/** Units in these buildings, with who lives there and any pending invite. */
export async function unitsIn(db: Db, buildingIds: string[]): Promise<Unit[]> {
  if (buildingIds.length === 0) return [];
  const rows = await db
    .select({
      id: units.id,
      label: units.label,
      buildingId: buildings.id,
      buildingName: buildings.name,
    })
    .from(units)
    .innerJoin(buildings, eq(buildings.id, units.buildingId))
    .where(inArray(units.buildingId, buildingIds))
    .orderBy(buildings.name, units.label);
  if (rows.length === 0) return [];

  const unitIds = rows.map((r) => r.id);
  const occupants = await db
    .select({
      unitId: tenancies.unitId,
      id: users.id,
      name: users.name,
      email: users.email,
      phone: users.phone,
    })
    .from(tenancies)
    .innerJoin(users, eq(users.id, tenancies.userId))
    .where(
      and(
        inArray(tenancies.unitId, unitIds),
        eq(tenancies.active, true),
        eq(users.status, 'active'),
      ),
    );
  const pending = await db
    .select({
      unitId: invites.unitId,
      id: invites.id,
      name: invites.name,
      email: invites.email,
      expiresAt: invites.expiresAt,
    })
    .from(invites)
    .where(
      and(
        inArray(invites.unitId, unitIds),
        isNull(invites.usedAt),
        isNull(invites.revokedAt),
        gt(invites.expiresAt, new Date()),
      ),
    )
    .orderBy(desc(invites.createdAt));

  return rows.map((r) => {
    const o = occupants.find((x) => x.unitId === r.id);
    const p = pending.find((x) => x.unitId === r.id);
    return {
      id: r.id,
      label: r.label,
      building: { id: r.buildingId, name: r.buildingName },
      tenant: o ? { id: o.id, name: o.name, email: o.email, phone: o.phone } : null,
      pendingInvite: p
        ? { id: p.id, name: p.name, email: p.email, expiresAt: p.expiresAt.toISOString() }
        : null,
    };
  });
}

export async function listInvites(db: Db, user: AuthUser): Promise<Invite[]> {
  const rows = await db
    .select({
      id: invites.id,
      name: invites.name,
      email: invites.email,
      expiresAt: invites.expiresAt,
      usedAt: invites.usedAt,
      revokedAt: invites.revokedAt,
      createdAt: invites.createdAt,
      unitId: units.id,
      unitLabel: units.label,
      buildingName: buildings.name,
    })
    .from(invites)
    .innerJoin(units, eq(units.id, invites.unitId))
    .innerJoin(buildings, eq(buildings.id, units.buildingId))
    .where(inArray(units.buildingId, scopeIds(user)))
    .orderBy(desc(invites.createdAt))
    .limit(200);
  const now = Date.now();
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    email: r.email,
    unit: { id: r.unitId, label: r.unitLabel, buildingName: r.buildingName },
    expiresAt: r.expiresAt.toISOString(),
    createdAt: r.createdAt.toISOString(),
    status: r.usedAt
      ? 'used'
      : r.revokedAt
        ? 'revoked'
        : r.expiresAt.getTime() <= now
          ? 'expired'
          : 'pending',
  }));
}

export async function createInvite(
  db: Db,
  user: AuthUser,
  input: { unitId: string; name: string; email: string; phone?: string | undefined },
) {
  const [unit] = await db
    .select({ id: units.id, label: units.label, buildingName: buildings.name })
    .from(units)
    .innerJoin(buildings, eq(buildings.id, units.buildingId))
    .where(and(eq(units.id, input.unitId), inArray(units.buildingId, scopeIds(user))));
  if (!unit) throw notFound('Unit');

  return db.transaction(async (tx) => {
    const occupied = await tx.query.tenancies.findFirst({
      columns: { id: true },
      where: and(eq(tenancies.unitId, unit.id), eq(tenancies.active, true)),
    });
    if (occupied) throw conflict('unit_occupied', 'This unit already has a tenant');
    const existing = await tx.query.users.findFirst({
      columns: { id: true },
      where: eq(users.email, input.email),
    });
    if (existing) throw conflict('account_exists', 'An account with this email already exists');

    // An invite for this email that the manager does not run (staff, admin, or a unit in
    // another building) is not theirs to replace while it still works.
    const [elsewhere] = await tx
      .select({ id: invites.id })
      .from(invites)
      .leftJoin(units, eq(units.id, invites.unitId))
      .where(
        and(
          eq(invites.email, input.email),
          isNull(invites.usedAt),
          isNull(invites.revokedAt),
          gt(invites.expiresAt, new Date()),
          or(ne(invites.role, 'tenant'), not(inArray(units.buildingId, scopeIds(user)))),
        ),
      )
      .limit(1);
    if (elsewhere)
      throw conflict(
        'invite_pending',
        'This person already has an invite waiting from someone else',
      );

    // One live invite per unit and per email: a new invite replaces the old one.
    // Partial unique indexes back this up if two managers invite at the same moment.
    await tx
      .update(invites)
      .set({ revokedAt: new Date() })
      .where(
        and(
          or(eq(invites.unitId, unit.id), eq(invites.email, input.email)),
          isNull(invites.usedAt),
          isNull(invites.revokedAt),
        ),
      );

    const code = inviteCode();
    const expiresAt = new Date(Date.now() + INVITE_TTL_DAYS * 86_400_000);
    const [row] = await tx
      .insert(invites)
      .values({
        unitId: unit.id,
        email: input.email,
        name: input.name,
        phone: input.phone ?? null,
        codeHash: sha256(code),
        expiresAt,
        createdById: user.id,
      })
      .returning();
    if (!row) throw new Error('Failed to create invite');
    await audit(tx, user.id, 'tenant_invited', {
      data: { name: row.name, unit: `${unit.buildingName} ${unit.label}` },
    });
    return {
      id: row.id,
      name: row.name,
      email: row.email,
      unit: { id: unit.id, label: unit.label, buildingName: unit.buildingName },
      expiresAt: expiresAt.toISOString(),
      createdAt: row.createdAt.toISOString(),
      status: 'pending' as const,
      code,
    };
  });
}

export async function revokeInvite(db: Db, user: AuthUser, id: string) {
  const [row] = await db
    .select({ id: invites.id, usedAt: invites.usedAt, name: invites.name })
    .from(invites)
    .innerJoin(units, eq(units.id, invites.unitId))
    .where(and(eq(invites.id, id), inArray(units.buildingId, scopeIds(user))));
  if (!row) throw notFound('Invite');
  if (row.usedAt) throw conflict('invite_used', 'This invite was already used');
  await db.transaction(async (tx) => {
    await tx.update(invites).set({ revokedAt: new Date() }).where(eq(invites.id, id));
    await audit(tx, user.id, 'invite_revoked', { data: { name: row.name } });
  });
}

/** Ends a tenancy (move-out): the account is disabled and all its sessions stop working. */
export async function deactivateTenant(db: Db, user: AuthUser, tenantId: string) {
  const [row] = await db
    .select({ tenancyId: tenancies.id })
    .from(tenancies)
    .innerJoin(units, eq(units.id, tenancies.unitId))
    .innerJoin(users, eq(users.id, tenancies.userId))
    .where(
      and(
        eq(tenancies.userId, tenantId),
        eq(tenancies.active, true),
        eq(users.role, 'tenant'),
        inArray(units.buildingId, scopeIds(user)),
      ),
    );
  if (!row) throw notFound('Tenant');
  await db.transaction(async (tx) => {
    await tx.update(tenancies).set({ active: false }).where(eq(tenancies.id, row.tenancyId));
    await tx.update(users).set({ status: 'disabled' }).where(eq(users.id, tenantId));
    await audit(tx, user.id, 'tenancy_ended', { subjectId: tenantId });
  });
}
