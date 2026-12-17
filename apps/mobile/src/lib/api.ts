import {
  type TokenResponse,
  tokenResponseSchema,
  type User,
  userSchema,
} from '@building-desk/shared';
import * as SecureStore from 'expo-secure-store';
import { apiBaseUrl } from './config';
import { recordResponseTime } from './connection';

/** An error the API described with application/problem+json, or a network failure (status 0). */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly fieldErrors: { path: string; message: string }[] = [],
  ) {
    super(message);
  }
  get isNetwork() {
    return this.status === 0;
  }
}

const REFRESH_KEY = 'bd.refreshToken';
const USER_KEY = 'bd.user';
const TIMEOUT_MS = 15_000;

/**
 * The refresh token is stored in the Keychain (iOS) or Keystore (Android), readable only
 * while the device is unlocked. The access token lives in memory and is never persisted.
 */
const secureOptions: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};

let accessToken: string | null = null;

/** The in-memory access token, for the live updates stream. */
export const currentAccessToken = () => accessToken;
let refreshing: Promise<TokenResponse | null> | null = null;
/**
 * Bumped on every sign-in and sign-out. A refresh that was already in flight compares it before
 * saving its result, so it can never sign a tenant back in after they signed out.
 */
let generation = 0;
type Listener = (session: TokenResponse | null) => void;
const listeners = new Set<Listener>();

export function onSessionChange(l: Listener) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

async function setSession(session: TokenResponse | null) {
  accessToken = session?.accessToken ?? null;
  if (session) {
    if (session.refreshToken)
      await SecureStore.setItemAsync(REFRESH_KEY, session.refreshToken, secureOptions);
    await SecureStore.setItemAsync(USER_KEY, JSON.stringify(session.user), secureOptions);
  } else {
    await SecureStore.deleteItemAsync(REFRESH_KEY, secureOptions);
    await SecureStore.deleteItemAsync(USER_KEY, secureOptions);
  }
  if (!session) lastRead.clear();
  for (const l of listeners) l(session);
}

/**
 * The profile saved at the last successful sign-in or refresh, if a session is still stored.
 * Lets the app open offline: the tenant can queue reports, and the tokens are refreshed on the
 * first request that reaches the server.
 */
export async function storedUser(): Promise<User | null> {
  const [token, raw] = await Promise.all([
    SecureStore.getItemAsync(REFRESH_KEY, secureOptions),
    SecureStore.getItemAsync(USER_KEY, secureOptions),
  ]);
  if (!token || !raw) return null;
  const parsed = userSchema.safeParse(JSON.parse(raw));
  return parsed.success ? parsed.data : null;
}

async function request(path: string, init: RequestInit, timeoutMs = TIMEOUT_MS): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const started = Date.now();
  try {
    const res = await fetch(`${apiBaseUrl()}${path}`, { ...init, signal: controller.signal });
    // Small reads tell how fast the connection is; uploads would make it look slower than it is.
    if (!(init.body instanceof FormData)) recordResponseTime(Date.now() - started);
    return res;
  } catch {
    throw new ApiError(
      0,
      'network_error',
      'No connection to Building Desk. Check your internet and try again.',
    );
  } finally {
    clearTimeout(timer);
  }
}

async function parseError(res: Response): Promise<ApiError> {
  const body = await res.json().catch(() => null);
  if (body && typeof body.code === 'string') {
    return new ApiError(
      res.status,
      body.code,
      body.title ?? 'Something went wrong',
      body.errors ?? [],
    );
  }
  return new ApiError(res.status, 'http_error', 'Something went wrong. Try again.');
}

async function authenticate(path: string, body: unknown) {
  const res = await request(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ...(body as object), client: 'mobile' }),
  });
  if (!res.ok) throw await parseError(res);
  const session = await readSession(res);
  generation++;
  if (session.user.role !== 'tenant') {
    await request('/v1/auth/logout', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ refreshToken: session.refreshToken }),
    }).catch(() => {});
    throw new ApiError(
      403,
      'tenant_only',
      'This app is for tenants. Building staff use the web portal.',
    );
  }
  await setSession(session);
  return session;
}

/** Token responses are checked, since the profile in them is stored and trusted offline. */
async function readSession(res: Response): Promise<TokenResponse> {
  const parsed = tokenResponseSchema.safeParse(await res.json().catch(() => null));
  if (!parsed.success) {
    throw new ApiError(res.status, 'invalid_response', 'Something went wrong. Try again.');
  }
  return parsed.data;
}

export const signIn = (email: string, password: string) =>
  authenticate('/v1/auth/login', { email, password });

export const acceptInvite = (code: string, email: string, password: string) =>
  authenticate('/v1/auth/invites/accept', { code, email, password });

/**
 * Exchanges the stored refresh token for new tokens. Callers share one in-flight refresh,
 * so parallel requests never present the same token twice.
 */
export function refreshSession(): Promise<TokenResponse | null> {
  refreshing ??= (async () => {
    const started = generation;
    try {
      const stored = await SecureStore.getItemAsync(REFRESH_KEY, secureOptions);
      if (!stored) {
        await setSession(null);
        return null;
      }
      const res = await request('/v1/auth/refresh', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ refreshToken: stored }),
      });
      if (started !== generation) return null;
      if (res.status === 401) {
        // The session ended on the server. Reports saved offline stay encrypted on the device
        // under this tenant's id and are sent after they sign in again.
        await setSession(null);
        return null;
      }
      if (!res.ok) throw await parseError(res);
      const session = await readSession(res);
      if (started !== generation) return null;
      await setSession(session);
      return session;
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

export async function signOut() {
  generation++;
  // Logout revokes the whole session family, so even a token rotated by a refresh that was
  // still in flight stops working.
  const stored = await SecureStore.getItemAsync(REFRESH_KEY, secureOptions);
  if (stored) {
    await request('/v1/auth/logout', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ refreshToken: stored }),
    }).catch(() => {});
  }
  await setSession(null);
}

type Options = {
  method?: string;
  /** JSON-encoded, except FormData, which is sent as multipart as it is. */
  body?: unknown;
  headers?: Record<string, string>;
  /** For slow requests such as photo uploads on mobile data. */
  timeoutMs?: number;
};

/**
 * The last body of each read, with its ETag, so the server can answer "not modified" with an
 * empty 304 instead of sending the same data again. Kept in memory only and cleared on sign-out.
 */
const lastRead = new Map<string, { etag: string; body: unknown }>();
const LAST_READ_LIMIT = 50;

export async function api<T>(path: string, opts: Options = {}, retried = false): Promise<T> {
  if (!accessToken && !retried) await refreshSession();
  const headers: Record<string, string> = { ...opts.headers };
  if (accessToken) headers.authorization = `Bearer ${accessToken}`;
  const isForm = opts.body instanceof FormData;
  if (opts.body !== undefined && !isForm) headers['content-type'] = 'application/json';
  const isRead = (opts.method ?? 'GET') === 'GET';
  const known = isRead ? lastRead.get(path) : undefined;
  if (known) headers['if-none-match'] = known.etag;

  const res = await request(
    `/v1${path}`,
    {
      method: opts.method ?? 'GET',
      headers,
      body: isForm
        ? (opts.body as FormData)
        : opts.body === undefined
          ? undefined
          : JSON.stringify(opts.body),
    },
    opts.timeoutMs,
  );
  if (res.status === 401 && !retried) {
    const session = await refreshSession();
    if (session) return api<T>(path, opts, true);
  }
  if (res.status === 304 && known) return known.body as T;
  if (!res.ok) throw await parseError(res);
  if (res.status === 204) return undefined as T;
  const body = (await res.json()) as T;
  const etag = isRead ? res.headers.get('etag') : null;
  if (etag) {
    lastRead.delete(path);
    lastRead.set(path, { etag, body });
    // Oldest first: drop the reads not made for longest.
    if (lastRead.size > LAST_READ_LIMIT) lastRead.delete(lastRead.keys().next().value as string);
  }
  return body;
}
