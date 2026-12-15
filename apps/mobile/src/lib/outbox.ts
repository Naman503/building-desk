import type { CreateRequestBody, RequestDetail } from '@building-desk/shared';
import { ApiError } from './api';

/**
 * Reports written while offline. Each keeps the Idempotency-Key it was first sent with, so
 * however many times it is retried, the server creates it once.
 */
export type OutboxItem = {
  key: string;
  body: CreateRequestBody;
  createdAt: string;
  /** `failed`: the server refused it (for example, invalid input); it needs the tenant's attention. */
  status: 'waiting' | 'failed';
  error?: string;
};

export type OutboxStorage = {
  getString(key: string): string | undefined;
  set(key: string, value: string): void;
  remove(key: string): boolean;
};

export type SendFn = (item: OutboxItem) => Promise<RequestDetail>;

/** Whether an error means "try again later" rather than "this report will never be accepted". */
const isTemporary = (err: unknown) =>
  !(err instanceof ApiError) ||
  err.isNetwork ||
  err.status >= 500 ||
  err.status === 429 ||
  err.status === 401;

export function createOutbox(storage: OutboxStorage) {
  const listeners = new Set<() => void>();
  const cache = new Map<string, OutboxItem[]>();
  const flushing = new Map<string, Promise<number>>();
  /** Bumped by clear(), so a flush that is running for that tenant stops before its next send. */
  const epochs = new Map<string, number>();

  const storageKey = (userId: string) => `outbox.${userId}`;

  function read(userId: string): OutboxItem[] {
    const cached = cache.get(userId);
    if (cached) return cached;
    let items: OutboxItem[] = [];
    try {
      items = JSON.parse(storage.getString(storageKey(userId)) ?? '[]') as OutboxItem[];
    } catch {
      items = [];
    }
    cache.set(userId, items);
    return items;
  }

  function write(userId: string, items: OutboxItem[]) {
    cache.set(userId, items);
    if (items.length === 0) storage.remove(storageKey(userId));
    else storage.set(storageKey(userId), JSON.stringify(items));
    for (const l of listeners) l();
  }

  return {
    read,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    add(userId: string, key: string, body: CreateRequestBody) {
      const items = read(userId).filter((i) => i.key !== key);
      write(userId, [
        ...items,
        { key, body, createdAt: new Date().toISOString(), status: 'waiting' },
      ]);
    },
    discard(userId: string, key: string) {
      write(
        userId,
        read(userId).filter((i) => i.key !== key),
      );
    },
    /** Retry a report the server refused, after the tenant has seen why. */
    retry(userId: string, key: string) {
      write(
        userId,
        read(userId).map((i) =>
          i.key === key ? { ...i, status: 'waiting' as const, error: undefined } : i,
        ),
      );
    },
    clear(userId: string) {
      epochs.set(userId, (epochs.get(userId) ?? 0) + 1);
      write(userId, []);
    },
    /**
     * Sends waiting reports oldest first, one at a time. Stops at the first temporary failure
     * so order is kept; a refused report is marked failed and the rest continue. The list is
     * read again before every send, so a report discarded meanwhile is never sent.
     * Returns how many were sent. Concurrent calls for the same tenant share one run.
     */
    flush(userId: string, send: SendFn): Promise<number> {
      const running = flushing.get(userId);
      if (running) return running;
      const epoch = epochs.get(userId) ?? 0;
      const run = (async () => {
        let sent = 0;
        const tried = new Set<string>();
        try {
          while ((epochs.get(userId) ?? 0) === epoch) {
            const item = read(userId).find((i) => i.status === 'waiting' && !tried.has(i.key));
            if (!item) break;
            tried.add(item.key);
            try {
              await send(item);
              write(
                userId,
                read(userId).filter((i) => i.key !== item.key),
              );
              sent++;
            } catch (err) {
              if (isTemporary(err)) break;
              write(
                userId,
                read(userId).map((i) =>
                  i.key === item.key
                    ? { ...i, status: 'failed' as const, error: (err as Error).message }
                    : i,
                ),
              );
            }
          }
          return sent;
        } finally {
          flushing.delete(userId);
        }
      })();
      flushing.set(userId, run);
      return run;
    },
  };
}

export type Outbox = ReturnType<typeof createOutbox>;
