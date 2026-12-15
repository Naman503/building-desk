import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, api, currentAccessToken, login, refreshSession } from './api';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const session = (token: string) => ({
  accessToken: token,
  accessTokenExpiresAt: new Date().toISOString(),
  user: {
    id: 'u1',
    email: 'm@example.com',
    name: 'M',
    role: 'manager',
    unit: null,
    buildingIds: [],
  },
});

describe('api client', () => {
  const fetchMock = vi.fn<typeof fetch>();
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('sends the access token and parses problem+json errors', async () => {
    fetchMock.mockResolvedValueOnce(json(200, session('t1')));
    await login('m@example.com', 'pw');
    fetchMock.mockResolvedValueOnce(
      json(409, { code: 'invalid_transition', title: 'Cannot move it' }),
    );

    const err = await api('/requests/x/transitions', {
      method: 'POST',
      body: { to: 'closed' },
    }).catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({
      status: 409,
      code: 'invalid_transition',
      message: 'Cannot move it',
    });
    const [, init] = fetchMock.mock.calls[1] ?? [];
    expect((init?.headers as Record<string, string> | undefined)?.authorization).toBe('Bearer t1');
  });

  it('refreshes once on 401 and retries with the new token', async () => {
    fetchMock
      .mockResolvedValueOnce(json(401, { code: 'token_expired', title: 'Session expired' }))
      .mockResolvedValueOnce(json(200, session('t2')))
      .mockResolvedValueOnce(json(200, { ok: true }));

    await expect(api('/stats')).resolves.toEqual({ ok: true });
    expect(fetchMock.mock.calls[1]?.[0]).toBe('/v1/auth/refresh');
    const retry = fetchMock.mock.calls[2]?.[1];
    expect((retry?.headers as Record<string, string> | undefined)?.authorization).toBe('Bearer t2');
  });

  it('shares one refresh between concurrent requests', async () => {
    fetchMock.mockImplementation(async (input) => {
      if (input === '/v1/auth/refresh') return json(200, session('t3'));
      const auth = (fetchMock.mock.lastCall?.[1]?.headers as Record<string, string> | undefined)
        ?.authorization;
      return auth === 'Bearer t3'
        ? json(200, {})
        : json(401, { code: 'token_expired', title: 'x' });
    });
    await Promise.all([api('/a'), api('/b'), api('/c')]);
    expect(fetchMock.mock.calls.filter(([u]) => u === '/v1/auth/refresh')).toHaveLength(1);
  });

  it('turns a network failure into a readable error', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await expect(api('/requests')).rejects.toMatchObject({ code: 'network_error' });
  });

  it('keeps the session when the refresh endpoint has a server error', async () => {
    fetchMock.mockResolvedValueOnce(json(200, session('t1')));
    await login('m@example.com', 'pw');
    fetchMock.mockResolvedValueOnce(json(503, { code: 'unavailable', title: 'Down' }));

    await expect(refreshSession()).resolves.toBeNull();
    expect(currentAccessToken()).toBe('t1');

    fetchMock.mockResolvedValueOnce(json(401, { code: 'invalid_token', title: 'Invalid' }));
    await expect(refreshSession()).resolves.toBeNull();
    expect(currentAccessToken()).toBeNull();
  });
});
