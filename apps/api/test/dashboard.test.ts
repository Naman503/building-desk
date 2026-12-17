import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { api, loginAs, requestIds, setupTestApp } from './helpers';

const ctx = setupTestApp();

type Item = { ref: string };
const refs = (items: Item[]) => items.map((i) => i.ref).sort();

describe('GET /v1/dashboard', () => {
  it('gives a manager the queues, trend and activity for their buildings only', async () => {
    const maya = await loginAs(ctx.app, 'maya');
    const res = await api(ctx.app).get('/v1/dashboard', maya.accessToken);
    expect(res.status).toBe(200);
    const { queues, trend, activeByCategory, activity } = res.json;

    expect(refs(queues.urgent.items)).toEqual(['BD-1003']);
    expect(queues.unassigned).toMatchObject({ total: 1, items: [{ ref: 'BD-1003' }] });
    expect(queues.resolved).toMatchObject({ total: 1, items: [{ ref: 'BD-1002' }] });
    // BD-1003 is both urgent and unassigned: each request counts once.
    const distinct = new Set(
      [queues.urgent, queues.unassigned, queues.stale].flatMap((q) => refs(q.items)),
    );
    expect(distinct.has('BD-1003')).toBe(true);
    expect(res.json.needsAttention).toBe(distinct.size);
    expect(res.json.needsAttention).toBeLessThan(
      queues.urgent.total + queues.unassigned.total + queues.stale.total,
    );

    expect(trend).toHaveLength(14);
    expect(trend.at(-1).date).toBe(new Date().toISOString().slice(0, 10));
    expect(trend.reduce((n: number, d: { created: number }) => n + d.created, 0)).toBe(4);

    expect(activeByCategory).toMatchObject({ plumbing: 1, hvac: 1, security: 1, appliance: 0 });

    // Harbour View's washing machine (BD-1005) belongs to another manager.
    expect(activity.length).toBeGreaterThan(0);
    expect(activity.some((a: { request: Item }) => a.request.ref === 'BD-1005')).toBe(false);
  });

  it('lists active work with no change for two days as stale', async () => {
    const ids = await requestIds(ctx.db);
    await ctx.db.execute(
      sql`update maintenance_requests set updated_at = now() - interval '3 days' where id = ${ids[1004]}`,
    );
    await ctx.db.execute(
      sql`update maintenance_requests set updated_at = now() where id = ${ids[1001]}`,
    );
    const maya = await loginAs(ctx.app, 'maya');
    const res = await api(ctx.app).get('/v1/dashboard', maya.accessToken);
    expect(refs(res.json.queues.stale.items)).toEqual(['BD-1004']);
  });

  it('shows staff-only notes to staff, marked as internal', async () => {
    const ids = await requestIds(ctx.db);
    const maya = await loginAs(ctx.app, 'maya');
    await api(ctx.app).post(
      `/v1/requests/${ids[1003]}/comments`,
      { body: 'Check the boiler pressure first.', internal: true },
      maya.accessToken,
    );
    const res = await api(ctx.app).get('/v1/dashboard', maya.accessToken);
    expect(res.json.activity[0]).toMatchObject({
      type: 'comment',
      internal: true,
      excerpt: 'Check the boiler pressure first.',
      request: { ref: 'BD-1003' },
      actor: { name: 'Maya Fernandes', role: 'manager' },
    });
  });

  it('gives a technician only the work assigned to them', async () => {
    const tom = await loginAs(ctx.app, 'tom');
    const res = await api(ctx.app).get('/v1/dashboard', tom.accessToken);
    expect(res.status).toBe(200);
    expect(res.json.queues.unassigned.total).toBe(0);
    expect(res.json.queues.urgent.total).toBe(0);
    const seen = new Set(res.json.activity.map((a: { request: Item }) => a.request.ref));
    expect([...seen].sort()).toEqual(['BD-1001', 'BD-1004']);
  });

  it('counts days in the time zone the caller asks for', async () => {
    const ids = await requestIds(ctx.db);
    // Every request at noon UTC three days ago, the same date in both zones, except one at
    // 20:00 UTC, which is already the next day in Asia/Kolkata (UTC+5:30). Fixed times, so the
    // bars differ at any hour, including late in the UTC day, when India's date is ahead.
    const day = sql`date_trunc('day', now() at time zone 'UTC') - interval '3 days'`;
    await ctx.db.execute(
      sql`update maintenance_requests set created_at = (${day} + interval '12 hours') at time zone 'UTC'`,
    );
    await ctx.db.execute(
      sql`update maintenance_requests set created_at = (${day} + interval '20 hours') at time zone 'UTC' where id = ${ids[1003]}`,
    );
    const maya = await loginAs(ctx.app, 'maya');
    const created = async (tz: string) => {
      const res = await api(ctx.app).get(
        `/v1/dashboard?tz=${encodeURIComponent(tz)}`,
        maya.accessToken,
      );
      expect(res.status).toBe(200);
      return res.json.trend.map((d: { created: number }) => d.created);
    };
    const utc = await created('UTC');
    const india = await created('Asia/Kolkata');
    // The bars fall on different days in the two zones; the totals agree.
    expect(india).not.toEqual(utc);
    expect(utc.reduce((a: number, b: number) => a + b, 0)).toBe(
      india.reduce((a: number, b: number) => a + b, 0),
    );
  });

  it('rejects a time zone it does not know', async () => {
    const maya = await loginAs(ctx.app, 'maya');
    const res = await api(ctx.app).get('/v1/dashboard?tz=Mars%2FOlympus', maya.accessToken);
    expect(res.status).toBe(400);
  });

  it('scopes another building to its own manager', async () => {
    const omar = await loginAs(ctx.app, 'omar');
    const res = await api(ctx.app).get('/v1/dashboard', omar.accessToken);
    expect(refs(res.json.queues.urgent.items)).toEqual(['BD-1005']);
    expect(res.json.queues.unassigned.total).toBe(1);
  });

  it('is not for tenants or anonymous callers', async () => {
    const ana = await loginAs(ctx.app, 'ana');
    expect((await api(ctx.app).get('/v1/dashboard', ana.accessToken)).status).toBe(403);
    expect((await api(ctx.app).get('/v1/dashboard')).status).toBe(401);
  });
});
