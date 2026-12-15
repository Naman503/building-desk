/**
 * Client for the live updates stream (GET /v1/events), shared by the portal and the app.
 * It authenticates with the normal bearer header through a streaming fetch, so tokens never
 * appear in a URL, and it reconnects on its own.
 */

export type SseMessage = { event: string; data: string; id?: string };

/** Incremental Server-Sent Events parser: feed it text chunks, get complete messages back. */
export function createSseParser() {
  let buffer = '';
  return (chunk: string): SseMessage[] => {
    buffer += chunk.replace(/\r\n?/g, '\n');
    const messages: SseMessage[] = [];
    let end = buffer.indexOf('\n\n');
    while (end !== -1) {
      const block = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      let event = 'message';
      let id: string | undefined;
      const data: string[] = [];
      for (const line of block.split('\n')) {
        if (!line || line.startsWith(':')) continue;
        const colon = line.indexOf(':');
        const field = colon === -1 ? line : line.slice(0, colon);
        const value = colon === -1 ? '' : line.slice(colon + 1).replace(/^ /, '');
        if (field === 'event') event = value;
        else if (field === 'data') data.push(value);
        else if (field === 'id') id = value;
      }
      if (data.length > 0) messages.push({ event, data: data.join('\n'), id });
      end = buffer.indexOf('\n\n');
    }
    return messages;
  };
}

/** `request`: refetch that request. `resync`: changes may have been missed; refetch everything shown. */
export type LiveEvent = { type: 'request'; requestId: string; change: string } | { type: 'resync' };
export type LiveStatus = 'connecting' | 'live' | 'offline';

type FetchLike = (
  url: string,
  init: { headers: Record<string, string>; signal: AbortSignal },
) => Promise<{
  status: number;
  ok: boolean;
  body: ReadableStream<Uint8Array> | null;
}>;

export type LiveOptions = {
  url: string;
  fetch: FetchLike;
  /** The current access token, or null when signed out (which stops the connection). */
  getAccessToken: () => string | null | Promise<string | null>;
  /** Called on 401 or a signed-out session: refresh the token, and say whether that worked. */
  refresh: () => Promise<boolean>;
  onEvent: (event: LiveEvent) => void;
  onStatus?: (status: LiveStatus) => void;
  minDelayMs?: number;
  maxDelayMs?: number;
};

/** Connects and keeps the stream open until the returned function is called. */
export function connectLive(options: LiveOptions): () => void {
  const { minDelayMs = 1000, maxDelayMs = 30_000 } = options;
  const controller = new AbortController();
  let stopped = false;
  let delay = minDelayMs;
  let everLive = false;
  let unauthorizedInARow = 0;

  const sleep = (ms: number) =>
    new Promise<void>((resolve) => {
      const t = setTimeout(resolve, ms);
      controller.signal.addEventListener('abort', () => {
        clearTimeout(t);
        resolve();
      });
    });
  const backoff = async () => {
    options.onStatus?.('offline');
    await sleep(delay);
    delay = Math.min(delay * 2, maxDelayMs);
  };

  /** Reads one connection to its end. Returns 'refresh' when the session needs refreshing. */
  async function readStream(body: ReadableStream<Uint8Array>): Promise<'ended' | 'refresh'> {
    const reader = body.getReader();
    const decoder = new TextDecoder();
    const parse = createSseParser();
    try {
      while (!stopped) {
        const { done, value } = await reader.read();
        if (done) return 'ended';
        for (const message of parse(decoder.decode(value, { stream: true }))) {
          if (message.event === 'ready') {
            options.onStatus?.('live');
            delay = minDelayMs;
            // Anything that changed while we were disconnected was not streamed.
            if (everLive) options.onEvent({ type: 'resync' });
            everLive = true;
          } else if (message.event === 'request') {
            const data = JSON.parse(message.data) as { requestId: string; type: string };
            options.onEvent({ type: 'request', requestId: data.requestId, change: data.type });
          } else if (message.event === 'resync') {
            options.onEvent({ type: 'resync' });
          } else if (message.event === 'session_ended') {
            return 'refresh';
          }
        }
      }
      return 'ended';
    } finally {
      reader.cancel().catch(() => {});
    }
  }

  (async () => {
    while (!stopped) {
      options.onStatus?.('connecting');
      const token = await options.getAccessToken();
      if (!token || stopped) break;
      let response: Awaited<ReturnType<FetchLike>>;
      try {
        response = await options.fetch(options.url, {
          headers: { authorization: `Bearer ${token}`, accept: 'text/event-stream' },
          signal: controller.signal,
        });
      } catch {
        if (stopped) break;
        await backoff();
        continue;
      }
      if (response.status === 401) {
        // A fresh token rejected again: slow down instead of looping on refresh.
        if (++unauthorizedInARow > 1) await backoff();
        if (stopped || !(await options.refresh())) break;
        continue;
      }
      unauthorizedInARow = 0;
      if (!response.ok || !response.body) {
        await backoff();
        continue;
      }
      let outcome: 'ended' | 'refresh';
      try {
        outcome = await readStream(response.body);
      } catch {
        if (stopped) break;
        await backoff();
        continue;
      }
      if (outcome === 'refresh' && !(await options.refresh())) break;
      // A normal end means the access token expired: reconnect at once with a fresh one.
    }
    options.onStatus?.('offline');
  })();

  return () => {
    stopped = true;
    controller.abort();
  };
}
