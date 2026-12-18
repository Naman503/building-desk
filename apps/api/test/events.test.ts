import { and, eq, sql } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import { staffBuildings } from '../src/db/schema';
import { createLogger } from '../src/lib/logger';
import { MemoryLimitStore } from '../src/lib/rate-limit';
import { canSee, type HubOptions, RealtimeHub, type RequestChange } from '../src/realtime/hub';
import type { AuthUser } from '../src/types';
import { api, loginAs, requestIds, setupTestApp } from './helpers';

// Short ping so session checks run quickly in tests.
const ctx = setupTestApp({}, { pingMs: 150 });

type SseEvent = { event: string; data: unknown; id?: string };

/** Opens the stream and reads it event by event. */
async function openStream(token?: string, app = ctx.app) {
  const res = await app.request('/v1/events', {
    headers: token ? { authorization: `Bearer ${token}` } : {},
  });
  if (res.status !== 200 || !res.body) return { res, next: undefined, close: async () => {} };
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  const queue: SseEvent[] = [];
  // A read that outlives a timeout is kept for the next call, so no chunk is lost.
  let pending: ReturnType<typeof reader.read> | null = null;

  /** The next event (skipping keep-alive comments), or null if none arrives in time. */
  const next = async (timeoutMs = 1500): Promise<SseEvent | null> => {
    const deadline = Date.now() + timeoutMs;
    while (queue.length === 0) {
      const left = deadline - Date.now();
      if (left <= 0) return null;
      pending ??= reader.read();
      const chunk = await Promise.race([
        pending,
        new Promise<null>((r) => setTimeout(() => r(null), left)),
      ]);
      if (chunk === null) return null;
      pending = null;
      if (chunk.done) return { event: 'closed', data: null };
      buffer += chunk.value;
      let split = buffer.indexOf('\n\n');
      while (split !== -1) {
        const block = buffer.slice(0, split);
        buffer = buffer.slice(split + 2);
        const fields = Object.fromEntries(
          block
            .split('\n')
            .filter((l) => l && !l.startsWith(':'))
            .map((l) => [l.slice(0, l.indexOf(':')), l.slice(l.indexOf(':') + 1).trim()]),
        );
        if (fields.event) {
          queue.push({
            event: fields.event,
            data: JSON.parse(fields.data ?? 'null'),
            id: fields.id,
          });
        }
        split = buffer.indexOf('\n\n');
      }
    }
    return queue.shift() ?? null;
  };
  const close = () => reader.cancel().catch(() => {});
  openStreams.push(close);
  return { res, next, close };
}

const openStreams: (() => Promise<void>)[] = [];
afterEach(async () => {
  await Promise.all(openStreams.splice(0).map((close) => close()));
});

async function connected(who: Parameters<typeof loginAs>[1], app = ctx.app) {
  const session = await loginAs(app, who);
  const stream = await openStream(session.accessToken, app);
  expect(stream.res.status).toBe(200);
  expect(stream.res.headers.get('content-type')).toContain('text/event-stream');
  expect((await stream.next?.())?.event).toBe('ready');
  return { ...session, next: stream.next as NonNullable<typeof stream.next> };
}

const comment = async (id: string, token: string, internal = false) =>
  expect(
    (
      await api(ctx.app).post(
        `/v1/requests/${id}/comments`,
        { body: 'On my way tomorrow', internal },
        token,
      )
    ).status,
  ).toBe(201);

describe('live updates stream', () => {
  it('reports the live connection in the readiness check', async () => {
    expect((await api(ctx.app).get('/ready')).json).toEqual({
      status: 'ok',
      realtime: 'connected',
    });
  });

  it('requires a signed-in user', async () => {
    expect((await openStream()).res.status).toBe(401);
    expect((await openStream('not-a-token')).res.status).toBe(401);
  });

  it("sends a tenant changes to their own requests and nothing about other tenants'", async () => {
    const ids = await requestIds(ctx.db);
    const ana = await connected('ana');
    const maya = await loginAs(ctx.app, 'maya');

    await comment(ids[1003] as string, maya.accessToken); // Ben's
    await comment(ids[1001] as string, maya.accessToken); // Ana's

    const event = await ana.next();
    expect(event).toMatchObject({
      event: 'request',
      data: { requestId: ids[1001], type: 'comment' },
    });
    expect(await ana.next(300)).toBeNull();
  });

  it('never sends staff-only notes to the tenant', async () => {
    const ids = await requestIds(ctx.db);
    const ana = await connected('ana');
    const maya = await connected('maya');

    await comment(ids[1001] as string, maya.accessToken, true);

    expect(await maya.next()).toMatchObject({ event: 'request', data: { requestId: ids[1001] } });
    expect(await ana.next(300)).toBeNull();
  });

  it('sends technicians only requests assigned to them, including new assignments', async () => {
    const ids = await requestIds(ctx.db);
    const priya = await connected('priya');
    const maya = await loginAs(ctx.app, 'maya');

    await comment(ids[1004] as string, maya.accessToken); // Tom's
    expect(await priya.next(300)).toBeNull();

    const assigned = await api(ctx.app).post(
      `/v1/requests/${ids[1003]}/assign`,
      { assigneeId: priya.user.id },
      maya.accessToken,
    );
    expect(assigned.status).toBe(200);
    expect(await priya.next()).toMatchObject({ event: 'request', data: { requestId: ids[1003] } });
  });

  it('keeps managers to their own buildings', async () => {
    const ids = await requestIds(ctx.db);
    const omar = await connected('omar');
    const maya = await loginAs(ctx.app, 'maya');

    await comment(ids[1003] as string, maya.accessToken); // Maple Court
    expect(await omar.next(300)).toBeNull();

    const carla = await loginAs(ctx.app, 'carla');
    await comment(ids[1005] as string, carla.accessToken); // Harbour View
    expect(await omar.next()).toMatchObject({ data: { requestId: ids[1005] } });
  });

  it('ends the stream after the user signs out', async () => {
    const ana = await connected('ana');
    await api(ctx.app).post('/v1/auth/logout', { refreshToken: ana.refreshToken });

    expect(await ana.next()).toMatchObject({ event: 'session_ended' });
    expect(await ana.next()).toMatchObject({ event: 'closed' });
  });

  it('limits how many streams one user can hold open', async () => {
    const { accessToken } = await loginAs(ctx.app, 'ana');
    const streams = await Promise.all(Array.from({ length: 5 }, () => openStream(accessToken)));
    expect(streams.every((s) => s.res.status === 200)).toBe(true);
    const extra = await openStream(accessToken);
    expect(extra.res.status).toBe(429);

    await streams[0]?.close();
    await new Promise((r) => setTimeout(r, 50));
    expect((await openStream(accessToken)).res.status).toBe(200);
  });
});

/** An app with its own hub, for tests that need different limits or break the connection. */
async function appWithHub(options: HubOptions) {
  const hub = new RealtimeHub(ctx.env.DATABASE_URL, createLogger('silent'), options);
  await hub.start();
  hubs.push(hub);
  return {
    hub,
    app: createApp({
      db: ctx.db,
      env: ctx.env,
      logger: createLogger('silent'),
      realtime: hub,
      photos: ctx.photos,
      limits: new MemoryLimitStore(),
      ai: ctx.ai.connector,
      aiKeys: ctx.aiKeys,
      ollama: ctx.ollama,
    }),
  };
}
const hubs: RealtimeHub[] = [];
afterEach(async () => {
  await Promise.all(hubs.splice(0).map((h) => h.stop()));
  // Cutting LISTEN connections also cuts the shared hub's; wait for it to come back.
  await vi.waitFor(() => expect(ctx.realtime.isConnected).toBe(true), { timeout: 5000 });
});

describe('live updates when things change under an open stream', () => {
  it('stops sending a technician a request once it is reassigned to someone else', async () => {
    const ids = await requestIds(ctx.db);
    const tom = await connected('tom');
    const maya = await loginAs(ctx.app, 'maya');
    const priya = await loginAs(ctx.app, 'priya');

    const moved = await api(ctx.app).post(
      `/v1/requests/${ids[1004]}/assign`,
      { assigneeId: priya.user.id },
      maya.accessToken,
    );
    expect(moved.status).toBe(200);
    expect(await tom.next(300)).toBeNull();
    await comment(ids[1004] as string, maya.accessToken);
    expect(await tom.next(300)).toBeNull();
  });

  it('ends the stream of a tenant whose account is deactivated', async () => {
    const ana = await connected('ana');
    const maya = await loginAs(ctx.app, 'maya');
    const res = await api(ctx.app).post(
      `/v1/tenants/${ana.user.id}/deactivate`,
      undefined,
      maya.accessToken,
    );
    expect(res.status).toBe(204);

    expect(await ana.next()).toMatchObject({ event: 'session_ended' });
  });

  it('stops sending a manager events for a building they no longer manage', async () => {
    const ids = await requestIds(ctx.db);
    const maya = await connected('maya');
    await ctx.db.delete(staffBuildings).where(and(eq(staffBuildings.userId, maya.user.id)));
    // The next ping reloads her buildings.
    await new Promise((r) => setTimeout(r, 400));

    const ben = await loginAs(ctx.app, 'ben');
    await comment(ids[1003] as string, ben.accessToken);
    expect(await maya.next(400)).toBeNull();
  });

  it('closes the stream when its time is up, and frees the slot', async () => {
    const { app } = await appWithHub({ pingMs: 100, maxStreamMs: 300, maxStreamsPerUser: 1 });
    const ana = await connected('ana', app);

    expect(await ana.next(1500)).toMatchObject({ event: 'closed' });
    expect((await openStream(ana.accessToken, app)).res.status).toBe(200);
  });

  it('ends streams when the database listener drops, refuses new ones until it is back', async () => {
    const { hub, app } = await appWithHub({ pingMs: 5000 });
    const ana = await connected('ana', app);

    await ctx.db.execute(
      sql`select pg_terminate_backend(pid) from pg_stat_activity where query = 'LISTEN request_events' and pid <> pg_backend_pid()`,
    );
    expect(await ana.next()).toMatchObject({ event: 'closed' });
    expect((await openStream(ana.accessToken, app)).res.status).toBe(503);

    await vi.waitFor(() => expect(hub.isConnected).toBe(true), { timeout: 5000 });
    const again = await connected('ana', app);
    const maya = await loginAs(app, 'maya');
    const ids = await requestIds(ctx.db);
    await comment(ids[1001] as string, maya.accessToken);
    expect(await again.next()).toMatchObject({ event: 'request', data: { requestId: ids[1001] } });
  });

  it('ignores malformed notifications instead of crashing', async () => {
    const ana = await connected('ana');
    await ctx.db.execute(sql`select pg_notify('request_events', 'not json')`);
    await ctx.db.execute(sql`select pg_notify('request_events', '{"requestId":"x"}')`);
    expect(await ana.next(300)).toBeNull();
    expect(ctx.realtime.isConnected).toBe(true);
  });
});

describe('canSee', () => {
  const building = crypto.randomUUID();
  const other = crypto.randomUUID();
  const tenantId = crypto.randomUUID();
  const techId = crypto.randomUUID();
  const change: RequestChange = {
    eventId: crypto.randomUUID(),
    requestId: crypto.randomUUID(),
    type: 'comment',
    visibility: 'all',
    buildingId: building,
    tenantId,
    assigneeId: techId,
  };
  const user = (role: AuthUser['role'], id: string, buildingIds: string[]): AuthUser => ({
    id,
    role,
    name: 'x',
    email: 'x@example.com',
    unit: null,
    buildingIds,
  });

  it.each([
    ['owning tenant', user('tenant', tenantId, [building]), change, true],
    [
      'owning tenant, staff note',
      user('tenant', tenantId, [building]),
      { ...change, visibility: 'staff' },
      false,
    ],
    ['other tenant', user('tenant', crypto.randomUUID(), [building]), change, false],
    ['assigned technician', user('technician', techId, [building]), change, true],
    [
      'assigned technician who left the building',
      user('technician', techId, [other]),
      change,
      false,
    ],
    ['other technician', user('technician', crypto.randomUUID(), [building]), change, false],
    ['manager of the building', user('manager', crypto.randomUUID(), [building]), change, true],
    ['manager elsewhere', user('manager', crypto.randomUUID(), [other]), change, false],
  ] as const)('%s → %s', (_name, u, c, expected) => {
    expect(canSee(u, c as RequestChange)).toBe(expected);
  });
});
