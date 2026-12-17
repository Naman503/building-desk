import { asc, eq } from 'drizzle-orm';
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
 * beyond Postgres. Each job is claimed with FOR UPDATE SKIP LOCKED inside a transaction: any
 * number of workers can run, none takes the same photo, and a worker that dies mid-job releases
 * it for another. The "photo added" event is written only when the photo can be viewed, so
 * live updates tell clients when to show it.
 */

type Outcome = 'done' | 'removed' | 'idle';

/** Processes the oldest queued photo, if there is one. */
export async function processNextPhoto(
  db: Db,
  store: PhotoStore,
  logger: Logger,
): Promise<Outcome> {
  let finished: string | null = null;
  const outcome = await db.transaction(async (tx): Promise<Outcome> => {
    const [job] = await tx
      .select({
        id: attachments.id,
        requestId: attachments.requestId,
        uploaderId: attachments.uploaderId,
        storageKey: attachments.storageKey,
        thumbnailKey: attachments.thumbnailKey,
      })
      .from(attachments)
      .where(eq(attachments.status, 'processing'))
      .orderBy(asc(attachments.createdAt))
      .limit(1)
      .for('update', { skipLocked: true });
    if (!job) return 'idle';

    const original = await store.get(incomingKey(job.id));
    let photo: Awaited<ReturnType<typeof processPhoto>> | null = null;
    if (original) {
      try {
        photo = await processPhoto(new Uint8Array(await new Response(original.body).arrayBuffer()));
      } catch (err) {
        // A file whose header looked fine but whose pixels are broken: it can never be shown.
        if (!(err instanceof HttpError)) throw err;
      }
    }
    finished = job.id;
    if (!photo) {
      logger.warn({ event: 'photo_unreadable', attachmentId: job.id });
      await tx.delete(attachments).where(eq(attachments.id, job.id));
      return 'removed';
    }

    await store.put(job.storageKey, photo.full.bytes, 'image/jpeg');
    await store.put(job.thumbnailKey, photo.thumb.bytes, 'image/jpeg');
    await tx
      .update(attachments)
      .set({
        status: 'ready',
        width: photo.full.width,
        height: photo.full.height,
        sizeBytes: photo.full.bytes.byteLength,
      })
      .where(eq(attachments.id, job.id));
    await tx.insert(requestEvents).values({
      requestId: job.requestId,
      actorId: job.uploaderId,
      type: 'attachment_added',
      visibility: 'all',
      data: { attachmentId: job.id },
    });
    await tx.update(requests).set({ updatedAt: new Date() }).where(eq(requests.id, job.requestId));
    return 'done';
  });
  // The original, with its location data, is deleted once the cleaned copy is committed.
  if (finished) await store.delete(incomingKey(finished)).catch(() => {});
  return outcome;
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
      .catch((err) => logger.error({ event: 'photo_worker_failed', err: String(err) }))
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
  // Photos queued while no worker was running.
  for (let i = 0; i < concurrency; i++) run();

  return async () => {
    stopped = true;
    clearInterval(timer);
    await (listener as pg.Client | null)?.end().catch(() => {});
    while (running > 0) await new Promise((r) => setTimeout(r, 50));
  };
}
