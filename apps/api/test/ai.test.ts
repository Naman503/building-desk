import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import type { DemoUserKey } from '../src/db/seed-data';
import { api, loginAs, requestIds, setupTestApp } from './helpers';

const ctx = setupTestApp({ ANTHROPIC_API_KEY: 'test-key' });
const ROLES: Record<string, DemoUserKey> = {
  tenant: 'ana',
  technician: 'tom',
  manager: 'maya',
  admin: 'asha',
};
const token = async (who: DemoUserKey) => (await loginAs(ctx.app, who)).accessToken;

const settings = (over: Record<string, unknown> = {}) => ({
  provider: 'anthropic',
  model: 'claude-haiku-5-5',
  features: { triage: true, duplicates: true, helpers: true },
  ...over,
});

async function turnOn(over: Record<string, unknown> = {}) {
  const res = await api(ctx.app).put('/v1/admin/ai', settings(over), await token('asha'));
  expect(res.status).toBe(200);
}

async function report(who: DemoUserKey, title: string, description: string) {
  const res = await api(ctx.app).post(
    '/v1/requests',
    { title, description, category: 'plumbing', urgency: 'medium' },
    await token(who),
    { 'idempotency-key': randomUUID() },
  );
  expect(res.status).toBe(201);
  return (res.json as { id: string }).id;
}

describe('admin AI settings', () => {
  it('only the admin can read, change or test them', async () => {
    for (const [role, who] of Object.entries(ROLES)) {
      const t = await token(who);
      const expected = role === 'admin' ? 200 : 403;
      expect((await api(ctx.app).get('/v1/admin/ai', t)).status, role).toBe(expected);
      expect((await api(ctx.app).put('/v1/admin/ai', settings(), t)).status, role).toBe(expected);
      ctx.ai.reply = () => ({
        title: 'Leak from flat above',
        category: 'plumbing',
        urgency: 'high',
      });
      expect((await api(ctx.app).post('/v1/admin/ai/test', settings(), t)).status, role).toBe(
        expected,
      );
    }
    expect((await api(ctx.app).get('/v1/admin/ai')).status).toBe(401);
  });

  it('starts with AI off and shows which providers have keys, never the keys', async () => {
    ctx.ai.configured = new Set(['anthropic']);
    const res = await api(ctx.app).get('/v1/admin/ai', await token('asha'));
    const body = res.json as {
      provider: string | null;
      providers: { provider: string; configured: boolean; envVar: string }[];
    };
    expect(body.provider).toBeNull();
    expect(body.providers.find((p) => p.provider === 'anthropic')).toMatchObject({
      configured: true,
      envVar: 'ANTHROPIC_API_KEY',
    });
    expect(body.providers.find((p) => p.provider === 'openai')?.configured).toBe(false);
    expect(JSON.stringify(body)).not.toContain('test-key');
  });

  it('refuses a provider the server has no key for', async () => {
    ctx.ai.configured = new Set(['anthropic']);
    const res = await api(ctx.app).put(
      '/v1/admin/ai',
      settings({ provider: 'openai', model: 'gpt-5-mini' }),
      await token('asha'),
    );
    expect(res.status).toBe(409);
    expect((res.json as { code: string }).code).toBe('ai_provider_not_configured');
  });

  it('saves the choice, records who made it, and counts calls by feature', async () => {
    await turnOn({ provider: 'local', model: 'llama3.2' });
    ctx.ai.reply = () => ({ title: 'Tap dripping', category: 'plumbing', urgency: 'low' });
    await api(ctx.app).post(
      '/v1/ai/triage',
      { description: 'The kitchen tap drips all night long' },
      await token('ana'),
    );
    const res = await api(ctx.app).get('/v1/admin/ai', await token('asha'));
    expect(res.json).toMatchObject({
      provider: 'local',
      model: 'llama3.2',
      updatedBy: 'Asha Rao',
      usage: [{ feature: 'triage', calls: 1, failed: 0 }],
    });
  });

  it('rejects a model name with spaces or symbols', async () => {
    const res = await api(ctx.app).put(
      '/v1/admin/ai',
      settings({ model: 'claude haiku; drop' }),
      await token('asha'),
    );
    expect(res.status).toBe(400);
  });

  it('tests a provider and reports a failure without the raw error', async () => {
    ctx.ai.reply = () => {
      throw new Error('401 invalid x-api-key sk-secret');
    };
    const res = await api(ctx.app).post('/v1/admin/ai/test', settings(), await token('asha'));
    expect(res.json).toMatchObject({ ok: false });
    expect(JSON.stringify(res.json)).not.toContain('sk-secret');
  });

  it('an admin sees no requests and no request is reachable', async () => {
    const ids = await requestIds(ctx.db);
    const t = await token('asha');
    const list = await api(ctx.app).get('/v1/requests', t);
    expect((list.json as { items: unknown[] }).items).toEqual([]);
    expect((await api(ctx.app).get(`/v1/requests/${ids[1001]}`, t)).status).toBe(404);
  });
});

describe('AI features flags', () => {
  it('are all off until an admin picks a provider, then follow the switches', async () => {
    const t = await token('ana');
    expect((await api(ctx.app).get('/v1/ai/features', t)).json).toEqual({
      triage: false,
      duplicates: false,
      helpers: false,
    });
    await turnOn({ features: { triage: true, duplicates: false, helpers: true } });
    expect((await api(ctx.app).get('/v1/ai/features', t)).json).toEqual({
      triage: true,
      duplicates: false,
      helpers: true,
    });
  });

  it('are off when the chosen provider loses its key', async () => {
    await turnOn();
    ctx.ai.configured = new Set();
    const res = await api(ctx.app).get('/v1/ai/features', await token('maya'));
    expect(res.json).toEqual({ triage: false, duplicates: false, helpers: false });
  });
});

describe('triage', () => {
  const ask = async (description: string, who: DemoUserKey = 'ana') =>
    api(ctx.app).post('/v1/ai/triage', { description }, await token(who));

  it('is for tenants only', async () => {
    for (const [role, who] of Object.entries(ROLES)) {
      const res = await ask('Water is leaking under the sink', who);
      expect(res.status, role).toBe(role === 'tenant' ? 200 : 403);
    }
  });

  it('uses the AI answer when triage is on, sending only the description', async () => {
    await turnOn();
    ctx.ai.reply = () => ({ title: 'Ceiling leak', category: 'plumbing', urgency: 'high' });
    const res = await ask('Water is coming through my ceiling from upstairs');
    expect(res.json).toEqual({
      suggestion: { title: 'Ceiling leak', category: 'plumbing', urgency: 'high', source: 'ai' },
    });
    expect(ctx.ai.asked[0]?.input).toBe('Water is coming through my ceiling from upstairs');
    expect(ctx.ai.asked[0]?.input).not.toContain('Ana');
  });

  it('falls back to the keyword list when AI is off, fails or answers off-schema', async () => {
    const description = 'The kitchen tap is dripping and leaking water';
    const expected = {
      suggestion: expect.objectContaining({ category: 'plumbing', source: 'rules' }),
    };
    expect((await ask(description)).json).toEqual(expected);

    await turnOn();
    ctx.ai.reply = () => {
      throw new Error('timeout');
    };
    expect((await ask(description)).json).toEqual(expected);

    ctx.ai.reply = () => ({ title: 'x', category: 'roofing', urgency: 'whenever' });
    expect((await ask(description)).json).toEqual(expected);
  });

  it('raises danger words to emergency in the fallback, and suggests nothing on no match', async () => {
    const gas = await ask('I can smell gas near the kitchen tap');
    expect((gas.json as { suggestion: { urgency: string } }).suggestion.urgency).toBe('emergency');
    expect((await ask('Something odd is going on here, please look')).json).toEqual({
      suggestion: null,
    });
  });

  it('is rate limited per tenant', async () => {
    const t = await token('ana');
    let last = 0;
    for (let i = 0; i < 31; i++) {
      last = (await api(ctx.app).post('/v1/ai/triage', { description: 'Tap is dripping water' }, t))
        .status;
    }
    expect(last).toBe(429);
  });
});

describe('duplicate hint', () => {
  it('is for managers of the building only', async () => {
    const ids = await requestIds(ctx.db);
    for (const [role, who] of Object.entries(ROLES)) {
      const res = await api(ctx.app).get(
        `/v1/requests/${ids[1001]}/duplicate-hint`,
        await token(who),
      );
      expect(res.status, role).toBe(role === 'manager' ? 200 : 403);
    }
    // Omar manages the other building: Maple Court's request does not exist for him.
    const res = await api(ctx.app).get(
      `/v1/requests/${ids[1001]}/duplicate-hint`,
      await token('omar'),
    );
    expect(res.status).toBe(404);
  });

  it('without AI, flags near-identical wording from earlier in the same building', async () => {
    const ids = await requestIds(ctx.db);
    const id = await report(
      'ben',
      'Kitchen tap keeps dripping',
      'The kitchen tap keeps dripping all day',
    );
    const res = await api(ctx.app).get(`/v1/requests/${id}/duplicate-hint`, await token('maya'));
    expect(res.json).toMatchObject({
      hint: { request: { id: ids[1001], ref: 'BD-1001' }, source: 'similarity' },
    });
  });

  it('with AI, lets the model pick among candidates and keeps the answer', async () => {
    await turnOn();
    const ids = await requestIds(ctx.db);
    const id = await report('ben', 'Tap in kitchen drips', 'Kitchen tap is dripping constantly');
    ctx.ai.reply = () => ({ match: 1, reason: 'Both describe the dripping kitchen tap.' });
    const t = await token('maya');
    const first = await api(ctx.app).get(`/v1/requests/${id}/duplicate-hint`, t);
    expect(first.json).toMatchObject({
      hint: {
        request: { id: ids[1001] },
        reason: 'Both describe the dripping kitchen tap.',
        source: 'ai',
      },
    });
    expect(ctx.ai.asked[0]?.input).not.toMatch(/Ana|Ben|Silva|Carter/);
    await api(ctx.app).get(`/v1/requests/${id}/duplicate-hint`, t);
    expect(ctx.ai.asked).toHaveLength(1);
  });

  it('with AI saying none match, shows nothing', async () => {
    await turnOn();
    const id = await report(
      'ben',
      'Kitchen tap keeps dripping',
      'The kitchen tap keeps dripping all day',
    );
    ctx.ai.reply = () => ({ match: 0, reason: 'Different flats, separate taps.' });
    const res = await api(ctx.app).get(`/v1/requests/${id}/duplicate-hint`, await token('maya'));
    expect(res.json).toEqual({ hint: null });
  });

  it('does not keep the result of a failed AI call', async () => {
    await turnOn();
    const id = await report(
      'ben',
      'Kitchen tap keeps dripping',
      'The kitchen tap keeps dripping all day',
    );
    ctx.ai.reply = () => {
      throw new Error('down');
    };
    const t = await token('maya');
    const res = await api(ctx.app).get(`/v1/requests/${id}/duplicate-hint`, t);
    expect((res.json as { hint: { source: string } }).hint.source).toBe('similarity');
    const kept = await ctx.db.execute(sql`select count(*)::int as n from duplicate_hints`);
    expect(kept.rows[0]).toEqual({ n: 0 });
  });
});

describe('staff helpers', () => {
  const paths = (id: string) => [`/v1/requests/${id}/ai/summary`, `/v1/requests/${id}/ai/reply`];

  it('are for staff who can see the request', async () => {
    await turnOn();
    ctx.ai.reply = (task) =>
      task.name === 'request_summary'
        ? { summary: 'Tap drips.' }
        : { text: 'Thanks, Tom is on it.' };
    const ids = await requestIds(ctx.db);
    for (const path of paths(ids[1001] as string)) {
      for (const [role, who] of Object.entries(ROLES)) {
        const res = await api(ctx.app).post(path, {}, await token(who));
        expect(res.status, `${role} ${path}`).toBe(
          role === 'manager' || role === 'technician' ? 200 : 403,
        );
      }
      // Priya is not assigned to BD-1001.
      expect((await api(ctx.app).post(path, {}, await token('priya'))).status).toBe(404);
    }
  });

  it('send the timeline with roles instead of names or contact details', async () => {
    await turnOn();
    ctx.ai.reply = () => ({ summary: 'Tap drips; technician assigned.' });
    const ids = await requestIds(ctx.db);
    const res = await api(ctx.app).post(
      `/v1/requests/${ids[1001]}/ai/summary`,
      {},
      await token('maya'),
    );
    expect(res.json).toEqual({ summary: 'Tap drips; technician assigned.' });
    const input = ctx.ai.asked[0]?.input ?? '';
    expect(input).toContain('Kitchen tap keeps dripping');
    expect(input).toMatch(/Tenant|Manager|Technician/);
    expect(input).not.toMatch(/Ana|Silva|Tom|Okafor|Maya|@example\.com/);
  });

  it('say so when switched off (409) or when the provider fails (502)', async () => {
    const ids = await requestIds(ctx.db);
    const t = await token('maya');
    const off = await api(ctx.app).post(`/v1/requests/${ids[1001]}/ai/reply`, {}, t);
    expect(off.status).toBe(409);
    await turnOn();
    ctx.ai.reply = () => {
      throw new Error('down');
    };
    const failed = await api(ctx.app).post(`/v1/requests/${ids[1001]}/ai/reply`, {}, t);
    expect(failed.status).toBe(502);
  });
});

describe('failure reasons', () => {
  it('explain common failures without repeating the provider message', async () => {
    const { failureReason, TIMEOUT_MS } = await import('../src/ai/providers');
    class APIConnectionTimeoutError extends Error {}
    expect(failureReason(new APIConnectionTimeoutError('x'), 'local')).toContain(
      `${TIMEOUT_MS.local / 1000} seconds`,
    );
    expect(failureReason(Object.assign(new Error('bad key sk-1'), { status: 401 }), 'openai')).toBe(
      'The provider refused the API key.',
    );
    expect(failureReason(Object.assign(new Error('nope'), { status: 404 }), 'gemini')).toMatch(
      /model name/,
    );
    expect(failureReason(new SyntaxError('Unexpected token'), 'local')).toMatch(/expected format/);
  });
});

describe('reply drafts', () => {
  it('never see staff-only notes, while the staff summary does', async () => {
    await turnOn();
    const ids = await requestIds(ctx.db);
    const t = await token('maya');
    const note = await api(ctx.app).post(
      `/v1/requests/${ids[1001]}/comments`,
      { body: 'Tenant may have caused the blockage', internal: true },
      t,
    );
    expect(note.status).toBe(201);
    ctx.ai.reply = (task) =>
      task.name === 'reply_draft' ? { text: 'Tom is on it today.' } : { summary: 'Tap repair.' };
    expect((await api(ctx.app).post(`/v1/requests/${ids[1001]}/ai/reply`, {}, t)).status).toBe(200);
    expect((await api(ctx.app).post(`/v1/requests/${ids[1001]}/ai/summary`, {}, t)).status).toBe(
      200,
    );
    const input = (name: string) => String(ctx.ai.asked.find((a) => a.name === name)?.input ?? '');
    expect(input('reply_draft')).not.toContain('blockage');
    expect(input('request_summary')).toContain('blockage');
  });
});

describe('duplicate hints after an edit', () => {
  it('are checked again once the tenant rewrites the report', async () => {
    await turnOn();
    await report('ana', 'Kitchen sink leaking', 'Water drips under the kitchen sink.');
    const b = await report(
      'ana',
      'Sink leaking in kitchen',
      'Water is dripping under my kitchen sink.',
    );
    const m = await token('maya');
    ctx.ai.reply = () => ({ match: 1, reason: 'Same leak under the sink.' });
    const first = await api(ctx.app).get(`/v1/requests/${b}/duplicate-hint`, m);
    expect((first.json as { hint: unknown }).hint).not.toBeNull();
    expect(ctx.ai.asked).toHaveLength(1);

    const edit = await api(ctx.app).patch(
      `/v1/requests/${b}`,
      {
        title: 'Kitchen sink leak is worse',
        description: 'Water now drips under the kitchen sink all day.',
      },
      await token('ana'),
    );
    expect(edit.status).toBe(200);
    ctx.ai.reply = () => ({ match: 0, reason: 'Different problem.' });
    const again = await api(ctx.app).get(`/v1/requests/${b}/duplicate-hint`, m);
    expect((again.json as { hint: unknown }).hint).toBeNull();
    expect(ctx.ai.asked).toHaveLength(2);
  });
});

describe('admin and building data', () => {
  it('gets nothing from building pages, photos or live updates', async () => {
    const { canSee } = await import('../src/realtime/hub');
    const t = await token('asha');
    for (const path of ['/v1/staff', '/v1/stats', '/v1/dashboard', '/v1/invites']) {
      expect((await api(ctx.app).get(path, t)).status, path).toBe(403);
    }
    const list = await api(ctx.app).get('/v1/requests', t);
    expect((list.json as { items: unknown[] }).items).toEqual([]);
    const ids = await requestIds(ctx.db);
    const photo = await api(ctx.app).get(
      `/v1/requests/${ids[1001]}/attachments/${randomUUID()}`,
      t,
    );
    expect(photo.status).toBe(404);
    const id = randomUUID();
    const admin = {
      id,
      role: 'admin' as const,
      name: 'Admin',
      email: 'admin@example.com',
      unit: null,
      buildingIds: [id],
    };
    const change = {
      eventId: id,
      requestId: id,
      type: 'comment',
      visibility: 'all' as const,
      buildingId: id,
      tenantId: id,
      assigneeId: null,
    };
    expect(canSee(admin, change)).toBe(false);
  });
});
