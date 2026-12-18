import { randomUUID } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { maintenanceRequests, requestEvents, users } from '../src/db/schema';
import type { DemoUserKey } from '../src/db/seed-data';
import { MIN_JOBS_FOR_TYPICAL, topCategories } from '../src/domain/technician';
import { api, loginAs, requestIds, setupTestApp } from './helpers';

const ctx = setupTestApp();
const token = async (who: DemoUserKey) => (await loginAs(ctx.app, who)).accessToken;
const card = async (id: string, who?: DemoUserKey) =>
  api(ctx.app).get(`/v1/requests/${id}/technician`, who ? await token(who) : undefined);
const cardOf = async (id: string, who: DemoUserKey) =>
  ((await card(id, who)).json as { technician: Card }).technician;

type Card = {
  name: string;
  buildingName: string;
  assignedAt: string | null;
  startedAt: string | null;
  jobsFinished: number;
  typicalFixHours: number | null;
  strengths: string[];
};

async function userId(name: string) {
  const [row] = await ctx.db.select({ id: users.id }).from(users).where(eq(users.name, name));
  if (!row) throw new Error(`No user ${name}`);
  return row.id;
}

/** Maya assigns the request to Tom, who starts and finishes it. */
async function tomFixes(requestId: string) {
  const assigned = await api(ctx.app).post(
    `/v1/requests/${requestId}/assign`,
    { assigneeId: await userId('Tom Okafor') },
    await token('maya'),
  );
  expect(assigned.status).toBe(200);
  for (const to of ['in_progress', 'resolved']) {
    const res = await api(ctx.app).post(
      `/v1/requests/${requestId}/transitions`,
      { to },
      await token('tom'),
    );
    expect(res.status, to).toBe(200);
  }
}

describe('technician on a request', () => {
  it('is shown to exactly the people who may see the request', async () => {
    const ids = await requestIds(ctx.db);
    // 1001: Ana's kitchen tap at Maple Court, Tom working on it.
    const expected: Record<DemoUserKey, number> = {
      ana: 200, // the tenant who reported it
      tom: 200, // the technician on it
      maya: 200, // the manager of the building
      ben: 404, // another tenant in the same building
      carla: 404, // a tenant elsewhere
      priya: 404, // a technician not on it
      leo: 404,
      omar: 404, // the manager of another building
      asha: 200, // the admin oversees every building, read-only
    };
    for (const [who, status] of Object.entries(expected)) {
      expect((await card(ids[1001] as string, who as DemoUserKey)).status, who).toBe(status);
    }
    expect((await card(ids[1001] as string)).status).toBe(401);
  });

  it('gives work facts and never contact details', async () => {
    const ids = await requestIds(ctx.db);
    const res = await card(ids[1001] as string, 'ana');
    const { technician } = res.json as { technician: Card };
    expect(technician).toMatchObject({ name: 'Tom Okafor', buildingName: 'Maple Court' });
    expect(technician.assignedAt).not.toBeNull();
    expect(technician.startedAt).not.toBeNull();
    expect(JSON.stringify(res.json)).not.toMatch(/@example\.com|phone|email/);
  });

  it('is null while nobody is assigned', async () => {
    const ids = await requestIds(ctx.db);
    const res = await card(ids[1003] as string, 'ben');
    expect(res.status).toBe(200);
    expect(res.json).toEqual({ technician: null });
  });

  it('counts finished jobs and has no start time before work begins', async () => {
    const ids = await requestIds(ctx.db);
    // 1004 is assigned to Tom but not started.
    const before = await cardOf(ids[1004] as string, 'ben');
    expect(before.startedAt).toBeNull();

    await tomFixes(ids[1003] as string);
    const after = await cardOf(ids[1004] as string, 'ben');
    expect(after.jobsFinished).toBe(before.jobsFinished + 1);
    // One heating job is not a strength yet: listing it would point at a single neighbour.
    expect(after.strengths).not.toContain('hvac');
    expect(after.typicalFixHours).toBeNull();
  });

  it('gives the median time from assignment to fixed once there are enough jobs', async () => {
    const hours = [2, 4, 10];
    for (const h of hours) {
      const created = await api(ctx.app).post(
        '/v1/requests',
        {
          title: `Radiator cold ${h}`,
          description: 'The radiator stays cold all day.',
          category: 'hvac',
          urgency: 'medium',
        },
        await token('ben'),
        { 'idempotency-key': randomUUID() },
      );
      expect(created.status).toBe(201);
      const id = (created.json as { id: string }).id;
      await tomFixes(id);
      // Move the assignment back so this job took exactly h hours.
      const [r] = await ctx.db
        .select({ resolvedAt: maintenanceRequests.resolvedAt })
        .from(maintenanceRequests)
        .where(eq(maintenanceRequests.id, id));
      await ctx.db
        .update(requestEvents)
        .set({
          createdAt: sql`${r?.resolvedAt?.toISOString()}::timestamptz - make_interval(hours => ${h})`,
        })
        .where(and(eq(requestEvents.requestId, id), eq(requestEvents.type, 'assigned')));
    }
    const ids = await requestIds(ctx.db);
    const technician = await cardOf(ids[1004] as string, 'ben');
    expect(technician.jobsFinished).toBeGreaterThanOrEqual(MIN_JOBS_FOR_TYPICAL);
    expect(technician.typicalFixHours).toBe(4);
    expect(technician.strengths).toEqual(['hvac']);
  });

  it('counts a request handed over mid-repair as started when the new technician took it', async () => {
    const ids = await requestIds(ctx.db);
    // 1001 is in progress with Tom; Maya hands it to Priya.
    const res = await api(ctx.app).post(
      `/v1/requests/${ids[1001]}/assign`,
      { assigneeId: await userId('Priya Nair') },
      await token('maya'),
    );
    expect(res.status).toBe(200);
    const technician = await cardOf(ids[1001] as string, 'ana');
    expect(technician.name).toBe('Priya Nair');
    expect(technician.startedAt).toBe(technician.assignedAt);
  });
});

describe('strengths', () => {
  it('lists kinds done 3+ times, most first, at most three, ties in the usual order', () => {
    expect(
      topCategories([
        { category: 'security', jobs: 3 },
        { category: 'plumbing', jobs: 5 },
        { category: 'electrical', jobs: 3 },
        { category: 'appliance', jobs: 4 },
        { category: 'hvac', jobs: 2 },
      ]),
    ).toEqual(['plumbing', 'appliance', 'electrical']);
  });
});
