import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { MemoryLimitStore, PostgresLimitStore } from '../src/lib/rate-limit';
import { api, setupTestApp } from './helpers';

const ctx = setupTestApp();
const key = () => `test:${crypto.randomUUID()}`;

describe('shared rate limits in Postgres', () => {
  it('allows the limit, then refuses with the seconds left in the window', async () => {
    const store = new PostgresLimitStore(ctx.db);
    const k = key();
    for (let i = 0; i < 3; i++) expect(await store.hit(k, 3, 60_000)).toBeNull();
    const retryAfter = await store.hit(k, 3, 60_000);
    expect(retryAfter).toBeGreaterThan(55);
    expect(retryAfter).toBeLessThanOrEqual(60);
  });

  it('counts hits from every instance together', async () => {
    const one = new PostgresLimitStore(ctx.db);
    const two = new PostgresLimitStore(ctx.db);
    const k = key();
    expect(await one.hit(k, 2, 60_000)).toBeNull();
    expect(await two.hit(k, 2, 60_000)).toBeNull();
    expect(await one.hit(k, 2, 60_000)).not.toBeNull();
  });

  it('starts a fresh window once the old one ends', async () => {
    const store = new PostgresLimitStore(ctx.db);
    const k = key();
    await store.hit(k, 1, 300);
    expect(await store.hit(k, 1, 300)).not.toBeNull();
    await new Promise((r) => setTimeout(r, 400));
    expect(await store.hit(k, 1, 300)).toBeNull();
  });

  it('forgets a key on reset, as after a successful sign-in', async () => {
    const store = new PostgresLimitStore(ctx.db);
    const k = key();
    await store.hit(k, 1, 60_000);
    await store.reset(k);
    expect(await store.hit(k, 1, 60_000)).toBeNull();
  });

  it('stores no email addresses: keys are hashed', async () => {
    const { db, env, logger, realtime, photos } = ctx;
    const app = createApp({
      db,
      env,
      logger,
      realtime,
      photos,
      limits: new PostgresLimitStore(db),
      ai: ctx.ai.connector,
      aiKeys: ctx.aiKeys,
      ollama: ctx.ollama,
    });
    await api(app).post('/v1/auth/login', {
      email: 'someone.unknown@example.com',
      password: 'not the password',
      client: 'mobile',
    });
    const rows = await ctx.db.execute<{ key: string }>(sql`select key from rate_limits`);
    expect(rows.rows.length).toBeGreaterThan(0);
    for (const { key } of rows.rows) {
      expect(key).not.toContain('example.com');
      expect(key).toMatch(/^[a-z-]+:[A-Za-z0-9_-]{43}$/);
    }
  });

  it('keeps the same rules in memory for tests and a single instance', async () => {
    let now = 0;
    const store = new MemoryLimitStore(() => now);
    expect(await store.hit('k', 1, 1000)).toBeNull();
    expect(await store.hit('k', 1, 1000)).toBe(1);
    now = 1000;
    expect(await store.hit('k', 1, 1000)).toBeNull();
  });
});
