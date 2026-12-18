import { randomUUID } from 'node:crypto';
import { CATEGORIES } from '@building-desk/shared';
import { describe, expect, it } from 'vitest';
import { DEMO_USERS, type DemoUserKey } from '../src/db/seed-data';
import { api, loginAs, requestIds, setupTestApp } from './helpers';

const ctx = setupTestApp();
const token = async (who: DemoUserKey) => (await loginAs(ctx.app, who)).accessToken;
const everyone = Object.keys(DEMO_USERS) as DemoUserKey[];

type Person = {
  id: string;
  name: string;
  email: string;
  role: string;
  status: string;
  buildings: string[];
  unit: string | null;
  lastSeenAt: string | null;
  requests: { total: number; open: number };
  lockedReason: string | null;
  buildingIds: string[];
};

async function person(name: string, t: string) {
  const res = await api(ctx.app).get(`/v1/admin/people?q=${encodeURIComponent(name)}`, t);
  const found = (res.json.items as Person[]).find((p) => p.name === name);
  if (!found) throw new Error(`No person ${name}`);
  return found;
}

describe('admin console access', () => {
  it('is for admins only, on every console route', async () => {
    const paths = [
      '/v1/admin/overview',
      '/v1/admin/buildings',
      '/v1/admin/people',
      '/v1/admin/activity',
      '/v1/admin/invites',
      '/v1/admin/units',
      '/v1/admin/preferences',
    ];
    const tokens = Object.fromEntries(
      await Promise.all(everyone.map(async (who) => [who, await token(who)] as const)),
    ) as Record<DemoUserKey, string>;
    for (const path of paths) {
      expect((await api(ctx.app).get(path)).status, `${path} signed out`).toBe(401);
      for (const who of everyone) {
        const status = (await api(ctx.app).get(path, tokens[who])).status;
        expect(status, `${path} as ${who}`).toBe(who === 'asha' ? 200 : 403);
      }
    }
    const someone = randomUUID();
    for (const who of everyone.filter((w) => w !== 'asha')) {
      const res = await api(ctx.app).put(
        `/v1/admin/people/${someone}/access`,
        { status: 'disabled' },
        tokens[who],
      );
      expect(res.status, who).toBe(403);
      const writes = [
        api(ctx.app).put(
          `/v1/admin/people/${someone}/buildings`,
          { buildingIds: [someone] },
          tokens[who],
        ),
        api(ctx.app).post(
          '/v1/admin/invites',
          { role: 'admin', name: 'X', email: 'x@example.com' },
          tokens[who],
        ),
        api(ctx.app).delete(`/v1/admin/invites/${someone}`, tokens[who]),
        api(ctx.app).put('/v1/admin/preferences', { defaultBuildingId: null }, tokens[who]),
      ];
      for (const w of await Promise.all(writes)) expect(w.status, who).toBe(403);
    }
  });

  it('lets the admin read every building but change no request', async () => {
    const t = await token('asha');
    const ids = await requestIds(ctx.db);
    const list = await api(ctx.app).get('/v1/requests?limit=50', t);
    const refs = (list.json.items as { ref: string }[]).map((r) => r.ref);
    // Requests from both Maple Court and Harbour View.
    expect(refs).toEqual(expect.arrayContaining(['BD-1001', 'BD-1005']));
    const detail = await api(ctx.app).get(`/v1/requests/${ids[1003]}`, t);
    expect(detail.status).toBe(200);
    expect(detail.json.canAssign).toBe(false);
    expect(detail.json.canEdit).toBe(false);
    expect(detail.json.allowedTransitions).toEqual([]);
    expect((await api(ctx.app).get('/v1/dashboard', t)).status).toBe(200);
    expect((await api(ctx.app).get('/v1/stats', t)).status).toBe(200);

    const writes = [
      api(ctx.app).post(`/v1/requests/${ids[1003]}/comments`, { body: 'Hello there' }, t),
      api(ctx.app).post(`/v1/requests/${ids[1003]}/transitions`, { to: 'cancelled' }, t),
      api(ctx.app).post(`/v1/requests/${ids[1003]}/assign`, { assigneeId: randomUUID() }, t),
      api(ctx.app).patch(`/v1/requests/${ids[1003]}`, { urgency: 'high' }, t),
    ];
    for (const res of await Promise.all(writes)) expect(res.status).toBe(403);
    // Managers' own pages stay theirs.
    for (const path of ['/v1/staff', '/v1/invites', '/v1/units']) {
      expect((await api(ctx.app).get(path, t)).status, path).toBe(403);
    }
  });

  it('gets live updates from every building', async () => {
    const { canSee } = await import('../src/realtime/hub');
    const id = randomUUID();
    const admin = {
      id,
      role: 'admin' as const,
      name: 'Admin',
      email: 'admin@example.com',
      unit: null,
      buildingIds: [],
    };
    const change = {
      eventId: id,
      requestId: id,
      type: 'status_changed',
      visibility: 'staff' as const,
      buildingId: id,
      tenantId: id,
      assigneeId: null,
    };
    expect(canSee(admin, change)).toBe(true);
  });
});

describe('admin overview', () => {
  it('counts people and requests, and narrows to one building', async () => {
    const t = await token('asha');
    const all = (await api(ctx.app).get('/v1/admin/overview', t)).json;
    expect(all.people).toMatchObject({ tenants: 3, technicians: 3, managers: 2, admins: 1 });
    // Seeded: 1001 in progress, 1003 open, 1004 assigned, 1005 open; 1002 resolved.
    expect(all.requests.open).toBe(4);
    expect(all.weekly).toHaveLength(12);
    expect(all.byCategory).toHaveLength(CATEGORIES.length);
    const backlog = Object.values(all.backlogAge as Record<string, number>);
    expect(backlog.reduce((a, b) => a + b, 0)).toBe(4);

    const buildings = (await api(ctx.app).get('/v1/admin/buildings', t)).json as {
      id: string;
      name: string;
    }[];
    const harbour = buildings.find((b) => b.name === 'Harbour View');
    const one = (await api(ctx.app).get(`/v1/admin/overview?buildingId=${harbour?.id}`, t)).json;
    expect(one.requests.open).toBe(1);
    expect(one.buildings.map((b: { name: string }) => b.name)).toEqual(['Harbour View']);
    expect((await api(ctx.app).get('/v1/admin/overview?buildingId=nope', t)).status).toBe(400);
  });

  it('measures first response from the first thing staff did', async () => {
    const t = await token('asha');
    const before = (await api(ctx.app).get('/v1/admin/overview', t)).json.response;
    expect(before.firstResponseHours).not.toBeNull();
    expect(before.answeredWithinDay).toBeGreaterThanOrEqual(0);
    expect(before.answeredWithinDay).toBeLessThanOrEqual(1);
  });
});

describe('people', () => {
  it('lists everyone with counts, filters and search', async () => {
    const t = await token('asha');
    const page = (await api(ctx.app).get('/v1/admin/people', t)).json;
    expect(page.counts).toEqual({ all: 9, tenant: 3, technician: 3, manager: 2, admin: 1 });
    expect(page.items).toHaveLength(9);
    // Admins first, then managers, technicians, tenants.
    expect(page.items[0].role).toBe('admin');

    const tenants = (await api(ctx.app).get('/v1/admin/people?role=tenant', t)).json;
    expect(tenants.total).toBe(3);
    expect(tenants.items.every((p: Person) => p.role === 'tenant')).toBe(true);

    await loginAs(ctx.app, 'ana');
    const ana = await person('Ana Silva', t);
    expect(ana).toMatchObject({ buildings: ['Maple Court'], unit: '2A', role: 'tenant' });
    expect(ana.requests.total).toBeGreaterThanOrEqual(2);
    expect(ana.lastSeenAt).not.toBeNull();

    const tom = await person('Tom Okafor', t);
    expect(tom.requests.open).toBeGreaterThanOrEqual(2);

    // Wildcards in the search are plain text.
    const none = (await api(ctx.app).get('/v1/admin/people?q=%25', t)).json;
    expect(none.items).toEqual([]);
  });

  it('suspends and restores an account, signing the person out at once', async () => {
    const t = await token('asha');
    const ben = await person('Ben Carter', t);
    const bensSession = await loginAs(ctx.app, 'ben');

    const suspended = await api(ctx.app).put(
      `/v1/admin/people/${ben.id}/access`,
      { status: 'disabled' },
      t,
    );
    expect(suspended.status).toBe(200);
    expect(suspended.json.status).toBe('disabled');
    expect((await api(ctx.app).get('/v1/requests', bensSession.accessToken)).status).toBe(401);
    const refresh = await api(ctx.app).post('/v1/auth/refresh', {
      refreshToken: bensSession.refreshToken,
    });
    expect(refresh.status).toBe(401);
    await expect(loginAs(ctx.app, 'ben')).rejects.toThrow();
    const suspendedOnly = (await api(ctx.app).get('/v1/admin/people?status=disabled', t)).json;
    expect(suspendedOnly.items.map((p: Person) => p.name)).toEqual(['Ben Carter']);

    const restored = await api(ctx.app).put(
      `/v1/admin/people/${ben.id}/access`,
      { status: 'active' },
      t,
    );
    expect(restored.json.status).toBe('active');
    await expect(loginAs(ctx.app, 'ben')).resolves.toBeTruthy();

    const log = (await api(ctx.app).get('/v1/admin/activity?kind=accounts', t)).json.items;
    expect(log.slice(0, 2).map((i: { action: string }) => i.action)).toEqual([
      'account_restored',
      'account_suspended',
    ]);
    expect(log[0]).toMatchObject({ subject: 'Ben Carter', actor: { name: 'Asha Rao' } });
  });

  it('never lets an admin lock out themselves or another admin', async () => {
    const t = await token('asha');
    const me = await person('Asha Rao', t);
    expect(me.lockedReason).toMatch(/your own/);
    const res = await api(ctx.app).put(
      `/v1/admin/people/${me.id}/access`,
      { status: 'disabled' },
      t,
    );
    expect(res.status).toBe(403);
    expect(
      (await api(ctx.app).put(`/v1/admin/people/${randomUUID()}/access`, { status: 'disabled' }, t))
        .status,
    ).toBe(404);
    expect(
      (await api(ctx.app).put(`/v1/admin/people/${me.id}/access`, { status: 'gone' }, t)).status,
    ).toBe(400);
  });

  it('will not restore a tenant who moved out, and counts them apart from suspensions', async () => {
    const t = await token('asha');
    const before = (await api(ctx.app).get('/v1/admin/overview', t)).json.people.suspended;
    const carla = await person('Carla Diaz', t);
    const ended = await api(ctx.app).post(
      `/v1/tenants/${carla.id}/deactivate`,
      undefined,
      await token('omar'),
    );
    expect(ended.status).toBe(204);

    const now = await person('Carla Diaz', t);
    expect(now).toMatchObject({ status: 'disabled', movedOut: true, buildings: [], unit: null });
    expect(now.lockedReason).toMatch(/tenancy has ended/);
    const res = await api(ctx.app).put(
      `/v1/admin/people/${carla.id}/access`,
      { status: 'active' },
      t,
    );
    expect(res.status).toBe(403);
    expect((await api(ctx.app).get('/v1/admin/overview', t)).json.people.suspended).toBe(before);
  });
});

describe('activity', () => {
  it('mixes request, account and settings changes without message text', async () => {
    const t = await token('asha');
    const ids = await requestIds(ctx.db);
    await api(ctx.app).post(
      `/v1/requests/${ids[1003]}/comments`,
      { body: 'Secret door code 4321', internal: true },
      await token('maya'),
    );
    await api(ctx.app).put(
      '/v1/admin/ai',
      {
        provider: null,
        model: 'claude-haiku-5-5',
        features: { triage: true, duplicates: true, helpers: true },
      },
      t,
    );

    const all = await api(ctx.app).get('/v1/admin/activity', t);
    expect(JSON.stringify(all.json)).not.toContain('4321');
    const comment = all.json.items.find((i: { action: string }) => i.action === 'comment');
    expect(comment).toMatchObject({
      kind: 'requests',
      internal: true,
      request: { ref: 'BD-1003' },
    });

    const settings = (await api(ctx.app).get('/v1/admin/activity?kind=settings', t)).json.items;
    expect(settings[0]).toMatchObject({ action: 'ai_settings_changed', detail: 'off' });
  });

  it('pages through everything once', async () => {
    const t = await token('asha');
    const seen: string[] = [];
    let before: string | null = null;
    do {
      const query: string = before ? `?before=${encodeURIComponent(before)}` : '';
      const page = (await api(ctx.app).get(`/v1/admin/activity${query}`, t)).json;
      seen.push(...page.items.map((i: { id: string }) => i.id));
      before = page.nextBefore;
    } while (before);
    expect(new Set(seen).size).toBe(seen.length);
    expect(seen.length).toBeGreaterThan(10);
    expect((await api(ctx.app).get('/v1/admin/activity?before=junk', t)).status).toBe(400);
    for (const before of [
      `1|${'a'.repeat(36)}`,
      '2026-13-45 99:99:99+00|00000000-0000-4000-8000-000000000000',
    ]) {
      const res = await api(ctx.app).get(
        `/v1/admin/activity?before=${encodeURIComponent(before)}`,
        t,
      );
      expect(res.status, before).toBe(400);
    }
  });

  it('records invites and move-outs made by managers', async () => {
    const maya = await token('maya');
    const units = (await api(ctx.app).get('/v1/units', maya)).json as {
      id: string;
      tenant: unknown;
    }[];
    const free = units.find((u) => !u.tenant);
    const invite = await api(ctx.app).post(
      '/v1/invites',
      { unitId: free?.id, name: 'Nina Park', email: 'nina.park@example.com' },
      maya,
    );
    expect(invite.status).toBe(201);
    const log = (await api(ctx.app).get('/v1/admin/activity?kind=accounts', await token('asha')))
      .json.items;
    expect(log[0]).toMatchObject({
      action: 'tenant_invited',
      subject: 'Nina Park',
      actor: { name: 'Maya Fernandes', role: 'manager' },
    });
    expect(JSON.stringify(log[0])).not.toContain(invite.json.code);
  });
});

describe('adding people', () => {
  type Building = { id: string; name: string };
  const buildingsAs = async (t: string) =>
    (await api(ctx.app).get('/v1/admin/buildings', t)).json as Building[];

  it('invites a technician to buildings; they join in the portal and see that work', async () => {
    const t = await token('asha');
    const [harbour] = (await buildingsAs(t)).filter((b) => b.name === 'Harbour View');
    if (!harbour) throw new Error('no Harbour View');
    const created = await api(ctx.app).post(
      '/v1/admin/invites',
      {
        role: 'technician',
        name: 'Nia Brooks',
        email: 'Nia@Example.com',
        buildingIds: [harbour.id],
      },
      t,
    );
    expect(created.status).toBe(201);
    expect(created.json).toMatchObject({
      role: 'technician',
      place: 'Harbour View',
      status: 'pending',
      invitedBy: 'Asha Rao',
    });
    const code = created.json.code as string;
    const listed = (await api(ctx.app).get('/v1/admin/invites', t)).json as {
      id: string;
      code?: string;
    }[];
    expect(listed[0]?.id).toBe(created.json.id);
    expect(JSON.stringify(listed)).not.toContain(code);

    const body = { code, email: 'nia@example.com', password: 'a strong passphrase 1' };
    const inApp = await api(ctx.app).post('/v1/auth/invites/accept', { ...body, client: 'mobile' });
    expect(inApp.status).toBe(400);
    expect(inApp.json.code).toBe('use_portal');
    const joined = await api(ctx.app).post('/v1/auth/invites/accept', { ...body, client: 'web' });
    expect(joined.status).toBe(200);
    expect(joined.json.user.role).toBe('technician');

    const nia = await person('Nia Brooks', t);
    expect(nia).toMatchObject({ role: 'technician', buildings: ['Harbour View'] });
    expect(nia.buildingIds).toEqual([harbour.id]);
    const again = await api(ctx.app).post('/v1/auth/invites/accept', { ...body, client: 'web' });
    expect(again.status).toBe(400);
  });

  it('keeps a manager from replacing an invite an admin sent', async () => {
    const admin = await token('asha');
    const maya = await token('maya');
    const email = 'rui.costa@example.com';
    const sent = await api(ctx.app).post(
      '/v1/admin/invites',
      { role: 'admin', name: 'Rui Costa', email },
      admin,
    );
    expect(sent.status).toBe(201);
    const units = (await api(ctx.app).get('/v1/units', maya)).json as {
      id: string;
      tenant: unknown;
      pendingInvite: unknown;
    }[];
    const free = units.find((u) => !u.tenant && !u.pendingInvite);
    if (!free) throw new Error('need a free unit');
    const byManager = await api(ctx.app).post(
      '/v1/invites',
      { unitId: free.id, name: 'Rui Costa', email },
      maya,
    );
    expect(byManager.status).toBe(409);
    expect(byManager.json.code).toBe('invite_pending');
    const listed = (await api(ctx.app).get('/v1/admin/invites', admin)).json as {
      id: string;
      status: string;
    }[];
    expect(listed.find((i) => i.id === sent.json.id)?.status).toBe('pending');
  });

  it('invites a tenant to an empty unit anywhere, used only in the app', async () => {
    const t = await token('asha');
    const units = (await api(ctx.app).get('/v1/admin/units', t)).json as {
      id: string;
      label: string;
      building: { name: string };
      tenant: unknown;
    }[];
    expect(new Set(units.map((u) => u.building.name))).toEqual(
      new Set(['Maple Court', 'Harbour View']),
    );
    const taken = units.find((u) => u.tenant);
    const free = units.find((u) => !u.tenant);
    if (!taken || !free) throw new Error('need a taken and a free unit');
    const base = { role: 'tenant', name: 'Sam Lee', email: 'sam@example.com' };
    expect(
      (await api(ctx.app).post('/v1/admin/invites', { ...base, unitId: taken.id }, t)).status,
    ).toBe(409);
    const created = await api(ctx.app).post('/v1/admin/invites', { ...base, unitId: free.id }, t);
    expect(created.status).toBe(201);
    expect(created.json.place).toBe(`${free.building.name}, unit ${free.label}`);
    const body = {
      code: created.json.code,
      email: 'sam@example.com',
      password: 'a strong passphrase 1',
    };
    const inPortal = await api(ctx.app).post('/v1/auth/invites/accept', { ...body, client: 'web' });
    expect(inPortal.json.code).toBe('use_app');
    const joined = await api(ctx.app).post('/v1/auth/invites/accept', {
      ...body,
      client: 'mobile',
    });
    expect(joined.json.user.role).toBe('tenant');
  });

  it('invites another admin, refuses bad input, and cancels a pending invite', async () => {
    const t = await token('asha');
    const bad = [
      { role: 'technician', name: 'A', email: 'a@example.com', buildingIds: [] },
      { role: 'technician', name: 'A', email: 'a@example.com', buildingIds: [randomUUID()] },
      { role: 'tenant', name: 'A', email: 'a@example.com' },
      { role: 'owner', name: 'A', email: 'a@example.com' },
      { role: 'admin', name: 'A', email: 'not-an-email' },
    ];
    for (const b of bad) {
      expect((await api(ctx.app).post('/v1/admin/invites', b, t)).status, JSON.stringify(b)).toBe(
        400,
      );
    }
    expect(
      (
        await api(ctx.app).post(
          '/v1/admin/invites',
          { role: 'admin', name: 'Dup', email: DEMO_USERS.maya.email },
          t,
        )
      ).status,
    ).toBe(409);

    const created = await api(ctx.app).post(
      '/v1/admin/invites',
      { role: 'admin', name: 'Rui Costa', email: 'rui@example.com' },
      t,
    );
    expect(created.json.place).toBe('Whole organisation');
    expect((await api(ctx.app).delete(`/v1/admin/invites/${created.json.id}`, t)).status).toBe(204);
    const used = await api(ctx.app).post('/v1/auth/invites/accept', {
      code: created.json.code,
      email: 'rui@example.com',
      password: 'a strong passphrase 1',
    });
    expect(used.status).toBe(400);
    expect((await api(ctx.app).delete(`/v1/admin/invites/${randomUUID()}`, t)).status).toBe(404);

    const activity = (await api(ctx.app).get('/v1/admin/activity?kind=accounts', t)).json.items as {
      action: string;
      subject: string | null;
    }[];
    expect(activity.slice(0, 2).map((a) => a.action)).toEqual(['invite_revoked', 'staff_invited']);
    expect(JSON.stringify(activity)).not.toContain(created.json.code);
  });

  it('moves staff between buildings, only staff, and audits it', async () => {
    const t = await token('asha');
    const all = await buildingsAs(t);
    const leo = await person('Leo Martins', t);
    const res = await api(ctx.app).put(
      `/v1/admin/people/${leo.id}/buildings`,
      { buildingIds: all.map((b) => b.id) },
      t,
    );
    expect(res.status).toBe(200);
    expect(res.json.buildings).toEqual(['Harbour View', 'Maple Court']);
    const ana = await person('Ana Silva', t);
    expect(
      (
        await api(ctx.app).put(
          `/v1/admin/people/${ana.id}/buildings`,
          { buildingIds: [all[0]?.id] },
          t,
        )
      ).status,
    ).toBe(409);
    expect(
      (await api(ctx.app).put(`/v1/admin/people/${leo.id}/buildings`, { buildingIds: [] }, t))
        .status,
    ).toBe(400);
    const latest = (await api(ctx.app).get('/v1/admin/activity?kind=accounts', t)).json.items[0];
    expect(latest).toMatchObject({
      action: 'staff_buildings_changed',
      subject: 'Leo Martins',
      detail: 'Harbour View, Maple Court',
    });
  });
});

describe('admin preferences', () => {
  it('opens the demo admin on Maple Court and remembers a change', async () => {
    const t = await token('asha');
    const all = (await api(ctx.app).get('/v1/admin/buildings', t)).json as {
      id: string;
      name: string;
    }[];
    const maple = all.find((b) => b.name === 'Maple Court');
    const harbour = all.find((b) => b.name === 'Harbour View');
    expect((await api(ctx.app).get('/v1/admin/preferences', t)).json).toEqual({
      defaultBuildingId: maple?.id,
    });
    const saved = await api(ctx.app).put(
      '/v1/admin/preferences',
      { defaultBuildingId: harbour?.id },
      t,
    );
    expect(saved.json).toEqual({ defaultBuildingId: harbour?.id });
    expect((await api(ctx.app).get('/v1/admin/preferences', t)).json).toEqual({
      defaultBuildingId: harbour?.id,
    });
    const everyBuilding = await api(ctx.app).put(
      '/v1/admin/preferences',
      { defaultBuildingId: null },
      t,
    );
    expect(everyBuilding.json).toEqual({ defaultBuildingId: null });
    expect(
      (await api(ctx.app).put('/v1/admin/preferences', { defaultBuildingId: randomUUID() }, t))
        .status,
    ).toBe(400);
  });

  it('buckets weeks in the time zone asked for', async () => {
    const t = await token('asha');
    const res = await api(ctx.app).get('/v1/admin/overview?tz=Asia%2FKolkata', t);
    expect(res.status).toBe(200);
    expect(res.json.weekly).toHaveLength(12);
    expect((await api(ctx.app).get('/v1/admin/overview?tz=Mars%2FBase', t)).status).toBe(400);
  });
});
