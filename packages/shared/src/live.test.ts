import { describe, expect, it, vi } from 'vitest';
import { connectLive, createSseParser, type LiveEvent, type LiveStatus } from './live';

describe('createSseParser', () => {
  it('joins messages split across chunks and skips comments', () => {
    const parse = createSseParser();
    expect(parse('event: request\nda')).toEqual([]);
    expect(parse('ta: {"a":1}\nid: 7\n\n: ping\n\nevent: ready\r\ndata: {}\r\n\r\n')).toEqual([
      { event: 'request', data: '{"a":1}', id: '7' },
      { event: 'ready', data: '{}', id: undefined },
    ]);
  });
});

const encoder = new TextEncoder();

/** A response whose body is the given SSE text, optionally left open. */
function sse(text: string, keepOpen = false, contentType = 'text/event-stream') {
  return {
    status: 200,
    ok: true,
    headers: new Headers({ 'content-type': contentType }),
    body: new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode(text));
        if (!keepOpen) controller.close();
      },
    }),
  };
}
const status = (code: number) => ({
  status: code,
  ok: code < 400,
  headers: new Headers(),
  body: null,
});

function harness(
  responses: ReturnType<typeof sse | typeof status>[],
  refreshResults: boolean[] = [],
  minHealthyMs = 0,
) {
  const events: LiveEvent[] = [];
  const statuses: LiveStatus[] = [];
  const tokens: string[] = [];
  let tokenNumber = 1;
  const fetch = vi.fn(async (_url: string, init: { headers: Record<string, string> }) => {
    tokens.push(init.headers.authorization ?? '');
    const next = responses.shift();
    if (!next) return new Promise<never>(() => {});
    return next;
  });
  const refresh = vi.fn(async () => {
    tokenNumber++;
    return refreshResults.shift() ?? true;
  });
  const stop = connectLive({
    url: '/v1/events',
    fetch,
    getAccessToken: () => `t${tokenNumber}`,
    refresh,
    onEvent: (e) => events.push(e),
    onStatus: (s) => statuses.push(s),
    minDelayMs: 5,
    maxDelayMs: 20,
    minHealthyMs,
  });
  return { events, statuses, tokens, fetch, refresh, stop };
}

const until = (check: () => boolean) =>
  vi.waitFor(() => expect(check()).toBe(true), { timeout: 1000 });

describe('connectLive', () => {
  it('sends the token in a header and reports request changes', async () => {
    const h = harness([
      sse(
        'event: ready\ndata: {}\n\nevent: request\ndata: {"requestId":"r1","type":"comment"}\n\n',
        true,
      ),
    ]);
    await until(() => h.events.length === 1);
    expect(h.tokens).toEqual(['Bearer t1']);
    expect(h.events).toEqual([{ type: 'request', requestId: 'r1', change: 'comment' }]);
    expect(h.statuses).toContain('live');
    h.stop();
  });

  it('reconnects when the stream ends and asks for a resync, since changes may have been missed', async () => {
    const h = harness([sse('event: ready\ndata: {}\n\n'), sse('event: ready\ndata: {}\n\n', true)]);
    await until(() => h.events.length === 1);
    expect(h.events).toEqual([{ type: 'resync' }]);
    expect(h.fetch).toHaveBeenCalledTimes(2);
    h.stop();
  });

  it('refreshes the token after a 401 and retries with the new one', async () => {
    const h = harness([status(401), sse('event: ready\ndata: {}\n\n', true)]);
    await until(() => h.statuses.includes('live'));
    expect(h.refresh).toHaveBeenCalledTimes(1);
    expect(h.tokens).toEqual(['Bearer t1', 'Bearer t2']);
    h.stop();
  });

  it('stops for good when the session cannot be refreshed', async () => {
    const h = harness(
      [sse('event: ready\ndata: {}\n\nevent: session_ended\ndata: {}\n\n', true)],
      [false],
    );
    await until(() => h.statuses.at(-1) === 'offline' && h.refresh.mock.calls.length === 1);
    await new Promise((r) => setTimeout(r, 50));
    expect(h.fetch).toHaveBeenCalledTimes(1);
  });

  it('keeps trying when no token can be had yet (offline at launch), and stops when signed out', async () => {
    const fetch = vi.fn(async () => sse('event: ready\ndata: {}\n\n', true));
    const statuses: LiveStatus[] = [];
    let attempts = 0;
    const stop = connectLive({
      url: '/v1/events',
      fetch,
      getAccessToken: async () => {
        attempts++;
        if (attempts < 3) throw new Error('offline');
        return 't1';
      },
      refresh: async () => true,
      onEvent: () => {},
      onStatus: (s) => statuses.push(s),
      minDelayMs: 5,
      maxDelayMs: 20,
    });
    await until(() => statuses.includes('live'));
    expect(attempts).toBe(3);
    stop();

    const signedOut = vi.fn();
    connectLive({
      url: '/v1/events',
      fetch: signedOut,
      getAccessToken: async () => null,
      refresh: async () => true,
      onEvent: () => {},
    });
    await new Promise((r) => setTimeout(r, 20));
    expect(signedOut).not.toHaveBeenCalled();
  });

  it('backs off after network errors and server errors', async () => {
    const h = harness([status(503), status(502), sse('event: ready\ndata: {}\n\n', true)]);
    await until(() => h.statuses.includes('live'));
    expect(h.statuses.filter((s) => s === 'offline')).toHaveLength(2);
    h.stop();
  });

  it('backs off when a 200 response is not an event stream (a proxy or captive portal page)', async () => {
    const h = harness([
      sse('<html>Sign in to Wi-Fi</html>', false, 'text/html'),
      sse('<html>Sign in to Wi-Fi</html>', false, 'text/html'),
      sse('event: ready\ndata: {}\n\n', true),
    ]);
    await until(() => h.statuses.includes('live'));
    expect(h.statuses.filter((s) => s === 'offline')).toHaveLength(2);
    h.stop();
  });

  it('backs off instead of looping when streams keep ending right away', async () => {
    const h = harness(
      [sse('event: ready\ndata: {}\n\n'), sse(''), sse('event: ready\ndata: {}\n\n', true)],
      [],
      10_000,
    );
    await until(() => h.fetch.mock.calls.length === 3);
    expect(h.statuses.filter((s) => s === 'offline')).toHaveLength(2);
    h.stop();
  });
});
