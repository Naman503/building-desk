import { and, eq } from 'drizzle-orm';
import type { DbOrTx } from '../db/client';
import { buildings, staffBuildings, tenancies, units, users } from '../db/schema';
import type { AuthUser } from '../types';

/** Loads an active user with their unit (tenants) or buildings (staff). */
export async function loadAuthUser(db: DbOrTx, userId: string): Promise<AuthUser | null> {
  const user = await db.query.users.findFirst({
    columns: { id: true, role: true, name: true, email: true, status: true },
    where: eq(users.id, userId),
  });
  if (user?.status !== 'active') return null;

  if (user.role === 'tenant') {
    const [home] = await db
      .select({
        id: units.id,
        label: units.label,
        buildingId: units.buildingId,
        buildingName: buildings.name,
        buildingStyle: buildings.style,
      })
      .from(tenancies)
      .innerJoin(units, eq(units.id, tenancies.unitId))
      .innerJoin(buildings, eq(buildings.id, units.buildingId))
      .where(and(eq(tenancies.userId, user.id), eq(tenancies.active, true)));
    return { ...base(user), unit: home ?? null, buildingIds: home ? [home.buildingId] : [] };
  }

  const rows = await db
    .select({ buildingId: staffBuildings.buildingId })
    .from(staffBuildings)
    .where(eq(staffBuildings.userId, user.id));
  return { ...base(user), unit: null, buildingIds: rows.map((r) => r.buildingId) };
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
          buildingStyle: u.unit.buildingStyle,
        }
      : null,
    buildingIds: u.buildingIds,
  };
}
