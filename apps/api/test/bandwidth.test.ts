import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { loginAs, setupTestApp } from './helpers';

const ctx = setupTestApp();

describe('smaller responses for slow connections', () => {
  it('gzips JSON for clients that accept it', async () => {
    const { accessToken } = await loginAs(ctx.app, 'maya');
    const res = await ctx.app.request('/v1/requests?limit=50', {
      headers: { authorization: `Bearer ${accessToken}`, 'accept-encoding': 'gzip' },
    });
    expect(res.headers.get('content-encoding')).toBe('gzip');
    const body = Buffer.from(await res.arrayBuffer());
    const json = JSON.parse(gunzipSync(body).toString('utf8'));
    expect(json.items.length).toBeGreaterThan(0);
    expect(body.length).toBeLessThan(gunzipSync(body).length / 2);
  });

  it('answers 304 with no body when the client already has the data', async () => {
    const { accessToken } = await loginAs(ctx.app, 'ana');
    const auth = { authorization: `Bearer ${accessToken}` };
    const first = await ctx.app.request('/v1/requests', { headers: auth });
    const tag = first.headers.get('etag');
    expect(tag).toBeTruthy();
    expect(first.headers.get('cache-control')).toBe('private, no-cache');

    const again = await ctx.app.request('/v1/requests', {
      headers: { ...auth, 'if-none-match': tag as string },
    });
    expect(again.status).toBe(304);
    expect(await again.text()).toBe('');
  });

  it('sends the full body again once the data changed', async () => {
    const { accessToken } = await loginAs(ctx.app, 'ana');
    const auth = { authorization: `Bearer ${accessToken}` };
    const first = await ctx.app.request('/v1/requests', { headers: auth });
    await ctx.app.request('/v1/requests', {
      method: 'POST',
      headers: {
        ...auth,
        'content-type': 'application/json',
        'idempotency-key': crypto.randomUUID(),
      },
      body: JSON.stringify({
        title: 'Window will not close',
        description: 'The bedroom window handle spins without closing it.',
        category: 'other',
        urgency: 'low',
      }),
    });
    const after = await ctx.app.request('/v1/requests', {
      headers: { ...auth, 'if-none-match': first.headers.get('etag') as string },
    });
    expect(after.status).toBe(200);
  });

  it('never turns a record the caller may not see into a 304', async () => {
    const ana = await loginAs(ctx.app, 'ana');
    const ben = await loginAs(ctx.app, 'ben');
    const list = await ctx.app.request('/v1/requests', {
      headers: { authorization: `Bearer ${ben.accessToken}` },
    });
    const { items } = await list.json();
    const res = await ctx.app.request(`/v1/requests/${items[0].id}`, {
      headers: { authorization: `Bearer ${ana.accessToken}`, 'if-none-match': '*' },
    });
    expect(res.status).toBe(404);
  });
});
