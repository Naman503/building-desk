import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, describe, expect, it } from 'vitest';
import { AiKeyStore } from '../src/ai/keys';
import { OllamaClient } from '../src/ai/ollama';
import { createConnector } from '../src/ai/providers';
import { aiProviderKeys, auditLog } from '../src/db/schema';
import type { DemoUserKey } from '../src/db/seed-data';
import { createLogger } from '../src/lib/logger';
import { api, loginAs, setupTestApp } from './helpers';

/** A stand-in for Ollama's HTTP API: two downloaded models and a scripted download. */
const ollama = createServer((req, res) => {
  if (req.url === '/api/version') return res.end(JSON.stringify({ version: '0.40.22' }));
  if (req.url === '/api/tags') {
    return res.end(
      JSON.stringify({
        models: [
          {
            name: 'qwen3:4b',
            size: 2_500_000_000,
            modified_at: '2026-12-01T10:00:00Z',
            details: { family: 'qwen3', parameter_size: '4.0B', quantization_level: 'Q4_K_M' },
            capabilities: ['completion', 'tools', 'thinking'],
          },
          {
            name: 'nomic-embed-text:latest',
            size: 274_000_000,
            details: { family: 'nomic-bert', parameter_size: '137M' },
            capabilities: ['embedding'],
          },
        ],
      }),
    );
  }
  if (req.url === '/api/pull') {
    let body = '';
    req.on('data', (c) => {
      body += c;
    });
    req.on('end', () => {
      const { model } = JSON.parse(body) as { model: string };
      res.setHeader('content-type', 'application/x-ndjson');
      if (model === 'missing:1b') {
        res.end(`${JSON.stringify({ error: 'pull model manifest: file does not exist' })}\n`);
        return;
      }
      res.write(`${JSON.stringify({ status: 'pulling manifest' })}\n`);
      res.write(
        `${JSON.stringify({ status: 'downloading', total: 1_400_000_000, completed: 700_000_000 })}\n`,
      );
      res.end(`${JSON.stringify({ status: 'success' })}\n`);
    });
    return;
  }
  res.statusCode = 404;
  res.end();
});
await new Promise<void>((resolve) => ollama.listen(0, '127.0.0.1', resolve));
afterAll(() => new Promise<void>((resolve) => ollama.close(() => resolve())));
const ollamaUrl = `http://127.0.0.1:${(ollama.address() as AddressInfo).port}/v1`;

const SECRET = 'test-keys-secret-that-is-at-least-32-characters';
const ctx = setupTestApp({ AI_KEYS_SECRET: SECRET, LOCAL_AI_BASE_URL: ollamaUrl });
const token = async (who: DemoUserKey) => (await loginAs(ctx.app, who)).accessToken;
const KEY = 'sk-ant-test-0123456789abcdefWXYZ';

describe('who may manage AI keys and local models', () => {
  it('admins only', async () => {
    for (const who of ['ana', 'tom', 'maya'] as const) {
      const t = await token(who);
      const calls = [
        api(ctx.app).put('/v1/admin/ai/keys/anthropic', { apiKey: KEY }, t),
        api(ctx.app).delete('/v1/admin/ai/keys/anthropic', t),
        api(ctx.app).get('/v1/admin/ai/local', t),
        api(ctx.app).post('/v1/admin/ai/local/pull', { model: 'qwen3:1.7b' }, t),
        api(ctx.app).delete('/v1/admin/ai/local/pull', t),
      ];
      for (const r of await Promise.all(calls)) expect(r.status, who).toBe(403);
    }
    const anon = await api(ctx.app).put('/v1/admin/ai/keys/anthropic', { apiKey: KEY });
    expect(anon.status).toBe(401);
  });
});

describe('saved API keys', () => {
  it('are encrypted at rest, never returned, and usable by the server', async () => {
    const t = await token('asha');
    const saved = await api(ctx.app).put('/v1/admin/ai/keys/anthropic', { apiKey: KEY }, t);
    expect(saved.status).toBe(200);
    expect(saved.headers.get('cache-control')).toBe('no-store');
    expect(saved.json.keyStorage).toBe(true);
    expect(saved.json.keyStorageWeak).toBe(false);
    expect(new AiKeyStore('local-demo-keys-secret-change-me-0123456789').weak).toBe(true);
    expect(
      saved.json.providers.find((p: { provider: string }) => p.provider === 'anthropic'),
    ).toMatchObject({
      configured: true,
      keySource: 'saved',
      keyHint: 'WXYZ',
      keyUnreadable: false,
    });
    expect(JSON.stringify(saved.json)).not.toContain(KEY);
    expect(JSON.stringify((await api(ctx.app).get('/v1/admin/ai', t)).json)).not.toContain(KEY);

    const [row] = await ctx.db.select().from(aiProviderKeys);
    expect(row?.ciphertext).toMatch(/^v1:/);
    expect(row?.ciphertext).not.toContain(KEY);
    expect(row?.ciphertext).not.toContain(Buffer.from(KEY).toString('base64'));

    // Another API instance with the same secret reads it; the connector then has a key.
    const other = new AiKeyStore(SECRET);
    await other.load(ctx.db);
    expect(other.get('anthropic')).toBe(KEY);
    expect(createConnector(ctx.env, other)('anthropic', 'claude-haiku-5-5')).not.toBeNull();
    expect(createConnector(ctx.env, new AiKeyStore(SECRET))('anthropic', 'x')).toBeNull();

    // With a different secret it cannot be read, and the page says so.
    const wrong = new AiKeyStore('a-different-secret-that-is-32-characters-long');
    await wrong.load(ctx.db);
    expect(wrong.get('anthropic')).toBeUndefined();
    expect(wrong.info('anthropic')).toEqual({ last4: 'WXYZ', unreadable: true });

    const [entry] = await ctx.db.select().from(auditLog);
    expect(entry?.action).toBe('ai_key_saved');
    expect(JSON.stringify(entry?.data)).not.toContain(KEY);
  });

  it('cannot be moved to another provider in the database', async () => {
    const t = await token('asha');
    await api(ctx.app).put('/v1/admin/ai/keys/openai', { apiKey: KEY }, t);
    const [row] = await ctx.db.select().from(aiProviderKeys);
    if (!row) throw new Error('No saved key');
    await ctx.db.insert(aiProviderKeys).values({ ...row, provider: 'gemini' });
    const store = new AiKeyStore(SECRET);
    await store.load(ctx.db);
    expect(store.get('openai')).toBe(KEY);
    expect(store.get('gemini')).toBeUndefined();
  });

  it('refuses malformed keys, a provider without keys, and removing a key in use', async () => {
    const t = await token('asha');
    for (const apiKey of ['short', `${KEY} extra`, `"${KEY}"`]) {
      expect((await api(ctx.app).put('/v1/admin/ai/keys/openai', { apiKey }, t)).status).toBe(400);
    }
    expect((await api(ctx.app).put('/v1/admin/ai/keys/local', { apiKey: KEY }, t)).status).toBe(
      400,
    );
    await api(ctx.app).put('/v1/admin/ai/keys/gemini', { apiKey: KEY }, t);
    await api(ctx.app).put(
      '/v1/admin/ai',
      {
        provider: 'gemini',
        model: 'gemini-2.5-flash',
        features: { triage: true, duplicates: true, helpers: true },
      },
      t,
    );
    const inUse = await api(ctx.app).delete('/v1/admin/ai/keys/gemini', t);
    expect(inUse.status).toBe(409);
    expect(inUse.json.code).toBe('key_in_use');
    await api(ctx.app).put(
      '/v1/admin/ai',
      { provider: null, model: 'x', features: { triage: true, duplicates: true, helpers: true } },
      t,
    );
    const removed = await api(ctx.app).delete('/v1/admin/ai/keys/gemini', t);
    expect(removed.status).toBe(200);
    expect(
      removed.json.providers.find((p: { provider: string }) => p.provider === 'gemini').keySource,
    ).toBeNull();
    expect((await api(ctx.app).delete('/v1/admin/ai/keys/gemini', t)).status).toBe(404);
  });
});

describe('local models', () => {
  it('lists downloaded models with what they are for and what they need', async () => {
    const t = await token('asha');
    const res = await api(ctx.app).get('/v1/admin/ai/local', t);
    expect(res.status).toBe(200);
    expect(res.json).toMatchObject({ state: 'running', version: '0.40.22' });
    expect(res.json.models).toEqual([
      expect.objectContaining({
        name: 'qwen3:4b',
        parameters: 4,
        kinds: ['chat', 'reasoning', 'tools'],
        memoryGb: 3.5,
        tier: 'medium',
        usable: true,
        quantization: 'Q4_K_M',
      }),
      expect.objectContaining({
        name: 'nomic-embed-text:latest',
        kinds: ['embedding'],
        usable: false,
      }),
    ]);
    const catalog = res.json.catalog as { name: string; downloaded: boolean }[];
    expect(catalog.find((c) => c.name === 'qwen3:4b')?.downloaded).toBe(true);
    expect(catalog.find((c) => c.name === 'qwen3:8b')?.downloaded).toBe(false);
  });

  it('downloads a model and reports progress; a bad name fails in plain words', async () => {
    const t = await token('asha');
    const started = await api(ctx.app).post('/v1/admin/ai/local/pull', { model: 'qwen3:1.7b' }, t);
    expect(started.status).toBe(202);
    await ctx.ollama.settled();
    const done = (await api(ctx.app).get('/v1/admin/ai/local', t)).json.pull;
    expect(done).toMatchObject({
      model: 'qwen3:1.7b',
      state: 'done',
      completedBytes: 700_000_000,
      totalBytes: 1_400_000_000,
    });

    await api(ctx.app).post('/v1/admin/ai/local/pull', { model: 'missing:1b' }, t);
    await ctx.ollama.settled();
    const failed = (await api(ctx.app).get('/v1/admin/ai/local', t)).json.pull;
    expect(failed).toMatchObject({ state: 'failed' });
    expect(failed.error).toMatch(/no model with this name/);

    for (const model of ['../etc', 'http://evil', 'Qwen3 4b', '']) {
      expect((await api(ctx.app).post('/v1/admin/ai/local/pull', { model }, t)).status).toBe(400);
    }
  });

  it('fails a download that stops part way instead of calling it done', async () => {
    const logger = createLogger('silent');
    const cut = OllamaClient.fromBaseUrl(
      'http://ollama.test/v1',
      logger,
      async () =>
        new Response(`${JSON.stringify({ status: 'downloading', total: 10, completed: 4 })}\n`),
    );
    cut.startPull('qwen3:4b');
    await cut.settled();
    expect((await cut.overview()).pull).toMatchObject({ state: 'failed', completedBytes: 4 });
  });

  it('says when Ollama is not running or not set up', async () => {
    const logger = createLogger('silent');
    const down = OllamaClient.fromBaseUrl('http://127.0.0.1:9/v1', logger, async () => {
      throw new TypeError('fetch failed');
    });
    expect((await down.overview()).state).toBe('unreachable');
    expect((await OllamaClient.fromBaseUrl(undefined, logger).overview()).state).toBe(
      'not_configured',
    );
  });
});
