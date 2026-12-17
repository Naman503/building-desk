import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { CATEGORIES, URGENCIES } from '@building-desk/shared';
import { eq, inArray, like, sql } from 'drizzle-orm';
import { issueRefreshToken, signAccessToken } from '../auth/tokens';
import { loadAuthUser } from '../auth/users';
import { createRequest } from '../domain/requests';
import { loadEnv } from '../env';
import { createDb, type Db } from './client';
import { buildings, maintenanceRequests, staffBuildings, tenancies, units, users } from './schema';

/**
 * Test data for load tests: a building of its own with many tenants and their requests, plus
 * signed-in sessions for them, written to load/.tokens.json for k6. Local demo databases only
 * (DEMO_MODE): it would be wrong anywhere real. `--reset` removes the load-test data and stops.
 *
 *   pnpm --filter @building-desk/api load:seed [--tenants 500] [--requests 4] [--reset]
 */
const BUILDING = 'Load Test Court';
const EMAIL = (role: string, n: number) => `load.${role}.${n}@example.test`;

const arg = (name: string, fallback: number) => {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? fallback : Number(process.argv[i + 1]);
};

async function removeLoadData(db: Db) {
  const [building] = await db.select().from(buildings).where(eq(buildings.name, BUILDING));
  const people = db
    .select({ id: users.id })
    .from(users)
    .where(like(users.email, 'load.%@example.test'));
  if (building) {
    await db.delete(maintenanceRequests).where(eq(maintenanceRequests.buildingId, building.id));
  }
  await db.delete(tenancies).where(inArray(tenancies.userId, people));
  await db.delete(users).where(like(users.email, 'load.%@example.test'));
  if (building) await db.delete(buildings).where(eq(buildings.id, building.id));
}

async function main() {
  const env = loadEnv();
  if (!env.DEMO_MODE)
    throw new Error('Load-test data is for local demo databases (DEMO_MODE=true).');
  const tenantCount = arg('tenants', 500);
  const perTenant = arg('requests', 4);
  const { db, pool } = createDb(env.DATABASE_URL);
  try {
    await removeLoadData(db);
    if (process.argv.includes('--reset')) {
      console.warn('Removed the load-test data');
      return;
    }
    // Nobody signs in with a password: sessions are issued directly below.
    const passwordHash = 'load-test-account-without-password';
    const [building] = await db
      .insert(buildings)
      .values({ name: BUILDING, address: '1 Benchmark Way' })
      .returning();
    if (!building) throw new Error('Could not create the load-test building');

    const flats = await db
      .insert(units)
      .values(
        Array.from({ length: tenantCount }, (_, i) => ({
          buildingId: building.id,
          label: `${Math.floor(i / 20) + 1}-${(i % 20) + 1}`,
        })),
      )
      .returning({ id: units.id });
    const tenants = await db
      .insert(users)
      .values(
        flats.map((_, i) => ({
          email: EMAIL('tenant', i),
          name: `Load Tenant ${i}`,
          passwordHash,
          role: 'tenant' as const,
        })),
      )
      .returning({ id: users.id });
    await db
      .insert(tenancies)
      .values(tenants.map((t, i) => ({ userId: t.id, unitId: (flats[i] as { id: string }).id })));
    const staff = await db
      .insert(users)
      .values([
        {
          email: EMAIL('manager', 0),
          name: 'Load Manager',
          passwordHash,
          role: 'manager' as const,
        },
        ...Array.from({ length: 5 }, (_, i) => ({
          email: EMAIL('technician', i),
          name: `Load Technician ${i}`,
          passwordHash,
          role: 'technician' as const,
        })),
      ])
      .returning({ id: users.id, role: users.role });
    await db
      .insert(staffBuildings)
      .values(staff.map((s) => ({ userId: s.id, buildingId: building.id })));

    // Requests go through the real create path, so events and checks match production.
    let made = 0;
    for (const t of tenants) {
      const user = await loadAuthUser(db, t.id);
      if (!user) continue;
      for (let r = 0; r < perTenant; r++) {
        made++;
        await createRequest(
          db,
          user,
          {
            title: `Load test problem ${made}`,
            description: `Generated for a load test. Request ${made} from ${user.name}.`,
            category: CATEGORIES[made % CATEGORIES.length] as (typeof CATEGORIES)[number],
            urgency: URGENCIES[made % URGENCIES.length] as (typeof URGENCIES)[number],
          },
          crypto.randomUUID(),
        );
      }
    }
    // About a third assigned to the technicians, so their lists are not empty.
    const technicians = staff.filter((s) => s.role === 'technician');
    for (const [i, tech] of technicians.entries()) {
      await db.execute(sql`
        update maintenance_requests set status = 'assigned', assignee_id = ${tech.id}
        where building_id = ${building.id} and number % 15 = ${i}`);
    }

    const sessions = async (ids: { id: string }[]) =>
      Promise.all(
        ids.map(async ({ id }) => {
          const { familyId } = await issueRefreshToken(db, env, id, 'mobile');
          return (await signAccessToken(env, id, familyId)).token;
        }),
      );
    const file = resolve(import.meta.dirname, '../../../../load/.tokens.json');
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(
      file,
      JSON.stringify({
        tenants: await sessions(tenants),
        managers: await sessions(staff.filter((s) => s.role === 'manager')),
        technicians: await sessions(technicians),
      }),
      { mode: 0o600 },
    );
    console.warn(
      `Load-test data: ${tenants.length} tenants, ${made} requests, ${staff.length} staff. Sessions in load/.tokens.json`,
    );
  } finally {
    await pool.end();
  }
}

await main();
