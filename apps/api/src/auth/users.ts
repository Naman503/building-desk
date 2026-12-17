import { and, eq, sql } from 'drizzle-orm';
import type { DbOrTx } from '../db/client';
import { buildings, refreshTokens, staffBuildings, tenancies, units, users } from '../db/schema';
import type { AuthUser } from '../types';

/**
 * Loads an active user with their unit (tenants) or buildings (staff), in one query. With a
 * session, the user is returned only while that session has not been signed out. This runs on
 * every authenticated request, so it is one round trip, and it is never cached: a disabled
 * account or a signed-out session takes effect on the very next request.
 */
export async function loadAuthUser(
  db: DbOrTx,
  userId: string,
  sessionFamilyId?: string,
): Promise<AuthUser | null> {
  const sessionActive = sessionFamilyId
    ? sql<boolean>`exists (select 1 from ${refreshTokens} where ${refreshTokens.familyId} = ${sessionFamilyId} and ${refreshTokens.userId} = ${users.id} and ${refreshTokens.revokedAt} is null)`
    : sql<boolean>`true`;
  const [row] = await db
    .select({
      id: users.id,
      role: users.role,
      name: users.name,
      email: users.email,
      unitId: units.id,
      unitLabel: units.label,
      unitBuildingId: units.buildingId,
      buildingName: buildings.name,
      staffBuildingIds: sql<
        string[]
      >`coalesce((select json_agg(${staffBuildings.buildingId}) from ${staffBuildings} where ${staffBuildings.userId} = ${users.id}), '[]'::json)`,
      sessionActive,
    })
    .from(users)
    .leftJoin(
      tenancies,
      and(eq(tenancies.userId, users.id), eq(tenancies.active, true), eq(users.role, 'tenant')),
    )
    .leftJoin(units, eq(units.id, tenancies.unitId))
    .leftJoin(buildings, eq(buildings.id, units.buildingId))
    .where(and(eq(users.id, userId), eq(users.status, 'active')));
  if (!row?.sessionActive) return null;

  if (row.role === 'tenant') {
    const unit =
      row.unitId && row.unitLabel && row.unitBuildingId && row.buildingName
        ? {
            id: row.unitId,
            label: row.unitLabel,
            buildingId: row.unitBuildingId,
            buildingName: row.buildingName,
          }
        : null;
    return { ...base(row), unit, buildingIds: unit ? [unit.buildingId] : [] };
  }
  return { ...base(row), unit: null, buildingIds: row.staffBuildingIds };
}

const base = (u: { id: string; role: AuthUser['role']; name: string; email: string }) => ({
  id: u.id,
  role: u.role,
  name: u.name,
  email: u.email,
});

export function toPublicUser(u: AuthUser) {
  return {
    id: u.id,
    email: u.email,
    name: u.name,
    role: u.role,
    unit: u.unit
      ? {
          id: u.unit.id,
          label: u.unit.label,
          buildingName: u.unit.buildingName,
        }
      : null,
    buildingIds: u.buildingIds,
  };
}
