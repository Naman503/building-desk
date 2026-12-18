import {
  acceptInviteBodySchema,
  loginBodySchema,
  tokenResponseSchema,
  userSchema,
} from '@building-desk/shared';
import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import { and, eq, gt, inArray, isNull } from 'drizzle-orm';
import type { Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { z } from 'zod';
import { requireAuth } from '../auth/middleware';
import {
  type Client,
  issueRefreshToken,
  revokeFamily,
  rotateRefreshToken,
  signAccessToken,
} from '../auth/tokens';
import { loadAuthUser, toPublicUser } from '../auth/users';
import { buildings, invites, refreshTokens, staffBuildings, tenancies, users } from '../db/schema';
import {
  getDummyPasswordHash,
  hashPassword,
  safeEqual,
  sha256,
  verifyPassword,
} from '../lib/crypto';
import { clientIp } from '../lib/ip';
import { HttpError, problemResponses, unauthorized } from '../lib/problem';
import { RateLimiter, rateLimit } from '../lib/rate-limit';
import type { AppEnv, Deps } from '../types';

const REFRESH_COOKIE = 'bd_refresh';
const COOKIE_PATH = '/v1/auth';

const clientField = z
  .enum(['web', 'mobile'])
  .default('web')
  .describe('"mobile" returns the refresh token in the body; "web" sets an httpOnly cookie');

const loginRoute = createRoute({
  method: 'post',
  path: '/login',
  tags: ['Auth'],
  summary: 'Sign in with email and password',
  request: {
    body: {
      required: true,
      content: { 'application/json': { schema: loginBodySchema.extend({ client: clientField }) } },
    },
  },
  responses: {
    200: {
      description: 'Signed in',
      content: { 'application/json': { schema: tokenResponseSchema } },
    },
    ...problemResponses(400, 401, 429),
  },
});

const refreshRoute = createRoute({
  method: 'post',
  path: '/refresh',
  tags: ['Auth'],
  summary: 'Exchange a refresh token for new tokens (rotation)',
  description:
    'Mobile sends the refresh token in the body. The web portal sends the httpOnly cookie. ' +
    'Reusing a rotated token ends every session in its family.',
  request: {
    body: {
      required: false,
      content: {
        'application/json': { schema: z.object({ refreshToken: z.string().max(200).optional() }) },
      },
    },
  },
  responses: {
    200: {
      description: 'New tokens',
      content: { 'application/json': { schema: tokenResponseSchema } },
    },
    ...problemResponses(401, 403),
  },
});

const logoutRoute = createRoute({
  method: 'post',
  path: '/logout',
  tags: ['Auth'],
  summary: 'End this session',
  request: {
    body: {
      required: false,
      content: {
        'application/json': { schema: z.object({ refreshToken: z.string().max(200).optional() }) },
      },
    },
  },
  responses: { 204: { description: 'Signed out' } },
});

const meRoute = createRoute({
  method: 'get',
  path: '/me',
  tags: ['Auth'],
  summary: 'The signed-in user',
  security: [{ bearerAuth: [] }],
  middleware: [requireAuth],
  responses: {
    200: { description: 'Current user', content: { 'application/json': { schema: userSchema } } },
    ...problemResponses(401),
  },
});

const acceptInviteRoute = createRoute({
  method: 'post',
  path: '/invites/accept',
  tags: ['Auth'],
  summary: 'Create an account from an invite code and sign in',
  description:
    'Tenant invites are used in the mobile app; staff and admin invites in the web portal.',
  request: {
    body: {
      required: true,
      content: {
        'application/json': { schema: acceptInviteBodySchema.extend({ client: clientField }) },
      },
    },
  },
  responses: {
    200: {
      description: 'Account created and signed in',
      content: { 'application/json': { schema: tokenResponseSchema } },
    },
    ...problemResponses(400, 409, 429),
  },
});

export function authRoutes() {
  const app = new OpenAPIHono<AppEnv>();

  // Every 15 minutes: 10 attempts per email from one IP, 20 per email from anywhere
  // (stops guessing one password from many IPs) and 30 per IP (stops spraying many emails).
  const perAccount = new RateLimiter('login-account', 10, 15 * 60_000);
  const perEmail = new RateLimiter('login-email', 20, 15 * 60_000);
  const perIp = new RateLimiter('login-ip', 30, 15 * 60_000);
  const invitesPerIp = new RateLimiter('invite-ip', 10, 15 * 60_000);

  app.use(
    '/login',
    rateLimit(perIp, (c) => `ip:${clientIp(c)}`),
  );
  app.use(
    '/invites/accept',
    rateLimit(invitesPerIp, (c) => `ip:${clientIp(c)}`),
  );

  app.openapi(loginRoute, async (c) => {
    const { email, password, client } = c.req.valid('json');
    const { db } = c.get('deps');

    const accountKey = `acct:${clientIp(c)}:${email}`;
    const retryAfter =
      (await perAccount.hit(c, accountKey)) ?? (await perEmail.hit(c, `email:${email}`));
    if (retryAfter !== null) {
      c.header('Retry-After', String(retryAfter));
      throw new HttpError(429, 'rate_limited', 'Too many attempts. Try again in a moment.');
    }

    const user = await db.query.users.findFirst({
      columns: { id: true, passwordHash: true, status: true },
      where: eq(users.email, email),
    });
    // Verify even when the user is unknown, so timing does not reveal which emails exist.
    const ok = await verifyPassword(user?.passwordHash ?? (await getDummyPasswordHash()), password);
    if (!user || !ok || user.status !== 'active') {
      c.get('deps').logger.info({ event: 'login_failed', requestId: c.get('requestId') });
      throw unauthorized('invalid_credentials', 'Email or password is incorrect');
    }

    await perAccount.reset(c, accountKey);
    return c.json(await startSession(c, user.id, client), 200);
  });

  app.openapi(refreshRoute, async (c) => {
    const { db, env } = c.get('deps');
    const body = await readOptionalJson(c);
    const fromBody = body?.refreshToken;
    const fromCookie = getCookie(c, REFRESH_COOKIE);
    const presented = fromBody ?? fromCookie;
    if (!presented) throw unauthorized('missing_refresh_token', 'Sign in to continue');
    if (!fromBody) assertTrustedOrigin(c);

    let rotated: Awaited<ReturnType<typeof rotateRefreshToken>>;
    try {
      rotated = await rotateRefreshToken(db, env, presented);
    } catch (err) {
      if (!fromBody) clearRefreshCookie(c);
      throw err;
    }

    const user = await loadAuthUser(db, rotated.userId);
    if (!user) {
      await revokeFamily(db, rotated.familyId);
      throw unauthorized('session_ended', 'Session ended');
    }
    return c.json(await tokensFor(c, user, rotated.familyId, rotated.client, rotated), 200);
  });

  app.openapi(logoutRoute, async (c) => {
    const { db } = c.get('deps');
    const body = await readOptionalJson(c);
    const presented = body?.refreshToken ?? getCookie(c, REFRESH_COOKIE);
    const id = presented?.split('.')[0];
    if (id && z.uuid().safeParse(id).success) {
      const row = await db.query.refreshTokens.findFirst({
        columns: { familyId: true, tokenHash: true },
        where: eq(refreshTokens.id, id),
      });
      // Only the holder of the token can end its session.
      if (row && safeEqual(row.tokenHash, sha256(presented?.split('.')[1] ?? ''))) {
        await revokeFamily(db, row.familyId);
      }
    }
    clearRefreshCookie(c);
    return c.body(null, 204);
  });

  app.openapi(meRoute, (c) => c.json(toPublicUser(c.get('user')), 200));

  app.openapi(acceptInviteRoute, async (c) => {
    const { code, email, password, client } = c.req.valid('json');
    const { db } = c.get('deps');
    const passwordHash = await hashPassword(password);

    const userId = await db.transaction(async (tx) => {
      // Lock the invite row so the same code cannot be used twice concurrently.
      const [invite] = await tx
        .select()
        .from(invites)
        .where(
          and(
            eq(invites.codeHash, sha256(code)),
            isNull(invites.usedAt),
            isNull(invites.revokedAt),
            gt(invites.expiresAt, new Date()),
          ),
        )
        .for('update');
      // The email must match too, so a leaked code alone is not enough.
      if (!invite || invite.email.toLowerCase() !== email) {
        throw new HttpError(400, 'invalid_invite', 'This invite code is invalid or has expired');
      }
      // Each kind of account has one home: tenants the app, staff and admins the portal.
      if (invite.role === 'tenant' && client === 'web') {
        throw new HttpError(400, 'use_app', 'Tenant invites are used in the Building Desk app');
      }
      if (invite.role !== 'tenant' && client === 'mobile') {
        throw new HttpError(400, 'use_portal', 'Staff invites are used in the web portal');
      }

      const existing = await tx.query.users.findFirst({
        columns: { id: true },
        where: eq(users.email, email),
      });
      if (existing) {
        throw new HttpError(409, 'account_exists', 'An account with this email already exists');
      }
      const unitId = invite.unitId;
      if (unitId) {
        const occupied = await tx.query.tenancies.findFirst({
          columns: { id: true },
          where: and(eq(tenancies.unitId, unitId), eq(tenancies.active, true)),
        });
        if (occupied) {
          throw new HttpError(409, 'unit_occupied', 'This unit already has a tenant');
        }
      }
      // Buildings removed since the invite was sent are skipped.
      const places =
        invite.buildingIds.length > 0
          ? await tx
              .select({ id: buildings.id })
              .from(buildings)
              .where(inArray(buildings.id, invite.buildingIds))
          : [];
      if ((invite.role === 'technician' || invite.role === 'manager') && places.length === 0) {
        throw new HttpError(409, 'buildings_gone', 'The buildings in this invite no longer exist');
      }

      const [created] = await tx
        .insert(users)
        .values({ email, passwordHash, name: invite.name, phone: invite.phone, role: invite.role })
        .returning({ id: users.id });
      if (!created) throw new Error('Failed to create user');
      if (unitId) await tx.insert(tenancies).values({ userId: created.id, unitId });
      if (places.length > 0) {
        await tx
          .insert(staffBuildings)
          .values(places.map((b) => ({ userId: created.id, buildingId: b.id })));
      }
      await tx.update(invites).set({ usedAt: new Date() }).where(eq(invites.id, invite.id));
      return created.id;
    });

    c.get('deps').logger.info({ event: 'invite_accepted', userId });
    return c.json(await startSession(c, userId, client), 200);
  });

  return app;
}

// Helpers --------------------------------------------------------------------

async function startSession(c: Context<AppEnv>, userId: string, client: Client) {
  const { db, env } = c.get('deps');
  const user = await loadAuthUser(db, userId);
  if (!user) throw unauthorized('invalid_credentials', 'Email or password is incorrect');
  const refresh = await issueRefreshToken(db, env, userId, client);
  return tokensFor(c, user, refresh.familyId, client, refresh);
}

async function tokensFor(
  c: Context<AppEnv>,
  user: NonNullable<Awaited<ReturnType<typeof loadAuthUser>>>,
  familyId: string,
  client: Client,
  refresh: { token: string; expiresAt: Date },
) {
  const { env } = c.get('deps');
  const access = await signAccessToken(env, user.id, familyId);
  if (client === 'web') setRefreshCookie(c, env, refresh.token, refresh.expiresAt);
  return {
    accessToken: access.token,
    accessTokenExpiresAt: access.expiresAt.toISOString(),
    ...(client === 'mobile' ? { refreshToken: refresh.token } : {}),
    user: toPublicUser(user),
  };
}

function setRefreshCookie(c: Context, env: Deps['env'], token: string, expires: Date) {
  setCookie(c, REFRESH_COOKIE, token, {
    httpOnly: true,
    secure: env.COOKIE_SECURE,
    sameSite: 'Strict',
    path: COOKIE_PATH,
    expires,
  });
}

function clearRefreshCookie(c: Context) {
  deleteCookie(c, REFRESH_COOKIE, { path: COOKIE_PATH });
}

/**
 * Cookie-authenticated calls must come from a known browser origin. SameSite=Strict already
 * blocks cross-site requests; this is a second, explicit CSRF check.
 */
function assertTrustedOrigin(c: Context<AppEnv>) {
  const origin = c.req.header('origin');
  if (!origin || !c.get('deps').env.CORS_ORIGINS.includes(origin)) {
    throw new HttpError(403, 'untrusted_origin', 'Request origin not allowed');
  }
}

async function readOptionalJson(c: Context): Promise<{ refreshToken?: string } | null> {
  if (!c.req.header('content-type')?.includes('application/json')) return null;
  const parsed = z
    .object({ refreshToken: z.string().max(200).optional() })
    .safeParse(await c.req.json().catch(() => null));
  return parsed.success ? parsed.data : null;
}
