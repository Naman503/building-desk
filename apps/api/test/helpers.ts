import type { AiProvider } from '@building-desk/shared';
import { afterAll, beforeAll, beforeEach, inject } from 'vitest';
import { AiKeyStore } from '../src/ai/keys';
import { OllamaClient } from '../src/ai/ollama';
import type { AiConnector, AiTask } from '../src/ai/providers';
import { createApp } from '../src/app';
import { createDb } from '../src/db/client';
import {
  DEMO_PASSWORD,
  DEMO_USERS,
  type DemoUserKey,
  resetDatabase,
  seedDemoData,
} from '../src/db/seed-data';
import { loadEnv } from '../src/env';
import { hashPassword } from '../src/lib/crypto';
import { createLogger } from '../src/lib/logger';
import { MemoryLimitStore } from '../src/lib/rate-limit';
import { type HubOptions, RealtimeHub } from '../src/realtime/hub';
import { MemoryPhotoStore } from '../src/storage/photo-store';

export const TEST_ORIGIN = 'http://localhost:5173';

/**
 * A stand-in for the AI providers. `reply` decides each answer (throw to simulate a failed
 * call); `configured` lists the providers the "server" has keys for; `asked` records tasks.
 */
export class FakeAi {
  configured = new Set<AiProvider>(['anthropic', 'openai', 'gemini', 'local']);
  asked: AiTask<unknown>[] = [];
  reply: (task: AiTask<unknown>) => unknown = () => {
    throw new Error('No reply set for this test');
  };

  reset() {
    this.configured = new Set(['anthropic', 'openai', 'gemini', 'local']);
    this.asked = [];
    this.reply = () => {
      throw new Error('No reply set for this test');
    };
  }

  connector: AiConnector = (provider, model) =>
    this.configured.has(provider)
      ? {
          provider,
          model,
          ask: async <T>(task: AiTask<T>) => {
            this.asked.push(task as AiTask<unknown>);
            return task.schema.parse(this.reply(task as AiTask<unknown>));
          },
        }
      : null;
}

/**
 * A fresh, seeded database before every test and an app instance wired to it.
 * Call once at the top of a test file.
 */
export function setupTestApp(
  envOverrides: Record<string, string> = {},
  hubOptions: HubOptions = {},
) {
  const env = loadEnv({
    NODE_ENV: 'test',
    DATABASE_URL: inject('databaseUrl'),
    JWT_SECRET: 'test-secret-that-is-at-least-32-characters-long',
    CORS_ORIGINS: TEST_ORIGIN,
    LOG_LEVEL: 'silent',
    ...envOverrides,
  });
  const { db, pool } = createDb(env.DATABASE_URL);
  const logger = createLogger('silent');
  const realtime = new RealtimeHub(env.DATABASE_URL, logger, hubOptions);
  const photos = new MemoryPhotoStore();
  const ai = new FakeAi();
  const aiKeys = new AiKeyStore(env.AI_KEYS_SECRET, logger);
  const ollama = OllamaClient.fromBaseUrl(env.LOCAL_AI_BASE_URL, logger);
  const deps = () => ({
    db,
    env,
    logger,
    realtime,
    photos,
    limits: new MemoryLimitStore(),
    ai: ai.connector,
    aiKeys,
    ollama,
  });
  const ctx = {
    ai,
    aiKeys,
    ollama,
    env,
    db,
    logger,
    realtime,
    photos,
    app: createApp(deps()),
    seed: undefined as unknown as Awaited<ReturnType<typeof seedDemoData>>,
  };
  const passwordHash = hashPassword(DEMO_PASSWORD);

  beforeEach(async () => {
    // A new app per test, so in-memory rate limits start empty.
    ctx.app = createApp(deps());
    ai.reset();
    photos.objects.clear();
    await resetDatabase(db);
    ctx.seed = await seedDemoData(db, { passwordHash: await passwordHash });
    await aiKeys.load(db);
  });
  beforeAll(() => realtime.start());
  afterAll(async () => {
    await realtime.stop();
    await pool.end();
  });

  return ctx;
}

type App = ReturnType<typeof createApp>;

export function api(app: App) {
  const call = async (
    method: string,
    path: string,
    opts: { token?: string; body?: unknown; headers?: Record<string, string> } = {},
  ) => {
    const headers: Record<string, string> = { ...opts.headers };
    if (opts.token) headers.authorization = `Bearer ${opts.token}`;
    if (opts.body !== undefined) headers['content-type'] = 'application/json';
    const res = await app.request(path, {
      method,
      headers,
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    });
    const text = await res.text();
    // biome-ignore lint/suspicious/noExplicitAny: test responses are asserted field by field
    const json: any = text ? JSON.parse(text) : null;
    return { status: res.status, json, headers: res.headers };
  };
  return {
    get: (path: string, token?: string, headers?: Record<string, string>) =>
      call('GET', path, { token, headers }),
    post: (path: string, body?: unknown, token?: string, headers?: Record<string, string>) =>
      call('POST', path, { body, token, headers }),
    patch: (path: string, body?: unknown, token?: string) => call('PATCH', path, { body, token }),
    put: (path: string, body?: unknown, token?: string) => call('PUT', path, { body, token }),
    delete: (path: string, token?: string) => call('DELETE', path, { token }),
  };
}

export async function loginAs(app: App, who: DemoUserKey) {
  const res = await api(app).post('/v1/auth/login', {
    email: DEMO_USERS[who].email,
    password: DEMO_PASSWORD,
    client: 'mobile',
  });
  if (res.status !== 200) throw new Error(`Login failed for ${who}: ${res.status}`);
  return res.json as { accessToken: string; refreshToken: string; user: { id: string } };
}

/** Seeded requests by number: 1001 Ana kitchen tap (in progress, Tom), 1002 Ana hallway light
 * (resolved, Priya), 1003 Ben heating (open), 1004 Ben lock (assigned, Tom), 1005 Carla washing
 * machine (open, Harbour View). */
export async function requestIds(db: ReturnType<typeof createDb>['db']) {
  const rows = await db.query.maintenanceRequests.findMany({ columns: { id: true, number: true } });
  return Object.fromEntries(rows.map((r) => [r.number, r.id])) as Record<number, string>;
}
