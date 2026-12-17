import { and, asc, eq, inArray, isNull, lte, or, sql } from 'drizzle-orm';
import pg from 'pg';
import type { Db } from '../db/client';
import { attachments, requestEvents, maintenanceRequests as requests } from '../db/schema';
import { incomingKey, PHOTO_JOBS_CHANNEL } from '../domain/photos';
import { processPhoto } from '../lib/images';
import type { Logger } from '../lib/logger';
import { HttpError } from '../lib/problem';
import type { PhotoStore } from '../storage/photo-store';

/**
 * The photo worker: turns queued uploads into the cleaned photo and thumbnail the apps show.
 * The queue is the attachments table itself (rows still "processing"), so it needs nothing
 * beyond Postgres.
 *
 * A job is claimed in a short transaction (FOR UPDATE SKIP LOCKED, so any number of workers
 * can run and none takes the same photo) that counts the attempt and leases the job for a few
 * minutes. The slow part (reading the original, processing, storing) happens outside any
 * transaction, so no database connection or row lock is held while it runs. A second short
 * transaction marks the photo ready and adds the "photo added" event, so live updates tell
 * clients when to show it. If a worker dies mid-job, the lease runs out and another worker
 * takes it; a failed attempt is retried later with a growing delay, and after a few the photo
 * is removed.
 */

/** How long a claimed job is reserved for its worker before another may take it. */
export const PHOTO_LEASE_MS = 5 * 60_000;
/** Attempts before a photo is given up on. With the delays below, about half an hour. */
export const PHOTO_MAX_ATTEMPTS = 8;
/** Delay before retrying after a failed attempt: 15 s, doubling, at most 30 minutes. */
export const retryDelayMs = (attempts: number) =>
  Math.min(15_000 * 2 ** (attempts - 1), 30 * 60_000);
/** Originals older than this with no queued photo are left over from a crash, and deleted. */
export const ORPHAN_AGE_MS = 60 * 60_000;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Outcome = 'done' | 'removed' | 'failed' | 'idle';

type Job = {
  id: string;
  requestId: string;
  uploaderId: string;
  storageKey: string;
  thumbnailKey: string;
  attempts: number;
};

/** Claims the oldest photo that is due, counting the attempt and leasing it to this worker. */
async function claimNext(db: Db): Promise<Job | null> {
  return db.transaction(async (tx) => {
    const [job] = await tx
      .select({
        id: attachments.id,
        requestId: attachments.requestId,
        uploaderId: attachments.uploaderId,
        storageKey: attachments.storageKey,
        thumbnailKey: attachments.thumbnailKey,
        attempts: attachments.attempts,
      })
      .from(attachments)
      .where(
        and(
          eq(attachments.status, 'processing'),
          or(isNull(attachments.retryAt), lte(attachments.retryAt, sql`now()`)),
        ),
      )
      .orderBy(asc(attachments.createdAt))
      .limit(1)
      .for('update', { skipLocked: true });
    if (!job) return null;
    await tx
      .update(attachments)
      .set({
        attempts: job.attempts + 1,
        retryAt: sql`now() + make_interval(secs => ${PHOTO_LEASE_MS / 1000})`,
      })
      .where(eq(attachments.id, job.id));
    return { ...job, attempts: job.attempts + 1 };
  });
}

/** Removes a photo that can never be shown, and its original. */
async function removePhoto(db: Db, store: PhotoStore, id: string) {
  await db
    .delete(attachments)
    .where(and(eq(attachments.id, id), eq(attachments.status, 'processing')));
  await store.delete(incomingKey(id)).catch(() => {});
}

/** Processes the oldest queued photo that is due, if there is one. */
export async function processNextPhoto(
  db: Db,
  store: PhotoStore,
  logger: Logger,
): Promise<Outcome> {
  const job = await claimNext(db);
  if (!job) return 'idle';

  let photo: Awaited<ReturnType<typeof processPhoto>> | null;
  try {
    const original = await store.get(incomingKey(job.id));
    photo = original
      ? await processPhoto(new Uint8Array(await new Response(original.body).arrayBuffer()))
      : null;
    if (photo) {
      await store.put(job.storageKey, photo.full.bytes, 'image/jpeg');
      await store.put(job.thumbnailKey, photo.thumb.bytes, 'image/jpeg');
    }
  } catch (err) {
    if (err instanceof HttpError) {
      // A file whose header looked fine but whose pixels are broken: it can never be shown.
      photo = null;
    } else if (job.attempts >= PHOTO_MAX_ATTEMPTS) {
      logger.error({ event: 'photo_given_up', attachmentId: job.id, attempts: job.attempts });
      await removePhoto(db, store, job.id);
      return 'removed';
    } else {
      // Storage down, a timeout: try again later. Error messages can carry request details,
      // so only the error's name is logged.
      logger.warn({ event: 'photo_retry', attachmentId: job.id, error: (err as Error).name });
      await db
        .update(attachments)
        .set({
          retryAt: sql`now() + make_interval(secs => ${retryDelayMs(job.attempts) / 1000})`,
        })
        .where(eq(attachments.id, job.id));
      return 'failed';
    }
  }
  if (!photo) {
    logger.warn({ event: 'photo_unreadable', attachmentId: job.id });
    await removePhoto(db, store, job.id);
    return 'removed';
  }

  const ready = photo;
  await db.transaction(async (tx) => {
    const updated = await tx
      .update(attachments)
      .set({
        status: 'ready',
        retryAt: null,
        width: ready.full.width,
        height: ready.full.height,
        sizeBytes: ready.full.bytes.byteLength,
      })
      .where(and(eq(attachments.id, job.id), eq(attachments.status, 'processing')))
      .returning({ id: attachments.id });
    // Another worker finished it after this one's lease ran out: nothing more to do.
    if (updated.length === 0) return;
    await tx.insert(requestEvents).values({
      requestId: job.requestId,
      actorId: job.uploaderId,
      type: 'attachment_added',
      visibility: 'all',
      data: { attachmentId: job.id },
    });
    await tx.update(requests).set({ updatedAt: new Date() }).where(eq(requests.id, job.requestId));
  });
  // The original, with its location data, is deleted once the cleaned copy is committed.
  await store.delete(incomingKey(job.id)).catch(() => {});
  return 'done';
}

/**
 * Deletes originals left behind by a crash: an upload whose row was never written, or a
 * worker that stopped between finishing a photo and deleting its original. Only originals
 * older than ORPHAN_AGE_MS with no queued photo are touched.
 */
export async function sweepOrphanedOriginals(db: Db, store: PhotoStore, now = Date.now()) {
  const old = (await store.list('incoming/'))
    .map((o) => ({ ...o, id: o.key.slice('incoming/'.length) }))
    .filter((o) => UUID.test(o.id) && now - o.writtenAt.getTime() > ORPHAN_AGE_MS);
  if (old.length === 0) return 0;
  const ids = old.map((o) => o.id);
  const queued = await db
    .select({ id: attachments.id })
    .from(attachments)
    .where(and(inArray(attachments.id, ids), eq(attachments.status, 'processing')));
  const keep = new Set(queued.map((q) => q.id));
  const orphans = old.filter((o) => !keep.has(o.id));
  await Promise.all(orphans.map((o) => store.delete(o.key)));
  return orphans.length;
}

/** Processes queued photos until none are left. */
export async function drainPhotoQueue(db: Db, store: PhotoStore, logger: Logger) {
  let handled = 0;
  while ((await processNextPhoto(db, store, logger)) !== 'idle') handled++;
  return handled;
}

export type PhotoWorkerOptions = {
  db: Db;
  store: PhotoStore;
  logger: Logger;
  databaseUrl: string;
  /** Jobs processed at once by this worker. */
  concurrency?: number;
  /** How often to look for work when no notification arrives (a missed one, a restart). */
  pollMs?: number;
};

/**
 * Runs the worker until stopped: woken at once by NOTIFY on each upload, and every few seconds
 * in case a notification was missed. Returns a function that stops it.
 */
export async function startPhotoWorker(options: PhotoWorkerOptions) {
  const { db, store, logger, databaseUrl, concurrency = 2, pollMs = 5000 } = options;
  let stopped = false;
  let running = 0;
  let again = false;

  const run = () => {
    if (stopped) return;
    if (running >= concurrency) {
      again = true;
      return;
    }
    running++;
    void drainPhotoQueue(db, store, logger)
      .catch((err) => logger.error({ event: 'photo_worker_failed', error: (err as Error).name }))
      .finally(() => {
        running--;
        if (again) {
          again = false;
          run();
        }
      });
  };

  let listener: pg.Client | null = null;
  const listen = async () => {
    try {
      listener = new pg.Client({ connectionString: databaseUrl });
      listener.on('notification', run);
      listener.on('error', () => {
        listener = null;
      });
      await listener.connect();
      await listener.query(`LISTEN ${PHOTO_JOBS_CHANNEL}`);
    } catch (err) {
      listener = null;
      logger.warn({ event: 'photo_worker_listen_failed', err: String(err) });
    }
  };
  await listen();
  const timer = setInterval(() => {
    if (!listener) void listen();
    run();
  }, pollMs);
  const sweep = () =>
    void sweepOrphanedOriginals(db, store)
      .then((n) => n > 0 && logger.info({ event: 'photo_orphans_removed', count: n }))
      .catch((err) => logger.warn({ event: 'photo_sweep_failed', error: (err as Error).name }));
  sweep();
  const sweepTimer = setInterval(sweep, ORPHAN_AGE_MS);
  // Photos queued while no worker was running.
  for (let i = 0; i < concurrency; i++) run();

  return async () => {
    stopped = true;
    clearInterval(timer);
    clearInterval(sweepTimer);
    await (listener as pg.Client | null)?.end().catch(() => {});
    while (running > 0) await new Promise((r) => setTimeout(r, 50));
  };
}
