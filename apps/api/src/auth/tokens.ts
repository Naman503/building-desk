import { and, eq, isNull } from 'drizzle-orm';
import { errors as joseErrors, jwtVerify, SignJWT } from 'jose';
import { z } from 'zod';
import type { Db } from '../db/client';
import { refreshTokens } from '../db/schema';
import type { Env } from '../env';
import { randomToken, safeEqual, sha256 } from '../lib/crypto';
import { unauthorized } from '../lib/problem';

const ISSUER = 'building-desk-api';
const AUDIENCE = 'building-desk';

const accessClaimsSchema = z.object({
  sub: z.uuid(),
  sid: z.uuid(),
  exp: z.number().int(),
});

const key = (env: Env) => new TextEncoder().encode(env.JWT_SECRET);

/** Short-lived access token. Role is not trusted from the token: it is reloaded per request. */
export async function signAccessToken(env: Env, userId: string, familyId: string) {
  const expiresAt = new Date(Date.now() + env.ACCESS_TOKEN_TTL_SECONDS * 1000);
  const token = await new SignJWT({ sid: familyId })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setSubject(userId)
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(expiresAt)
    .sign(key(env));
  return { token, expiresAt };
}

export async function verifyAccessToken(env: Env, token: string) {
  try {
    const { payload } = await jwtVerify(token, key(env), {
      issuer: ISSUER,
      audience: AUDIENCE,
      algorithms: ['HS256'],
    });
    return accessClaimsSchema.parse(payload);
  } catch (err) {
    if (err instanceof joseErrors.JWTExpired)
      throw unauthorized('token_expired', 'Session expired');
    throw unauthorized('invalid_token', 'Invalid access token');
  }
}

export type Client = 'web' | 'mobile';

/** Starts a new session (token family) for a user. */
export async function issueRefreshToken(
  db: Db,
  env: Env,
  userId: string,
  client: Client,
  familyId: string = crypto.randomUUID(),
  /** Rotated tokens keep the family's original expiry, so a session cannot be extended forever. */
  expiresAt: Date = new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 86_400_000),
) {
  const secret = randomToken();
  const [row] = await db
    .insert(refreshTokens)
    .values({ userId, familyId, tokenHash: sha256(secret), client, expiresAt })
    .returning({ id: refreshTokens.id });
  if (!row) throw new Error('Failed to store refresh token');
  return { token: `${row.id}.${secret}`, familyId, expiresAt };
}

/**
 * Two tabs, or a retry after a lost response, can present the same token moments apart.
 * Within this window that is treated as a benign race, not theft.
 */
const REUSE_GRACE_MS = 10_000;

/**
 * Exchanges a refresh token for a new one (rotation).
 * Presenting a token that was rotated earlier than the grace window means it was copied:
 * the whole family is revoked.
 */
export async function rotateRefreshToken(db: Db, env: Env, presented: string) {
  const [id, secret] = presented.split('.');
  if (!id || !secret || !z.uuid().safeParse(id).success) {
    throw unauthorized('invalid_refresh_token', 'Invalid session');
  }

  const row = await db.query.refreshTokens.findFirst({ where: eq(refreshTokens.id, id) });
  if (!row || !safeEqual(row.tokenHash, sha256(secret)) || row.revokedAt) {
    throw unauthorized('invalid_refresh_token', 'Invalid session');
  }
  if (row.expiresAt <= new Date()) throw unauthorized('session_expired', 'Session expired');

  // Claim the token atomically so two concurrent refreshes cannot both succeed.
  const claimed = await db
    .update(refreshTokens)
    .set({ rotatedAt: new Date() })
    .where(and(eq(refreshTokens.id, id), isNull(refreshTokens.rotatedAt)))
    .returning({ id: refreshTokens.id });

  if (claimed.length === 0) {
    const rotatedAgo = Date.now() - (row.rotatedAt?.getTime() ?? Date.now());
    if (rotatedAgo > REUSE_GRACE_MS) {
      await revokeFamily(db, row.familyId);
      throw unauthorized('refresh_token_reused', 'Session ended for your security. Sign in again.');
    }
  }

  const next = await issueRefreshToken(
    db,
    env,
    row.userId,
    row.client,
    row.familyId,
    row.expiresAt,
  );
  return { ...next, userId: row.userId, client: row.client };
}

export async function revokeFamily(db: Db, familyId: string) {
  await db
    .update(refreshTokens)
    .set({ revokedAt: new Date() })
    .where(and(eq(refreshTokens.familyId, familyId), isNull(refreshTokens.revokedAt)));
}

/** True while the session behind an access token has not been signed out or revoked. */
export async function isFamilyActive(db: Db, familyId: string) {
  const live = await db.query.refreshTokens.findFirst({
    columns: { id: true },
    where: and(eq(refreshTokens.familyId, familyId), isNull(refreshTokens.revokedAt)),
  });
  return Boolean(live);
}
