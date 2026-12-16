import type { CreateRequestBody, RequestDetail } from '@building-desk/shared';
import { ApiError } from './api';

/**
 * Reports written while offline. Each keeps the Idempotency-Key it was first sent with, so
 * however many times it is retried, the server creates it once.
 */
export type OutboxPhoto = { uri: string; key: string };

export type OutboxItem = {
  key: string;
  body: CreateRequestBody;
  /** Files in the app's documents folder, each with its own upload key. */
  photos?: OutboxPhoto[];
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

export type SendFn = (item: OutboxItem) => Promise<unknown>;

/** Whether an error means "try again later" rather than "this report will never be accepted". */
export const isTemporary = (err: unknown) =>
  !(err instanceof ApiError) ||
  err.isNetwork ||
  err.status >= 500 ||
  err.status === 429 ||
  err.status === 401;

/**
 * Some photos could not be sent for now. `detail` is the request as it stands (the report
 * itself exists if it is set), and `remaining` are the photos still to send, keys unchanged.
 * It counts as temporary, so the outbox keeps the report and retries it.
 */
export class PhotosNotSent extends Error {
  constructor(
    readonly detail: RequestDetail | undefined,
    readonly remaining: OutboxPhoto[],
    readonly reason: unknown,
  ) {
    super(reason instanceof Error ? reason.message : 'Photos could not be sent');
  }
}

/** What happened to a report's photos: refused ones are listed, with the server's reason. */
export type PhotosResult = { detail: RequestDetail | undefined; skipped: string[] };

/**
 * Uploads photos one at a time. A photo the server refuses for good (say the request was
 * closed meanwhile) is skipped and its reason kept, so the tenant can be told. A temporary
 * failure stops the run with PhotosNotSent. `onDone` is called for each photo that needs no
 * further attempt, sent or refused, so its file can be deleted.
 */
export async function uploadPhotos(
  requestId: string,
  photos: OutboxPhoto[],
  upload: (requestId: string, photo: OutboxPhoto) => Promise<RequestDetail>,
  onDone: (photo: OutboxPhoto) => void = () => {},
): Promise<PhotosResult> {
  let detail: RequestDetail | undefined;
  const skipped: string[] = [];
  for (const [i, photo] of photos.entries()) {
    try {
      detail = await upload(requestId, photo);
    } catch (err) {
      if (isTemporary(err)) throw new PhotosNotSent(detail, photos.slice(i), err);
      skipped.push(err instanceof Error ? err.message : 'The photo was refused');
    }
    onDone(photo);
  }
  return { detail, skipped };
}

export type SendResult = { detail: RequestDetail; skipped: string[] };

/**
 * Sends a report, then its photos. Every step carries its own idempotency key, so the whole
 * thing can be retried from the start after any failure without creating anything twice.
 * Once the report exists, a photo failure is a PhotosNotSent that carries it, so callers can
 * tell "nothing was sent" from "the report is in, some photos are not".
 */
export async function sendReport(
  item: OutboxItem,
  deps: {
    create: (item: OutboxItem) => Promise<RequestDetail>;
    upload: (requestId: string, photo: OutboxPhoto) => Promise<RequestDetail>;
  },
): Promise<SendResult> {
  const created = await deps.create(item);
  try {
    const { detail, skipped } = await uploadPhotos(created.id, item.photos ?? [], deps.upload);
    return { detail: detail ?? created, skipped };
  } catch (err) {
    if (err instanceof PhotosNotSent) {
      throw new PhotosNotSent(err.detail ?? created, err.remaining, err.reason);
    }
    throw err;
  }
}

/** What became of a new report: sent now, or handed to the outbox to send later. */
export type SendOrSaveResult =
  ({ status: 'sent' } & SendResult) | { status: 'saved'; detail: RequestDetail | undefined };

/**
 * Sends a new report. When it cannot get through now (no connection, or the report is in but
 * a photo is not), `saveForLater` hands it to the outbox with the same keys, so the retry
 * finishes the job without creating anything twice. `saveForLater` returns false when there
 * is no outbox to take it; then the error is passed on.
 */
export async function sendOrSave(
  item: OutboxItem,
  send: (item: OutboxItem) => Promise<SendResult>,
  saveForLater: (item: OutboxItem) => boolean,
): Promise<SendOrSaveResult> {
  try {
    return { status: 'sent', ...(await send(item)) };
  } catch (err) {
    const notThrough = err instanceof PhotosNotSent || (err instanceof ApiError && err.isNetwork);
    if (notThrough && saveForLater(item)) {
      return { status: 'saved', detail: err instanceof PhotosNotSent ? err.detail : undefined };
    }
    throw err;
  }
}

/** Every photo file a saved report still needs, across all tenants on this phone. */
export function referencedPhotos(storage: OutboxStorage & { getAllKeys(): string[] }) {
  const uris = new Set<string>();
  for (const key of storage.getAllKeys()) {
    if (!key.startsWith('outbox.')) continue;
    try {
      const items = JSON.parse(storage.getString(key) ?? '[]') as OutboxItem[];
      for (const item of items) for (const p of item.photos ?? []) uris.add(p.uri);
    } catch {
      // Unreadable list: its photos cannot be sent anyway.
    }
  }
  return uris;
}

const photoUris = (items: OutboxItem[]) =>
  new Set(items.flatMap((i) => (i.photos ?? []).map((p) => p.uri)));

export function createOutbox(
  storage: OutboxStorage,
  /** Called with photo files no saved report refers to any more, so they can be deleted. */
  onPhotosDropped: (uris: string[]) => void = () => {},
) {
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
    const kept = photoUris(items);
    const dropped = [...photoUris(read(userId))].filter((uri) => !kept.has(uri));
    cache.set(userId, items);
    if (items.length === 0) storage.remove(storageKey(userId));
    else storage.set(storageKey(userId), JSON.stringify(items));
    if (dropped.length > 0) onPhotosDropped(dropped);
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
    add(userId: string, key: string, body: CreateRequestBody, photos: OutboxPhoto[] = []) {
      const items = read(userId).filter((i) => i.key !== key);
      write(userId, [
        ...items,
        {
          key,
          body,
          ...(photos.length > 0 ? { photos } : {}),
          createdAt: new Date().toISOString(),
          status: 'waiting',
        },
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
