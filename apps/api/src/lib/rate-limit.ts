import { createHash } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { Context, MiddlewareHandler } from 'hono';
import type { Db } from '../db/client';
import type { AppEnv } from '../types';
import { HttpError } from './problem';

/**
 * Where fixed-window counts are kept. `hit` returns the seconds until the window resets when the
 * limit is exceeded, otherwise null.
 */
export interface LimitStore {
  hit(key: string, limit: number, windowMs: number): Promise<number | null>;
  reset(key: string): Promise<void>;
}

type Bucket = { count: number; resetAt: number };

/** Counts in this process's memory. For tests and a single instance. */
export class MemoryLimitStore implements LimitStore {
  private buckets = new Map<string, Bucket>();

  constructor(private readonly now: () => number = Date.now) {}

  async hit(key: string, limit: number, windowMs: number) {
    const now = this.now();
    let bucket = this.buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + windowMs };
      this.buckets.set(key, bucket);
      if (this.buckets.size > 10_000) this.sweep(now);
    }
    bucket.count++;
    return bucket.count > limit ? Math.ceil((bucket.resetAt - now) / 1000) : null;
  }

  async reset(key: string) {
    this.buckets.delete(key);
  }

  private sweep(now: number) {
    for (const [key, b] of this.buckets) if (b.resetAt <= now) this.buckets.delete(key);
  }
}

/**
 * Counts in Postgres, so every API instance behind the load balancer shares them: ten login
 * attempts are ten, whichever instances they reach. One upsert per limited request.
 */
export class PostgresLimitStore implements LimitStore {
  constructor(private readonly db: Db) {}

  async hit(key: string, limit: number, windowMs: number) {
    const result = await this.db.execute<{ count: number; seconds: number }>(sql`
      insert into rate_limits (key, count, reset_at)
      values (${key}, 1, now() + make_interval(secs => ${windowMs / 1000}))
      on conflict (key) do update set
        count = case when rate_limits.reset_at <= now() then 1 else rate_limits.count + 1 end,
        reset_at = case when rate_limits.reset_at <= now() then excluded.reset_at
                        else rate_limits.reset_at end
      returning count, ceil(extract(epoch from reset_at - now()))::int as seconds`);
    // Now and then, clear windows that ended long ago so the table stays small.
    if (Math.random() < 0.01) {
      await this.db.execute(
        sql`delete from rate_limits where reset_at < now() - interval '1 hour'`,
      );
    }
    const row = result.rows[0];
    return row && row.count > limit ? Math.max(1, row.seconds) : null;
  }

  async reset(key: string) {
    await this.db.execute(sql`delete from rate_limits where key = ${key}`);
  }
}

/**
 * The key as stored: hashed, because keys can contain email addresses and IPs and the store
 * is a database table. The limiter's name stays readable for debugging.
 */
export const storedKey = (name: string, key: string) =>
  `${name}:${createHash('sha256').update(key).digest('base64url')}`;

/** A named limit: so many hits per window, per key. The store comes from the app's deps. */
export class RateLimiter {
  constructor(
    private readonly name: string,
    private readonly limit: number,
    private readonly windowMs: number,
  ) {}

  hit(c: Context<AppEnv>, key: string) {
    return c.get('deps').limits.hit(storedKey(this.name, key), this.limit, this.windowMs);
  }

  reset(c: Context<AppEnv>, key: string) {
    return c.get('deps').limits.reset(storedKey(this.name, key));
  }
}

export function rateLimit(
  limiter: RateLimiter,
  keyOf: (c: Context<AppEnv>) => string,
): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const retryAfter = await limiter.hit(c, keyOf(c));
    if (retryAfter !== null) {
      c.header('Retry-After', String(retryAfter));
      throw new HttpError(429, 'rate_limited', 'Too many attempts. Try again in a moment.');
    }
    await next();
  };
}
