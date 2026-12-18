import type { TokenResponse } from '@building-desk/shared';

/** An error the API described with application/problem+json. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly fieldErrors: { path: string; message: string }[] = [],
  ) {
    super(message);
  }
}

type SessionListener = (session: TokenResponse | null) => void;

/**
 * The access token lives only in memory. The refresh token is an httpOnly cookie the
 * browser sends to /v1/auth/* on its own, so page scripts can never read either one.
 */
let accessToken: string | null = null;
let refreshing: Promise<TokenResponse | null> | null = null;
const listeners = new Set<SessionListener>();

export function onSessionChange(listener: SessionListener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The in-memory access token, for the live updates stream. */
export const currentAccessToken = () => accessToken;

function setSession(session: TokenResponse | null) {
  accessToken = session?.accessToken ?? null;
  for (const l of listeners) l(session);
}

async function parseError(res: Response): Promise<ApiError> {
  const body = await res.json().catch(() => null);
  if (body && typeof body.code === 'string') {
    return new ApiError(res.status, body.code, body.title ?? 'Request failed', body.errors ?? []);
  }
  return new ApiError(res.status, 'http_error', 'Something went wrong. Try again.');
}

/** Exchanges the refresh cookie for a new access token. Concurrent callers share one request. */
export function refreshSession(): Promise<TokenResponse | null> {
  refreshing ??= (async () => {
    try {
      const res = await fetch('/v1/auth/refresh', { method: 'POST', credentials: 'same-origin' });
      // Only a refused session signs the user out; a server error is treated like a network
      // blip, so a brief outage does not log everyone out.
      if (res.status === 401 || res.status === 403) {
        setSession(null);
        return null;
      }
      if (!res.ok) return null;
      const session = (await res.json()) as TokenResponse;
      setSession(session);
      return session;
    } catch {
      return null;
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

export async function login(email: string, password: string) {
  const res = await fetch('/v1/auth/login', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password, client: 'web' }),
  });
  if (!res.ok) throw await parseError(res);
  const session = (await res.json()) as TokenResponse;
  // The portal is for staff. A tenant's session is ended right away and never becomes active here.
  if (session.user.role === 'tenant') {
    await fetch('/v1/auth/logout', { method: 'POST', credentials: 'same-origin' }).catch(() => {});
    throw new ApiError(
      403,
      'staff_only',
      'This portal is for building staff. Tenants use the Building Desk mobile app.',
    );
  }
  setSession(session);
  return session;
}

/** Create a staff or admin account from an invite code, then sign in with it. */
export async function acceptInvite(code: string, email: string, password: string) {
  const res = await fetch('/v1/auth/invites/accept', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ code, email, password, client: 'web' }),
  });
  if (!res.ok) throw await parseError(res);
  const session = (await res.json()) as TokenResponse;
  setSession(session);
  return session;
}

export async function logout() {
  await fetch('/v1/auth/logout', { method: 'POST', credentials: 'same-origin' }).catch(() => {});
  setSession(null);
}

type Options = {
  method?: string;
  /** JSON-encoded, except FormData, which is sent as multipart as it is. */
  body?: unknown;
  signal?: AbortSignal;
  /** `blob` for binary responses such as photos. */
  as?: 'json' | 'blob';
  headers?: Record<string, string>;
};

export async function api<T>(path: string, opts: Options = {}, retried = false): Promise<T> {
  const headers: Record<string, string> = { ...opts.headers };
  if (accessToken) headers.authorization = `Bearer ${accessToken}`;
  const isForm = opts.body instanceof FormData;
  if (opts.body !== undefined && !isForm) headers['content-type'] = 'application/json';

  let res: Response;
  try {
    res = await fetch(`/v1${path}`, {
      method: opts.method ?? 'GET',
      headers,
      body: isForm
        ? (opts.body as FormData)
        : opts.body === undefined
          ? undefined
          : JSON.stringify(opts.body),
      signal: opts.signal,
    });
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
    throw new ApiError(0, 'network_error', 'Cannot reach the server. Check your connection.');
  }

  if (res.status === 401 && !retried) {
    // The access token expired: refresh once, then retry.
    const session = await refreshSession();
    if (session) return api<T>(path, opts, true);
  }
  if (!res.ok) throw await parseError(res);
  if (res.status === 204) return undefined as T;
  if (opts.as === 'blob') return (await res.blob()) as T;
  return (await res.json()) as T;
}
