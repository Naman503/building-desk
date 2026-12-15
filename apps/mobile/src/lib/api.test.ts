import * as SecureStore from 'expo-secure-store';
import { ApiError, api, onSessionChange, refreshSession, signIn, signOut, storedUser } from './api';

jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'WHEN_UNLOCKED_THIS_DEVICE_ONLY',
    getItemAsync: jest.fn(async (k: string) => store.get(k) ?? null),
    setItemAsync: jest.fn(async (k: string, v: string) => void store.set(k, v)),
    deleteItemAsync: jest.fn(async (k: string) => void store.delete(k)),
  };
});
jest.mock('./config', () => ({ apiBaseUrl: () => 'http://api.test' }));

const tenant = {
  id: '00000000-0000-4000-8000-000000000001',
  email: 'ana@example.com',
  name: 'Ana',
  role: 'tenant',
  unit: null,
  buildingIds: [],
};

function session(n: number, user: object = tenant) {
  return {
    accessToken: `access-${n}`,
    accessTokenExpiresAt: new Date(Date.now() + 900_000).toISOString(),
    refreshToken: `refresh-${n}`,
    user,
  };
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const fetchMock = jest.fn<Promise<Response>, [string, RequestInit]>();
globalThis.fetch = fetchMock as unknown as typeof fetch;

beforeEach(async () => {
  fetchMock.mockReset();
  fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
  await signOut();
  fetchMock.mockReset();
  jest.mocked(SecureStore.setItemAsync).mockClear();
});

test('sign-in keeps the refresh token in the device keychain, never in plain storage', async () => {
  fetchMock.mockResolvedValueOnce(json(200, session(1)));
  await signIn('ana@example.com', 'secret-password-1');

  const [, init] = fetchMock.mock.calls[0] ?? [];
  expect(JSON.parse(String(init?.body))).toMatchObject({ client: 'mobile' });
  expect(SecureStore.setItemAsync).toHaveBeenCalledWith('bd.refreshToken', 'refresh-1', {
    keychainAccessible: 'WHEN_UNLOCKED_THIS_DEVICE_ONLY',
  });
});

test('staff accounts are turned away and their new session is revoked', async () => {
  fetchMock
    .mockResolvedValueOnce(json(200, session(1, { ...tenant, role: 'manager' })))
    .mockResolvedValueOnce(new Response(null, { status: 204 }));
  const seen: unknown[] = [];
  const off = onSessionChange((s) => seen.push(s));

  await expect(signIn('maya@example.com', 'secret-password-1')).rejects.toMatchObject({
    code: 'tenant_only',
  });
  expect(fetchMock.mock.calls[1]?.[0]).toBe('http://api.test/v1/auth/logout');
  expect(seen).toEqual([]);
  expect(SecureStore.setItemAsync).not.toHaveBeenCalled();
  off();
});

test('parallel requests that hit an expired token share one refresh', async () => {
  fetchMock.mockResolvedValueOnce(json(200, session(1)));
  await signIn('ana@example.com', 'secret-password-1');

  let refreshCalls = 0;
  fetchMock.mockImplementation(async (url, init) => {
    if (url.endsWith('/auth/refresh')) {
      refreshCalls++;
      return json(200, session(2));
    }
    const auth = (init.headers as Record<string, string>).authorization;
    return auth === 'Bearer access-2'
      ? json(200, { ok: true })
      : json(401, { code: 'token_expired', title: 'Expired' });
  });

  const results = await Promise.all([api('/requests'), api('/requests'), api('/stats')]);
  expect(results).toEqual([{ ok: true }, { ok: true }, { ok: true }]);
  expect(refreshCalls).toBe(1);
});

test('a rejected refresh token signs the tenant out and clears the keychain', async () => {
  fetchMock.mockResolvedValueOnce(json(200, session(1)));
  await signIn('ana@example.com', 'secret-password-1');
  fetchMock.mockResolvedValueOnce(json(401, { code: 'invalid_token', title: 'Invalid' }));

  await expect(refreshSession()).resolves.toBeNull();
  expect(SecureStore.deleteItemAsync).toHaveBeenCalledWith('bd.refreshToken', expect.anything());
  expect(await SecureStore.getItemAsync('bd.refreshToken')).toBeNull();
});

test('offline is reported as a network error, not a sign-out', async () => {
  fetchMock.mockResolvedValueOnce(json(200, session(1)));
  await signIn('ana@example.com', 'secret-password-1');
  fetchMock.mockRejectedValueOnce(new TypeError('Network request failed'));

  const err = await api('/requests').catch((e: unknown) => e);
  expect(err).toBeInstanceOf(ApiError);
  expect((err as ApiError).isNetwork).toBe(true);
  expect(await SecureStore.getItemAsync('bd.refreshToken')).toBe('refresh-1');
});

test('problem+json errors keep their code and field errors', async () => {
  fetchMock.mockResolvedValueOnce(json(200, session(1)));
  await signIn('ana@example.com', 'secret-password-1');
  fetchMock.mockResolvedValueOnce(
    json(400, {
      code: 'validation_failed',
      title: 'Invalid input',
      errors: [{ path: 'title', message: 'Too short' }],
    }),
  );

  await expect(api('/requests', { method: 'POST', body: {} })).rejects.toMatchObject({
    status: 400,
    code: 'validation_failed',
    fieldErrors: [{ path: 'title', message: 'Too short' }],
  });
});

test('the profile is kept with the session so the app can open offline, and goes on sign-out', async () => {
  fetchMock.mockResolvedValueOnce(json(200, session(1)));
  await signIn('ana@example.com', 'secret-password-1');
  expect(await storedUser()).toEqual(tenant);

  fetchMock.mockRejectedValueOnce(new TypeError('Network request failed'));
  await expect(refreshSession()).rejects.toMatchObject({ status: 0 });
  expect(await storedUser()).toEqual(tenant);

  fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
  await signOut();
  expect(await storedUser()).toBeNull();
});

test('a revoked session found at refresh also removes the stored profile', async () => {
  fetchMock.mockResolvedValueOnce(json(200, session(1)));
  await signIn('ana@example.com', 'secret-password-1');

  fetchMock.mockResolvedValueOnce(json(401, { type: 'about:blank', code: 'invalid_token' }));
  expect(await refreshSession()).toBeNull();
  expect(await storedUser()).toBeNull();
});

test('a refresh still in flight when the tenant signs out does not sign them back in', async () => {
  fetchMock.mockResolvedValueOnce(json(200, session(1)));
  await signIn('ana@example.com', 'secret-password-1');

  let answer: (res: Response) => void = () => {};
  fetchMock.mockImplementationOnce(() => new Promise((r) => (answer = r)));
  const refresh = refreshSession();
  await new Promise((r) => setTimeout(r, 0));

  fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
  await signOut();
  answer(json(200, session(2)));

  expect(await refresh).toBeNull();
  expect(await storedUser()).toBeNull();
  expect(await SecureStore.getItemAsync('bd.refreshToken')).toBeNull();
});

test('a token response that does not match the contract is refused', async () => {
  fetchMock.mockResolvedValueOnce(json(200, { accessToken: 'x', user: { role: 'tenant' } }));
  await expect(signIn('ana@example.com', 'secret-password-1')).rejects.toMatchObject({
    code: 'invalid_response',
  });
  expect(await storedUser()).toBeNull();
});
