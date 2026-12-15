import { describe, expect, it } from 'vitest';
import { DEMO_USERS } from '../src/db/seed-data';
import { api, setupTestApp } from './helpers';

const ctx = setupTestApp({ TRUST_PROXY: 'true' });

describe('behind a trusted proxy', () => {
  it('uses the address the proxy appended, so a spoofed X-Forwarded-For cannot dodge the IP limit', async () => {
    const attempt = (i: number) =>
      api(ctx.app).post(
        '/v1/auth/login',
        { email: `user${i}@example.com`, password: 'wrong-pass' },
        undefined,
        // The client sends a fake first entry; the proxy appends the real address last.
        { 'x-forwarded-for': `1.2.3.${i}, 203.0.113.7` },
      );
    for (let i = 0; i < 30; i++) expect((await attempt(i)).status).toBe(401);
    expect((await attempt(99)).status).toBe(429);
  });

  it('caps guesses for one email across many IPs', async () => {
    const attempt = (ip: string) =>
      api(ctx.app).post(
        '/v1/auth/login',
        { email: DEMO_USERS.ana.email, password: 'wrong-pass' },
        undefined,
        { 'x-forwarded-for': ip },
      );
    for (let i = 0; i < 20; i++) expect((await attempt(`10.0.0.${i}`)).status).toBe(401);
    expect((await attempt('10.0.1.1')).status).toBe(429);
  });

  it('still lets other clients in', async () => {
    const res = await api(ctx.app).post(
      '/v1/auth/login',
      { email: DEMO_USERS.ana.email, password: 'wrong-pass' },
      undefined,
      { 'x-forwarded-for': '198.51.100.1' },
    );
    expect(res.status).toBe(401);
  });
});
