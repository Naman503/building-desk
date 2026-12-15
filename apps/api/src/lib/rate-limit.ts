import type { MiddlewareHandler } from 'hono';
import { HttpError } from './problem';

type Bucket = { count: number; resetAt: number };

/**
 * Fixed-window limiter kept in memory. Fine for one API instance; with several instances
 * the same interface would be backed by Redis or Postgres.
 */
export class RateLimiter {
  private buckets = new Map<string, Bucket>();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
    private readonly now: () => number = Date.now,
  ) {}

  /** Returns the seconds until reset if the limit is exceeded, otherwise null. */
  hit(key: string): number | null {
    const now = this.now();
    let bucket = this.buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + this.windowMs };
      this.buckets.set(key, bucket);
      if (this.buckets.size > 10_000) this.sweep(now);
    }
    bucket.count++;
    return bucket.count > this.limit ? Math.ceil((bucket.resetAt - now) / 1000) : null;
  }

  reset(key: string) {
    this.buckets.delete(key);
  }

  private sweep(now: number) {
    for (const [key, b] of this.buckets) if (b.resetAt <= now) this.buckets.delete(key);
  }
}

export function rateLimit(
  limiter: RateLimiter,
  keyOf: Parameters<MiddlewareHandler>[0] extends infer C ? (c: C) => string : never,
): MiddlewareHandler {
  return async (c, next) => {
    const retryAfter = limiter.hit(keyOf(c));
    if (retryAfter !== null) {
      c.header('Retry-After', String(retryAfter));
      throw new HttpError(429, 'rate_limited', 'Too many attempts. Try again in a moment.');
    }
    await next();
  };
}
