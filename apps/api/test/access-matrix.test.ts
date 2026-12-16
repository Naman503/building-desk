import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import type { DemoUserKey } from '../src/db/seed-data';
import { api, loginAs, requestIds, setupTestApp } from './helpers';

/**
 * Who can see and do what. Every row is a real HTTP call with a real token, so a missing
 * check or an unscoped query anywhere in the stack shows up here.
 */
const ctx = setupTestApp();

const tokens = async (...who: DemoUserKey[]) =>
  Object.fromEntries(
    await Promise.all(who.map(async (w) => [w, (await loginAs(ctx.app, w)).accessToken])),
  ) as Record<DemoUserKey, string>;

describe('reading requests', () => {
  it.each([
    ['ana', [1001, 1002]],
    ['ben', [1003, 1004]],
    ['carla', [1005]],
    ['tom', [1001, 1004]],
    ['priya', [1002]],
    ['leo', []],
    ['maya', [1001, 1002, 1003, 1004]],
    ['omar', [1005]],
  ] as const)('%s lists exactly their requests', async (who, expected) => {
    const { [who]: token } = await tokens(who);
    const res = await api(ctx.app).get('/v1/requests', token);
    expect(res.status).toBe(200);
    const refs = res.json.items.map((r: { ref: string }) => Number(r.ref.slice(3))).sort();
    expect(refs).toEqual([...expected]);
  });

  it.each([
    ['ana', 1001, 200],
    ['ana', 1003, 404],
    ['ana', 1005, 404],
    ['tom', 1001, 200],
    ['tom', 1002, 404],
    ['tom', 1003, 404],
    ['maya', 1003, 200],
    ['maya', 1005, 404],
    ['omar', 1005, 200],
    ['omar', 1001, 404],
  ] as const)('%s reading BD-%i gets %i', async (who, number, status) => {
    const ids = await requestIds(ctx.db);
    const { [who]: token } = await tokens(who);
    const res = await api(ctx.app).get(`/v1/requests/${ids[number]}`, token);
    expect(res.status).toBe(status);
  });

  it('shows tenant contact details to managers only', async () => {
    const ids = await requestIds(ctx.db);
    const t = await tokens('maya', 'tom', 'ana');
    const byManager = await api(ctx.app).get(`/v1/requests/${ids[1001]}`, t.maya);
    expect(byManager.json.tenant.email).toBe('ana.tenant@example.com');
    expect(byManager.json.tenant.phone).toBeTruthy();
    for (const who of ['tom', 'ana'] as const) {
      const res = await api(ctx.app).get(`/v1/requests/${ids[1001]}`, t[who]);
      expect(res.json.tenant.email).toBeUndefined();
      expect(res.json.tenant.phone).toBeUndefined();
    }
  });

  it('requires a token everywhere', async () => {
    const ids = await requestIds(ctx.db);
    for (const [method, path] of [
      ['get', '/v1/requests'],
      ['get', `/v1/requests/${ids[1001]}`],
      ['get', '/v1/staff'],
      ['get', '/v1/stats'],
      ['get', '/v1/dashboard'],
      ['get', '/v1/units'],
      ['get', '/v1/invites'],
    ] as const) {
      expect((await api(ctx.app)[method](path)).status, path).toBe(401);
    }
  });
});

describe('role-restricted actions', () => {
  const newRequest = {
    title: 'Window will not close',
    description: 'The bedroom window handle is broken and it will not close.',
    category: 'structural',
    urgency: 'medium',
  };

  it.each([
    ['ana', 201],
    ['tom', 403],
    ['maya', 403],
  ] as const)('%s creating a request gets %i', async (who, status) => {
    const { [who]: token } = await tokens(who);
    const res = await api(ctx.app).post('/v1/requests', newRequest, token, {
      'idempotency-key': crypto.randomUUID(),
    });
    expect(res.status).toBe(status);
  });

  it.each([
    ['ben', 403],
    ['tom', 403],
    ['omar', 404],
    ['maya', 200],
  ] as const)('%s assigning BD-1003 gets %i', async (who, status) => {
    const ids = await requestIds(ctx.db);
    const t = await tokens(who, 'maya');
    const staff = await api(ctx.app).get('/v1/staff', t.maya);
    const priya = staff.json.find((s: { name: string }) => s.name === 'Priya Nair');
    const res = await api(ctx.app).post(
      `/v1/requests/${ids[1003]}/assign`,
      { assigneeId: priya.id },
      t[who],
    );
    expect(res.status).toBe(status);
  });

  it("only assigns technicians who work in the request's building", async () => {
    const ids = await requestIds(ctx.db);
    const t = await tokens('maya', 'leo');
    const leoId = (await api(ctx.app).get('/v1/auth/me', t.leo)).json.id;
    const res = await api(ctx.app).post(
      `/v1/requests/${ids[1003]}/assign`,
      { assigneeId: leoId },
      t.maya,
    );
    expect(res.status).toBe(400);
    expect(res.json.code).toBe('invalid_assignee');
  });

  it.each([
    ['ana', 403],
    ['tom', 403],
    ['maya', 200],
  ] as const)('%s listing staff gets %i', async (who, status) => {
    const { [who]: token } = await tokens(who);
    expect((await api(ctx.app).get('/v1/staff', token)).status).toBe(status);
  });

  it("lists only the manager's own technicians", async () => {
    const { maya } = await tokens('maya');
    const res = await api(ctx.app).get('/v1/staff', maya);
    expect(res.json.map((s: { name: string }) => s.name)).toEqual(['Priya Nair', 'Tom Okafor']);
    expect(res.json.find((s: { name: string }) => s.name === 'Tom Okafor').activeAssignments).toBe(
      2,
    );
  });

  it.each(['ana', 'tom'] as const)('%s cannot use tenant administration', async (who) => {
    const { [who]: token } = await tokens(who);
    expect((await api(ctx.app).get('/v1/units', token)).status).toBe(403);
    expect((await api(ctx.app).get('/v1/invites', token)).status).toBe(403);
  });

  it('does not let technicians edit request details', async () => {
    const ids = await requestIds(ctx.db);
    const { tom } = await tokens('tom');
    expect(
      (await api(ctx.app).patch(`/v1/requests/${ids[1001]}`, { urgency: 'low' }, tom)).status,
    ).toBe(403);
  });

  it("hides another tenant's request even from write endpoints", async () => {
    const ids = await requestIds(ctx.db);
    const { ana } = await tokens('ana');
    const target = ids[1003];
    expect(
      (await api(ctx.app).patch(`/v1/requests/${target}`, { title: 'Hijacked title' }, ana)).status,
    ).toBe(404);
    expect(
      (await api(ctx.app).post(`/v1/requests/${target}/transitions`, { to: 'cancelled' }, ana))
        .status,
    ).toBe(404);
    expect(
      (await api(ctx.app).post(`/v1/requests/${target}/comments`, { body: 'hello' }, ana)).status,
    ).toBe(404);
  });
});

describe('building membership', () => {
  it('a technician removed from a building loses access to their old assignments', async () => {
    const ids = await requestIds(ctx.db);
    const tom = await loginAs(ctx.app, 'tom');
    expect((await api(ctx.app).get(`/v1/requests/${ids[1001]}`, tom.accessToken)).status).toBe(200);
    await ctx.db.execute(sql`delete from staff_buildings where user_id = ${tom.user.id}`);
    expect((await api(ctx.app).get(`/v1/requests/${ids[1001]}`, tom.accessToken)).status).toBe(404);
    expect(
      (
        await api(ctx.app).post(
          `/v1/requests/${ids[1001]}/transitions`,
          { to: 'resolved' },
          tom.accessToken,
        )
      ).status,
    ).toBe(404);
  });
});
