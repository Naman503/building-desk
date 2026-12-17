import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { api, loginAs, requestIds, setupTestApp } from './helpers';

const ctx = setupTestApp();

const body = {
  title: 'Leak under the bathroom sink',
  description: 'There is a slow leak under the bathroom sink, the cabinet floor is wet.',
  category: 'plumbing',
  urgency: 'high',
  location: 'Bathroom',
};

describe('creating requests', () => {
  it("creates a request in the tenant's own unit with a timeline entry", async () => {
    const { accessToken } = await loginAs(ctx.app, 'ana');
    const res = await api(ctx.app).post('/v1/requests', body, accessToken, {
      'idempotency-key': crypto.randomUUID(),
    });
    expect(res.status).toBe(201);
    expect(res.json).toMatchObject({
      ref: 'BD-1006',
      status: 'open',
      unit: { label: '2A' },
      building: { name: 'Maple Court' },
      assignee: null,
      allowedTransitions: ['cancelled'],
    });
    expect(res.json.events.map((e: { type: string }) => e.type)).toEqual(['created']);
    expect(res.headers.get('location')).toBe(`/v1/requests/${res.json.id}`);
  });

  it('ignores any unit or tenant the client tries to set', async () => {
    const { accessToken } = await loginAs(ctx.app, 'ana');
    const res = await api(ctx.app).post(
      '/v1/requests',
      { ...body, tenantId: crypto.randomUUID(), unitId: crypto.randomUUID(), status: 'resolved' },
      accessToken,
      { 'idempotency-key': crypto.randomUUID() },
    );
    expect(res.status).toBe(201);
    expect(res.json).toMatchObject({ status: 'open', unit: { label: '2A' } });
  });

  it('requires an Idempotency-Key', async () => {
    const { accessToken } = await loginAs(ctx.app, 'ana');
    const res = await api(ctx.app).post('/v1/requests', body, accessToken);
    expect(res.status).toBe(400);
    expect(res.json.errors[0].path).toBe('idempotency-key');
  });

  it('validates fields', async () => {
    const { accessToken } = await loginAs(ctx.app, 'ana');
    const res = await api(ctx.app).post(
      '/v1/requests',
      { ...body, title: 'x', urgency: 'whenever' },
      accessToken,
      { 'idempotency-key': crypto.randomUUID() },
    );
    expect(res.status).toBe(400);
    expect(res.json.errors.map((e: { path: string }) => e.path).sort()).toEqual([
      'title',
      'urgency',
    ]);
  });
});

describe('access details', () => {
  it('stores how the technician can get in and shows it on the request', async () => {
    const { accessToken } = await loginAs(ctx.app, 'ana');
    const res = await api(ctx.app).post(
      '/v1/requests',
      { ...body, entryAllowed: true, bestTime: 'afternoon' },
      accessToken,
      { 'idempotency-key': crypto.randomUUID() },
    );
    expect(res.status).toBe(201);
    expect(res.json.access).toEqual({ entryAllowed: true, bestTime: 'afternoon' });

    const staff = await loginAs(ctx.app, 'maya');
    const seen = await api(ctx.app).get(`/v1/requests/${res.json.id}`, staff.accessToken);
    expect(seen.json.access).toEqual({ entryAllowed: true, bestTime: 'afternoon' });
  });

  it('records "not asked" when no access details are given, and rejects unknown times', async () => {
    const { accessToken } = await loginAs(ctx.app, 'ana');
    const res = await api(ctx.app).post('/v1/requests', body, accessToken, {
      'idempotency-key': crypto.randomUUID(),
    });
    expect(res.json.access).toEqual({ entryAllowed: null, bestTime: null });
    const bad = await api(ctx.app).post(
      '/v1/requests',
      { ...body, bestTime: 'midnight' },
      accessToken,
      { 'idempotency-key': crypto.randomUUID() },
    );
    expect(bad.status).toBe(400);
  });

  it('treats a retry with different access details as a different body', async () => {
    const { accessToken } = await loginAs(ctx.app, 'ana');
    const key = crypto.randomUUID();
    await api(ctx.app).post('/v1/requests', body, accessToken, { 'idempotency-key': key });
    const res = await api(ctx.app).post(
      '/v1/requests',
      { ...body, entryAllowed: true },
      accessToken,
      { 'idempotency-key': key },
    );
    expect(res.status).toBe(422);
  });

  it('shows the assigned technician how to get in', async () => {
    const ana = await loginAs(ctx.app, 'ana');
    const created = await api(ctx.app).post(
      '/v1/requests',
      { ...body, entryAllowed: true, bestTime: 'morning' },
      ana.accessToken,
      { 'idempotency-key': crypto.randomUUID() },
    );
    const maya = await loginAs(ctx.app, 'maya');
    const tom = await loginAs(ctx.app, 'tom');
    await api(ctx.app).post(
      `/v1/requests/${created.json.id}/assign`,
      { assigneeId: tom.user.id },
      maya.accessToken,
    );
    const seen = await api(ctx.app).get(`/v1/requests/${created.json.id}`, tom.accessToken);
    expect(seen.status).toBe(200);
    expect(seen.json.access).toEqual({ entryAllowed: true, bestTime: 'morning' });
  });

  it('cannot be changed after reporting, by any role', async () => {
    const ana = await loginAs(ctx.app, 'ana');
    const created = await api(ctx.app).post('/v1/requests', body, ana.accessToken, {
      'idempotency-key': crypto.randomUUID(),
    });
    const maya = await loginAs(ctx.app, 'maya');
    for (const token of [ana.accessToken, maya.accessToken]) {
      await api(ctx.app).patch(
        `/v1/requests/${created.json.id}`,
        { title: 'Kitchen tap drips', entryAllowed: true, bestTime: 'evening' },
        token,
      );
    }
    const after = await api(ctx.app).get(`/v1/requests/${created.json.id}`, ana.accessToken);
    expect(after.json.access).toEqual({ entryAllowed: null, bestTime: null });
  });
});

describe('idempotent create (retries on a bad network)', () => {
  it('returns the original request when the same key and body are sent again', async () => {
    const { accessToken } = await loginAs(ctx.app, 'ana');
    const key = crypto.randomUUID();
    const first = await api(ctx.app).post('/v1/requests', body, accessToken, {
      'idempotency-key': key,
    });
    const retry = await api(ctx.app).post('/v1/requests', body, accessToken, {
      'idempotency-key': key,
    });
    expect(first.status).toBe(201);
    expect(retry.status).toBe(200);
    expect(retry.headers.get('idempotent-replayed')).toBe('true');
    expect(retry.json.id).toBe(first.json.id);

    const list = await api(ctx.app).get('/v1/requests', accessToken);
    expect(list.json.items.filter((r: { title: string }) => r.title === body.title)).toHaveLength(
      1,
    );
  });

  it('creates exactly one request when retries arrive at the same time', async () => {
    const { accessToken } = await loginAs(ctx.app, 'ana');
    const key = crypto.randomUUID();
    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        api(ctx.app).post('/v1/requests', body, accessToken, { 'idempotency-key': key }),
      ),
    );
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    expect(results.filter((r) => r.status === 200)).toHaveLength(4);
    expect(new Set(results.map((r) => r.json.id)).size).toBe(1);
  });

  it('rejects the same key with a different body', async () => {
    const { accessToken } = await loginAs(ctx.app, 'ana');
    const key = crypto.randomUUID();
    await api(ctx.app).post('/v1/requests', body, accessToken, { 'idempotency-key': key });
    const res = await api(ctx.app).post('/v1/requests', { ...body, urgency: 'low' }, accessToken, {
      'idempotency-key': key,
    });
    expect(res.status).toBe(422);
    expect(res.json.code).toBe('idempotency_key_reused');
  });

  it('scopes keys per tenant', async () => {
    const key = crypto.randomUUID();
    const ana = await loginAs(ctx.app, 'ana');
    const ben = await loginAs(ctx.app, 'ben');
    const a = await api(ctx.app).post('/v1/requests', body, ana.accessToken, {
      'idempotency-key': key,
    });
    const b = await api(ctx.app).post('/v1/requests', body, ben.accessToken, {
      'idempotency-key': key,
    });
    expect(a.status).toBe(201);
    expect(b.status).toBe(201);
    expect(a.json.id).not.toBe(b.json.id);
  });
});

describe('the request lifecycle', () => {
  it('runs end to end: assign, start, resolve, close', async () => {
    const ids = await requestIds(ctx.db);
    const id = ids[1003];
    const maya = await loginAs(ctx.app, 'maya');
    const tom = await loginAs(ctx.app, 'tom');
    const ben = await loginAs(ctx.app, 'ben');

    const assigned = await api(ctx.app).post(
      `/v1/requests/${id}/assign`,
      { assigneeId: tom.user.id },
      maya.accessToken,
    );
    expect(assigned.json).toMatchObject({ status: 'assigned', assignee: { name: 'Tom Okafor' } });

    const started = await api(ctx.app).post(
      `/v1/requests/${id}/transitions`,
      { to: 'in_progress' },
      tom.accessToken,
    );
    expect(started.status).toBe(200);
    expect(started.json.allowedTransitions).toEqual(['on_hold', 'resolved']);

    const resolved = await api(ctx.app).post(
      `/v1/requests/${id}/transitions`,
      { to: 'resolved', note: 'Bled the radiator.' },
      tom.accessToken,
    );
    expect(resolved.json.status).toBe('resolved');
    expect(resolved.json.resolvedAt).not.toBeNull();

    const seen = await api(ctx.app).get(`/v1/requests/${id}`, ben.accessToken);
    expect(seen.json.allowedTransitions).toEqual(['in_progress', 'closed']);
    expect(seen.json.events.map((e: { type: string }) => e.type)).toEqual([
      'created',
      'assigned',
      'status_changed',
      'status_changed',
      'status_changed',
    ]);

    const closed = await api(ctx.app).post(
      `/v1/requests/${id}/transitions`,
      { to: 'closed' },
      ben.accessToken,
    );
    expect(closed.json).toMatchObject({
      status: 'closed',
      allowedTransitions: [],
      canAssign: false,
    });
  });

  it('rejects moves the status machine does not allow', async () => {
    const ids = await requestIds(ctx.db);
    const ana = await loginAs(ctx.app, 'ana');
    const res = await api(ctx.app).post(
      `/v1/requests/${ids[1001]}/transitions`,
      { to: 'resolved' },
      ana.accessToken,
    );
    expect(res.status).toBe(409);
    expect(res.json.code).toBe('invalid_transition');
  });

  it('lets a tenant cancel an open request, and then nothing else', async () => {
    const ids = await requestIds(ctx.db);
    const ben = await loginAs(ctx.app, 'ben');
    const res = await api(ctx.app).post(
      `/v1/requests/${ids[1003]}/transitions`,
      { to: 'cancelled' },
      ben.accessToken,
    );
    expect(res.json.status).toBe('cancelled');
    const comment = await api(ctx.app).post(
      `/v1/requests/${ids[1003]}/comments`,
      { body: 'Hi' },
      ben.accessToken,
    );
    expect(comment.status).toBe(409);
  });

  it('lets a tenant reopen a resolved request only inside the reopen window', async () => {
    const ids = await requestIds(ctx.db);
    const ana = await loginAs(ctx.app, 'ana');
    // BD-1002 was resolved 7 days ago in the seed data, just past the window.
    const late = await api(ctx.app).get(`/v1/requests/${ids[1002]}`, ana.accessToken);
    expect(late.json.allowedTransitions).toEqual(['closed']);
    const res = await api(ctx.app).post(
      `/v1/requests/${ids[1002]}/transitions`,
      { to: 'in_progress' },
      ana.accessToken,
    );
    expect(res.status).toBe(409);
    expect(res.json.code).toBe('reopen_window_passed');
  });

  it('moves an open request to assigned when a technician is assigned', async () => {
    const ids = await requestIds(ctx.db);
    const maya = await loginAs(ctx.app, 'maya');
    const tom = await loginAs(ctx.app, 'tom');
    const before = await api(ctx.app).get(`/v1/requests/${ids[1003]}`, tom.accessToken);
    expect(before.status).toBe(404);
    await api(ctx.app).post(
      `/v1/requests/${ids[1003]}/assign`,
      { assigneeId: tom.user.id },
      maya.accessToken,
    );
    const after = await api(ctx.app).get(`/v1/requests/${ids[1003]}`, tom.accessToken);
    expect(after.status).toBe(200);
    expect(after.json.status).toBe('assigned');
  });
});

describe('editing', () => {
  it('lets the tenant edit while open, and not after', async () => {
    const ids = await requestIds(ctx.db);
    const ben = await loginAs(ctx.app, 'ben');
    const ok = await api(ctx.app).patch(
      `/v1/requests/${ids[1003]}`,
      { urgency: 'emergency' },
      ben.accessToken,
    );
    expect(ok.status).toBe(200);
    expect(ok.json.urgency).toBe('emergency');
    expect(ok.json.events.at(-1)).toMatchObject({ type: 'updated', data: { fields: ['urgency'] } });

    const late = await api(ctx.app).patch(
      `/v1/requests/${ids[1004]}`,
      { urgency: 'low' },
      ben.accessToken,
    );
    expect(late.status).toBe(409);
  });

  it('lets managers re-triage category and urgency but not rewrite the description', async () => {
    const ids = await requestIds(ctx.db);
    const maya = await loginAs(ctx.app, 'maya');
    const res = await api(ctx.app).patch(
      `/v1/requests/${ids[1001]}`,
      { urgency: 'high', description: 'Rewritten by the manager, which should be ignored.' },
      maya.accessToken,
    );
    expect(res.json.urgency).toBe('high');
    expect(res.json.description).toContain('drips constantly');
  });
});

describe('comments', () => {
  it('keeps staff-only notes away from tenants', async () => {
    const ids = await requestIds(ctx.db);
    const maya = await loginAs(ctx.app, 'maya');
    const tom = await loginAs(ctx.app, 'tom');
    const ana = await loginAs(ctx.app, 'ana');
    await api(ctx.app).post(
      `/v1/requests/${ids[1001]}/comments`,
      { body: 'Check the warranty first', internal: true },
      maya.accessToken,
    );
    await api(ctx.app).post(
      `/v1/requests/${ids[1001]}/comments`,
      { body: 'Coming Tuesday at 10' },
      maya.accessToken,
    );

    const forTenant = await api(ctx.app).get(`/v1/requests/${ids[1001]}`, ana.accessToken);
    const bodies = forTenant.json.events
      .map((e: { data: { body?: string } }) => e.data.body)
      .filter(Boolean);
    expect(bodies).toContain('Coming Tuesday at 10');
    expect(bodies).not.toContain('Check the warranty first');

    const forTech = await api(ctx.app).get(`/v1/requests/${ids[1001]}`, tom.accessToken);
    expect(forTech.json.events.some((e: { internal: boolean }) => e.internal)).toBe(true);
  });

  it('treats a tenant\'s "internal" comment as a normal one', async () => {
    const ids = await requestIds(ctx.db);
    const ana = await loginAs(ctx.app, 'ana');
    const res = await api(ctx.app).post(
      `/v1/requests/${ids[1001]}/comments`,
      { body: 'Thanks!', internal: true },
      ana.accessToken,
    );
    expect(res.status).toBe(201);
    expect(res.json.events.at(-1)).toMatchObject({ type: 'comment', internal: false });
  });
});

describe('listing', () => {
  it('filters, searches by text or reference and paginates with a cursor', async () => {
    const maya = await loginAs(ctx.app, 'maya');
    const get = (q: string) => api(ctx.app).get(`/v1/requests?${q}`, maya.accessToken);

    expect((await get('status=open')).json.items.map((r: { ref: string }) => r.ref)).toEqual([
      'BD-1003',
    ]);
    expect((await get('status=active')).json.items).toHaveLength(3);
    expect((await get('urgency=high')).json.items).toHaveLength(1);
    // "urgent" is high and emergency together, the dashboard's urgent queue.
    expect((await get('urgency=urgent')).json.items.map((r: { ref: string }) => r.ref)).toEqual([
      'BD-1003',
    ]);
    const fixed = (await get('status=resolved')).json.items[0];
    expect(fixed).toMatchObject({ ref: 'BD-1002', resolvedAt: expect.any(String) });
    expect((await get('assigneeId=unassigned')).json.items).toHaveLength(1);
    expect((await get('q=radiator')).json.items[0].ref).toBe('BD-1003');
    expect((await get('q=bd-1004')).json.items[0].ref).toBe('BD-1004');
    expect((await get('q=100%25')).json.items).toHaveLength(0);

    const page1 = await get('limit=3');
    expect(page1.json.items).toHaveLength(3);
    const page2 = await get(`limit=3&cursor=${page1.json.nextCursor}`);
    expect(page2.json.items).toHaveLength(1);
    expect(page2.json.nextCursor).toBeNull();
    const all = [...page1.json.items, ...page2.json.items].map((r: { id: string }) => r.id);
    expect(new Set(all).size).toBe(4);

    expect((await get('cursor=garbage')).status).toBe(400);
    const badId = Buffer.from(JSON.stringify({ createdAt: '2026-01-01', id: 'x' })).toString(
      'base64url',
    );
    expect((await get(`cursor=${badId}`)).status).toBe(400);
  });

  it('does not skip rows created in the same millisecond across pages', async () => {
    const maya = await loginAs(ctx.app, 'maya');
    // Five requests with timestamps that differ only in microseconds.
    await ctx.db.execute(sql`
      update maintenance_requests
      set created_at = timestamptz '2026-12-01 10:00:00.123000+00' + (number - 1000) * interval '1 microsecond'`);
    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const res = await api(ctx.app).get(
        `/v1/requests?limit=2${cursor ? `&cursor=${cursor}` : ''}`,
        maya.accessToken,
      );
      seen.push(...res.json.items.map((r: { ref: string }) => r.ref));
      cursor = res.json.nextCursor;
    } while (cursor);
    expect(seen.sort()).toEqual(['BD-1001', 'BD-1002', 'BD-1003', 'BD-1004']);
  });

  it('treats %, _ and backslash in search as plain text', async () => {
    const maya = await loginAs(ctx.app, 'maya');
    for (const q of ['%', '_', '\\', '%25%25']) {
      const res = await api(ctx.app).get(
        `/v1/requests?q=${encodeURIComponent(q)}`,
        maya.accessToken,
      );
      expect(res.status).toBe(200);
      expect(res.json.items).toHaveLength(0);
    }
  });

  it('returns dashboard stats scoped to the manager', async () => {
    const maya = await loginAs(ctx.app, 'maya');
    const res = await api(ctx.app).get('/v1/stats', maya.accessToken);
    expect(res.status).toBe(200);
    expect(res.json.byStatus).toMatchObject({
      open: 1,
      assigned: 1,
      in_progress: 1,
      resolved: 1,
      closed: 0,
    });
    expect(res.json.unassigned).toBe(1);
    expect(res.json.medianResolutionHours).toBe(48);
  });
});

describe('concurrent changes', () => {
  it('does not let a reassignment undo a status change made at the same moment', async () => {
    const ids = await requestIds(ctx.db);
    const maya = await loginAs(ctx.app, 'maya');
    const tom = await loginAs(ctx.app, 'tom');
    const staff = await api(ctx.app).get('/v1/staff', maya.accessToken);
    const priya = staff.json.find((s: { name: string }) => s.name === 'Priya Nair');
    const [resolve, reassign] = await Promise.all([
      api(ctx.app).post(
        `/v1/requests/${ids[1001]}/transitions`,
        { to: 'resolved' },
        tom.accessToken,
      ),
      api(ctx.app).post(
        `/v1/requests/${ids[1001]}/assign`,
        { assigneeId: priya.id },
        maya.accessToken,
      ),
    ]);
    const final = await api(ctx.app).get(`/v1/requests/${ids[1001]}`, maya.accessToken);
    // Whichever ran second either applied on top of the first or was refused; nothing is lost.
    if (resolve.status === 200) expect(final.json.status).toBe('resolved');
    expect([200, 409]).toContain(reassign.status);
    const statusEvents = final.json.events.filter(
      (e: { type: string }) => e.type === 'status_changed',
    );
    expect(statusEvents.at(-1).data.to).toBe(final.json.status);
  });
});
