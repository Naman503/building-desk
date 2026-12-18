import { describe, expect, it } from 'vitest';
import { api, loginAs, setupTestApp } from './helpers';

// No AI_KEYS_SECRET, and an Anthropic key in the environment.
const ctx = setupTestApp({ ANTHROPIC_API_KEY: 'sk-ant-from-the-environment-0000' });

describe('when keys come from the environment', () => {
  it('keeps the environment key and refuses to store keys without a secret', async () => {
    const t = (await loginAs(ctx.app, 'asha')).accessToken;
    const settings = (await api(ctx.app).get('/v1/admin/ai', t)).json;
    expect(settings.keyStorage).toBe(false);
    expect(
      settings.providers.find((p: { provider: string }) => p.provider === 'anthropic'),
    ).toMatchObject({ configured: true, keySource: 'env', keyHint: null });
    expect(JSON.stringify(settings)).not.toContain('from-the-environment');

    const apiKey = 'sk-ant-replacement-key-0123456789';
    const envWins = await api(ctx.app).put('/v1/admin/ai/keys/anthropic', { apiKey }, t);
    expect(envWins.status).toBe(409);
    expect(envWins.json.code).toBe('key_set_by_environment');
    const noSecret = await api(ctx.app).put('/v1/admin/ai/keys/openai', { apiKey }, t);
    expect(noSecret.status).toBe(409);
    expect(noSecret.json.code).toBe('key_storage_off');
    // Removing needs no secret: an old saved key can always be cleared.
    expect((await api(ctx.app).delete('/v1/admin/ai/keys/openai', t)).status).toBe(404);
  });
});
