import { sql } from 'drizzle-orm';
import { SignJWT } from 'jose';
import { describe, expect, it } from 'vitest';
import { signAccessToken } from '../src/auth/tokens';
import { DEMO_INVITE, DEMO_PASSWORD, DEMO_USERS } from '../src/db/seed-data';
import { api, loginAs, setupTestApp, TEST_ORIGIN } from './helpers';

const ctx = setupTestApp();

describe('login', () => {
  it('returns tokens and the user for valid credentials', async () => {
    const res = await api(ctx.app).post('/v1/auth/login', {
      email: 'ANA.tenant@example.com ',
      password: DEMO_PASSWORD,
      client: 'mobile',
    });
    expect(res.status).toBe(200);
    expect(res.json.accessToken).toBeTypeOf('string');
    expect(res.json.refreshToken).toMatch(/^[0-9a-f-]{36}\./);
    expect(res.json.user).toMatchObject({
      role: 'tenant',
      unit: { label: '2A', buildingName: 'Maple Court' },
    });
    expect(res.json.user.passwordHash).toBeUndefined();
  });

  it('gives the same error for a wrong password and an unknown email', async () => {
    const wrong = await api(ctx.app).post('/v1/auth/login', {
      email: DEMO_USERS.ana.email,
      password: 'not-the-password',
    });
    const unknown = await api(ctx.app).post('/v1/auth/login', {
      email: 'nobody@example.com',
      password: 'not-the-password',
    });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.json.code).toBe('invalid_credentials');
    expect(unknown.json).toMatchObject({ code: wrong.json.code, title: wrong.json.title });
  });

  it('rejects malformed input with field errors', async () => {
    const res = await api(ctx.app).post('/v1/auth/login', { email: 'not-an-email' });
    expect(res.status).toBe(400);
    expect(res.headers.get('content-type')).toContain('application/problem+json');
    expect(res.json.code).toBe('validation_failed');
    expect(res.json.errors.map((e: { path: string }) => e.path)).toEqual(
      expect.arrayContaining(['email', 'password']),
    );
  });

  it('rate-limits repeated failures for one account', async () => {
    const attempt = () =>
      api(ctx.app).post('/v1/auth/login', { email: DEMO_USERS.ana.email, password: 'wrong-pass' });
    for (let i = 0; i < 10; i++) expect((await attempt()).status).toBe(401);
    const limited = await attempt();
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get('retry-after'))).toBeGreaterThan(0);
  });

  it('sets an httpOnly, SameSite=Strict cookie for the web client and no token in the body', async () => {
    const res = await api(ctx.app).post('/v1/auth/login', {
      email: DEMO_USERS.maya.email,
      password: DEMO_PASSWORD,
    });
    expect(res.status).toBe(200);
    expect(res.json.refreshToken).toBeUndefined();
    const cookie = res.headers.get('set-cookie') ?? '';
    expect(cookie).toContain('bd_refresh=');
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Strict');
    expect(cookie).toContain('Path=/v1/auth');
  });
});

describe('access tokens', () => {
  it('protects /me', async () => {
    expect((await api(ctx.app).get('/v1/auth/me')).status).toBe(401);
    const { accessToken } = await loginAs(ctx.app, 'maya');
    const me = await api(ctx.app).get('/v1/auth/me', accessToken);
    expect(me.status).toBe(200);
    expect(me.json).toMatchObject({ role: 'manager', unit: null });
    expect(me.json.buildingIds).toHaveLength(1);
  });

  it('rejects tokens signed with another key, expired tokens and alg=none', async () => {
    const { user } = await loginAs(ctx.app, 'ana');
    const forged = await new SignJWT({ sid: crypto.randomUUID() })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(user.id)
      .setIssuer('building-desk-api')
      .setAudience('building-desk')
      .setExpirationTime('5m')
      .sign(new TextEncoder().encode('a-different-secret-that-is-32-chars-long!!'));
    expect((await api(ctx.app).get('/v1/auth/me', forged)).json.code).toBe('invalid_token');

    const expired = await new SignJWT({ sid: crypto.randomUUID() })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(user.id)
      .setIssuer('building-desk-api')
      .setAudience('building-desk')
      .setExpirationTime(Math.floor(Date.now() / 1000) - 60)
      .sign(new TextEncoder().encode(ctx.env.JWT_SECRET));
    expect((await api(ctx.app).get('/v1/auth/me', expired)).json.code).toBe('token_expired');

    const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    const payload = Buffer.from(
      JSON.stringify({ sub: user.id, sid: crypto.randomUUID() }),
    ).toString('base64url');
    expect((await api(ctx.app).get('/v1/auth/me', `${header}.${payload}.`)).status).toBe(401);
  });

  it('stops working as soon as the session is signed out', async () => {
    const { accessToken, refreshToken } = await loginAs(ctx.app, 'ana');
    expect((await api(ctx.app).post('/v1/auth/logout', { refreshToken })).status).toBe(204);
    const me = await api(ctx.app).get('/v1/auth/me', accessToken);
    expect(me.status).toBe(401);
    expect(me.json.code).toBe('session_ended');
  });

  it('stops working as soon as the account is disabled', async () => {
    const { accessToken, user } = await loginAs(ctx.app, 'ana');
    await ctx.db.execute(sql`update users set status = 'disabled' where id = ${user.id}`);
    const me = await api(ctx.app).get('/v1/auth/me', accessToken);
    expect(me.status).toBe(401);
    expect(me.json.code).toBe('session_ended');
  });

  it("refuses a token that names someone else's session", async () => {
    const ana = await loginAs(ctx.app, 'ana');
    const ben = await loginAs(ctx.app, 'ben');
    const sessionOf = async (userId: string) =>
      (
        await ctx.db.execute<{ family_id: string }>(
          sql`select family_id from refresh_tokens where user_id = ${userId} limit 1`,
        )
      ).rows[0]?.family_id ?? '';
    const own = await signAccessToken(ctx.env, ben.user.id, await sessionOf(ben.user.id));
    expect((await api(ctx.app).get('/v1/auth/me', own.token)).status).toBe(200);
    const mixed = await signAccessToken(ctx.env, ben.user.id, await sessionOf(ana.user.id));
    const res = await api(ctx.app).get('/v1/auth/me', mixed.token);
    expect(res.status).toBe(401);
    expect(res.json.code).toBe('session_ended');
  });

  it("loads each role's scope with the session: a tenant's unit, staff buildings", async () => {
    const tenant = await api(ctx.app).get(
      '/v1/auth/me',
      (await loginAs(ctx.app, 'ana')).accessToken,
    );
    expect(tenant.json).toMatchObject({ role: 'tenant', unit: { label: '2A' } });
    expect(tenant.json.buildingIds).toHaveLength(1);
    for (const who of ['maya', 'tom'] as const) {
      const staff = await api(ctx.app).get(
        '/v1/auth/me',
        (await loginAs(ctx.app, who)).accessToken,
      );
      expect(staff.json.unit, who).toBeNull();
      expect(staff.json.buildingIds.length, who).toBeGreaterThan(0);
    }
  });
});

describe('refresh token rotation', () => {
  it('issues a new pair and invalidates the old refresh token', async () => {
    const first = await loginAs(ctx.app, 'ana');
    const rotated = await api(ctx.app).post('/v1/auth/refresh', {
      refreshToken: first.refreshToken,
    });
    expect(rotated.status).toBe(200);
    expect(rotated.json.refreshToken).not.toBe(first.refreshToken);
    expect((await api(ctx.app).get('/v1/auth/me', rotated.json.accessToken)).status).toBe(200);
  });

  it('revokes the whole session when a rotated token is replayed', async () => {
    const first = await loginAs(ctx.app, 'ana');
    const second = await api(ctx.app).post('/v1/auth/refresh', {
      refreshToken: first.refreshToken,
    });

    // Later, an attacker replays the stolen, already-used token.
    await ctx.db.execute(sql`update refresh_tokens set rotated_at = now() - interval '1 minute'`);
    const replay = await api(ctx.app).post('/v1/auth/refresh', {
      refreshToken: first.refreshToken,
    });
    expect(replay.status).toBe(401);
    expect(replay.json.code).toBe('refresh_token_reused');

    // The legitimate holder's newer token is now dead too.
    const after = await api(ctx.app).post('/v1/auth/refresh', {
      refreshToken: second.json.refreshToken,
    });
    expect(after.status).toBe(401);
    expect((await api(ctx.app).get('/v1/auth/me', second.json.accessToken)).status).toBe(401);
  });

  it('rejects garbage and tampered tokens', async () => {
    const { refreshToken } = await loginAs(ctx.app, 'ana');
    const [id] = refreshToken.split('.');
    for (const bad of ['nope', `${id}.tampered`, `${crypto.randomUUID()}.x`]) {
      const res = await api(ctx.app).post('/v1/auth/refresh', { refreshToken: bad });
      expect(res.status).toBe(401);
    }
  });

  it('accepts the web cookie only from a trusted origin', async () => {
    const login = await api(ctx.app).post('/v1/auth/login', {
      email: DEMO_USERS.maya.email,
      password: DEMO_PASSWORD,
    });
    const cookie = (login.headers.get('set-cookie') ?? '').split(';')[0] ?? '';

    const evil = await api(ctx.app).post('/v1/auth/refresh', undefined, undefined, {
      cookie,
      origin: 'https://evil.example',
    });
    expect(evil.status).toBe(403);

    const ok = await api(ctx.app).post('/v1/auth/refresh', undefined, undefined, {
      cookie,
      origin: TEST_ORIGIN,
    });
    expect(ok.status).toBe(200);
    expect(ok.headers.get('set-cookie')).toContain('bd_refresh=');
  });
});

describe('invites', () => {
  const accept = (body: Record<string, unknown>) =>
    api(ctx.app).post('/v1/auth/invites/accept', {
      code: DEMO_INVITE.code,
      email: DEMO_INVITE.email,
      password: 'a strong passphrase 1',
      client: 'mobile',
      ...body,
    });

  it('creates a tenant in the invited unit and signs them in', async () => {
    const res = await accept({});
    expect(res.status).toBe(200);
    expect(res.json.user).toMatchObject({
      role: 'tenant',
      name: 'Noah Bennett',
      unit: { label: '1A' },
    });
    expect(res.json.refreshToken).toBeTypeOf('string');
  });

  it('can be used only once', async () => {
    expect((await accept({})).status).toBe(200);
    const again = await accept({});
    expect(again.status).toBe(400);
    expect(again.json.code).toBe('invalid_invite');
  });

  it('requires the invited email, not just the code', async () => {
    const res = await accept({ email: 'someone.else@example.com' });
    expect(res.status).toBe(400);
    expect(res.json.code).toBe('invalid_invite');
  });

  it('enforces the password policy', async () => {
    const res = await accept({ password: 'short' });
    expect(res.status).toBe(400);
    expect(res.json.errors[0].path).toBe('password');
  });
});

describe('session edge cases', () => {
  it('treats two refreshes of the same token moments apart as a race, not theft', async () => {
    const { refreshToken } = await loginAs(ctx.app, 'ana');
    const [a, b] = await Promise.all([
      api(ctx.app).post('/v1/auth/refresh', { refreshToken }),
      api(ctx.app).post('/v1/auth/refresh', { refreshToken }),
    ]);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect((await api(ctx.app).get('/v1/auth/me', b.json.accessToken)).status).toBe(200);
  });

  it('keeps the original expiry when rotating, so sessions cannot live forever', async () => {
    const { refreshToken } = await loginAs(ctx.app, 'ana');
    await ctx.db.execute(sql`update refresh_tokens set expires_at = now() + interval '1 second'`);
    const rotated = await api(ctx.app).post('/v1/auth/refresh', { refreshToken });
    const rows = await ctx.db.execute(
      sql`select max(expires_at) < now() + interval '1 minute' as capped from refresh_tokens`,
    );
    expect(rotated.status).toBe(200);
    expect(rows.rows[0]?.capped).toBe(true);
  });
});
