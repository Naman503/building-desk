import { describe, expect, it } from 'vitest';
import { api, loginAs, setupTestApp } from './helpers';

const ctx = setupTestApp();

describe('tenant onboarding', () => {
  it('lets a manager invite a tenant who then signs up with the code', async () => {
    const maya = await loginAs(ctx.app, 'maya');
    const units = await api(ctx.app).get('/v1/units', maya.accessToken);
    expect(units.status).toBe(200);
    expect(
      units.json.every((u: { building: { name: string } }) => u.building.name === 'Maple Court'),
    ).toBe(true);
    const free = units.json.find((u: { label: string }) => u.label === '1B');
    expect(free.tenant).toBeNull();

    const invite = await api(ctx.app).post(
      '/v1/invites',
      { unitId: free.id, name: 'Zoe Park', email: 'zoe@example.com' },
      maya.accessToken,
    );
    expect(invite.status).toBe(201);
    expect(invite.json.code).toMatch(/^[A-Z2-9]{8}$/);
    expect(invite.headers.get('cache-control')).toBe('no-store');

    const accepted = await api(ctx.app).post('/v1/auth/invites/accept', {
      client: 'mobile',
      code: invite.json.code.toLowerCase(),
      email: 'zoe@example.com',
      password: 'zoe likes 2 plants',
    });
    expect(accepted.status).toBe(200);
    expect(accepted.json.user.unit.label).toBe('1B');

    const list = await api(ctx.app).get('/v1/invites', maya.accessToken);
    expect(list.json.find((i: { email: string }) => i.email === 'zoe@example.com').status).toBe(
      'used',
    );
    expect(list.json[0].code).toBeUndefined();
  });

  it('refuses invites to occupied units and to other buildings', async () => {
    const maya = await loginAs(ctx.app, 'maya');
    const omar = await loginAs(ctx.app, 'omar');
    const units = await api(ctx.app).get('/v1/units', maya.accessToken);
    const occupied = units.json.find((u: { label: string }) => u.label === '2A');
    const res = await api(ctx.app).post(
      '/v1/invites',
      { unitId: occupied.id, name: 'X', email: 'x@example.com' },
      maya.accessToken,
    );
    expect(res.status).toBe(409);

    const free = units.json.find((u: { label: string }) => u.label === '1B');
    const cross = await api(ctx.app).post(
      '/v1/invites',
      { unitId: free.id, name: 'X', email: 'x@example.com' },
      omar.accessToken,
    );
    expect(cross.status).toBe(404);
  });

  it('revoked invites cannot be used', async () => {
    const maya = await loginAs(ctx.app, 'maya');
    const units = await api(ctx.app).get('/v1/units', maya.accessToken);
    const free = units.json.find((u: { label: string }) => u.label === '3A');
    const invite = await api(ctx.app).post(
      '/v1/invites',
      { unitId: free.id, name: 'Y', email: 'y@example.com' },
      maya.accessToken,
    );
    expect(
      (await api(ctx.app).delete(`/v1/invites/${invite.json.id}`, maya.accessToken)).status,
    ).toBe(204);
    const accepted = await api(ctx.app).post('/v1/auth/invites/accept', {
      client: 'mobile',
      code: invite.json.code,
      email: 'y@example.com',
      password: 'some good password 9',
    });
    expect(accepted.status).toBe(400);
  });

  it('deactivating a tenant ends their sessions immediately', async () => {
    const maya = await loginAs(ctx.app, 'maya');
    const ana = await loginAs(ctx.app, 'ana');
    const res = await api(ctx.app).post(
      `/v1/tenants/${ana.user.id}/deactivate`,
      undefined,
      maya.accessToken,
    );
    expect(res.status).toBe(204);
    expect((await api(ctx.app).get('/v1/requests', ana.accessToken)).status).toBe(401);
    expect(
      (await api(ctx.app).post('/v1/auth/refresh', { refreshToken: ana.refreshToken })).status,
    ).toBe(401);
  });
});

describe('invite races', () => {
  it('never puts two tenants in one unit', async () => {
    const maya = await loginAs(ctx.app, 'maya');
    const units = await api(ctx.app).get('/v1/units', maya.accessToken);
    const free = units.json.find((u: { label: string }) => u.label === '3A');
    const invite = await api(ctx.app).post(
      '/v1/invites',
      { unitId: free.id, name: 'A', email: 'a@example.com' },
      maya.accessToken,
    );
    // A second invite for the same unit replaces the first.
    const second = await api(ctx.app).post(
      '/v1/invites',
      { unitId: free.id, name: 'B', email: 'b@example.com' },
      maya.accessToken,
    );
    const first = await api(ctx.app).post('/v1/auth/invites/accept', {
      client: 'mobile',
      code: invite.json.code,
      email: 'a@example.com',
      password: 'a good password 1',
    });
    expect(first.status).toBe(400);
    const ok = await api(ctx.app).post('/v1/auth/invites/accept', {
      client: 'mobile',
      code: second.json.code,
      email: 'b@example.com',
      password: 'a good password 1',
    });
    expect(ok.status).toBe(200);
  });

  it('answers concurrent accepts of one code with one success and no server error', async () => {
    const maya = await loginAs(ctx.app, 'maya');
    const units = await api(ctx.app).get('/v1/units', maya.accessToken);
    const free = units.json.find((u: { label: string }) => u.label === '3A');
    const invite = await api(ctx.app).post(
      '/v1/invites',
      { unitId: free.id, name: 'C', email: 'c@example.com' },
      maya.accessToken,
    );
    const results = await Promise.all(
      Array.from({ length: 4 }, () =>
        api(ctx.app).post('/v1/auth/invites/accept', {
          client: 'mobile',
          code: invite.json.code,
          email: 'c@example.com',
          password: 'a good password 1',
        }),
      ),
    );
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    expect(results.every((r) => r.status < 500)).toBe(true);
  });
});
