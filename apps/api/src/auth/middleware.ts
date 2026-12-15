import type { Role } from '@building-desk/shared';
import { createMiddleware } from 'hono/factory';
import { forbidden, unauthorized } from '../lib/problem';
import type { AppEnv } from '../types';
import { isFamilyActive, verifyAccessToken } from './tokens';
import { loadAuthUser } from './users';

/**
 * Every protected route goes through this. It verifies the bearer token, then reloads the
 * user so a disabled account, a changed role or a signed-out session takes effect at once.
 */
export const requireAuth = createMiddleware<AppEnv>(async (c, next) => {
  const header = c.req.header('authorization');
  const token = header?.startsWith('Bearer ') ? header.slice(7).trim() : undefined;
  if (!token) throw unauthorized();

  const { db, env } = c.get('deps');
  const claims = await verifyAccessToken(env, token);
  const [user, sessionActive] = await Promise.all([
    loadAuthUser(db, claims.sub),
    isFamilyActive(db, claims.sid),
  ]);
  if (!user || !sessionActive) throw unauthorized('session_ended', 'Session ended');

  c.set('user', user);
  c.set('session', { familyId: claims.sid, expiresAt: claims.exp * 1000 });
  await next();
});

export const requireRole = (...roles: Role[]) =>
  createMiddleware<AppEnv>(async (c, next) => {
    if (!roles.includes(c.get('user').role)) throw forbidden();
    await next();
  });
