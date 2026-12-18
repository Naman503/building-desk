import { randomUUID } from 'node:crypto';
import { PHOTO_LIMITS } from '@building-desk/shared';
import { and, count, eq, sql } from 'drizzle-orm';
import type { Db } from '../db/client';
import { attachments, maintenanceRequests as requests } from '../db/schema';
import { inspectPhoto } from '../lib/images';
import { conflict, forbidden, HttpError, notFound } from '../lib/problem';
import type { PhotoStore } from '../storage/photo-store';
import type { AuthUser } from '../types';
import { canAddPhotos, loadVisible } from './requests';

const tooManyPhotos = () =>
  conflict('too_many_photos', `A request can have at most ${PHOTO_LIMITS.maxPerRequest} photos`);

export type AddPhotoResult = { id: string; replayed: boolean };

const keyReused = () =>
  new HttpError(
    422,
    'idempotency_key_reused',
    'This Idempotency-Key was already used for a photo on another request',
  );

/** The photo this user already uploaded with this key, if any. */
async function findByKey(db: Db, user: AuthUser, requestId: string, key: string) {
  const [row] = await db
    .select({ id: attachments.id, requestId: attachments.requestId })
    .from(attachments)
    .where(and(eq(attachments.uploaderId, user.id), eq(attachments.idempotencyKey, key)));
  if (!row) return null;
  if (row.requestId !== requestId) throw keyReused();
  return { id: row.id, replayed: true };
}

/** Thrown inside the transaction to roll it back when a same-key upload won the race. */
class LostRace extends Error {}

/** Where an upload waits for the photo worker. Private: never served, deleted once processed. */
export const incomingKey = (attachmentId: string) => `incoming/${attachmentId}`;

/** The channel the photo worker listens on for new jobs. */
export const PHOTO_JOBS_CHANNEL = 'photo_jobs';

/**
 * Adds a photo to a request the user can see. Only the header is checked while the tenant
 * waits; the original is stored privately and the row is written as "processing", for the photo
 * worker to clean (see jobs/photo-worker.ts). The row is written in a transaction that locks
 * the request, so two uploads at once can never go past the limit. If the row cannot be
 * written, the stored original is removed again.
 *
 * With an idempotency key, a retried upload returns the photo stored the first time, even
 * when that photo was the last one allowed or the retry raced the first attempt. Keys are scoped to the uploader, like report keys.
 */
export async function addPhoto(
  db: Db,
  store: PhotoStore,
  user: AuthUser,
  requestId: string,
  input: Uint8Array,
  idempotencyKey?: string,
): Promise<AddPhotoResult> {
  if (user.role === 'admin') throw forbidden('Admins can read requests but not change them');
  const current = await loadVisible(db, user, requestId);
  if (idempotencyKey) {
    const earlier = await findByKey(db, user, requestId, idempotencyKey);
    if (earlier) return earlier;
  }
  const [existing] = await db
    .select({ n: count() })
    .from(attachments)
    .where(eq(attachments.requestId, requestId));
  if (!canAddPhotos(current.status, existing?.n ?? 0)) {
    throw (existing?.n ?? 0) >= PHOTO_LIMITS.maxPerRequest
      ? tooManyPhotos()
      : conflict('request_closed', 'This request is closed');
  }

  const header = await inspectPhoto(input);
  // Random keys: nothing about the tenant or request can be read from a key.
  const id = randomUUID();
  const storageKey = `photos/${id}.jpg`;
  const thumbnailKey = `photos/${id}-thumb.jpg`;
  try {
    await store.put(incomingKey(id), input, 'application/octet-stream');
    await db.transaction(async (tx) => {
      const [locked] = await tx
        .select({ status: requests.status })
        .from(requests)
        .where(eq(requests.id, requestId))
        .for('update');
      const [again] = await tx
        .select({ n: count() })
        .from(attachments)
        .where(eq(attachments.requestId, requestId));
      if (!locked || locked.status === 'closed' || locked.status === 'cancelled') {
        throw conflict('request_closed', 'This request is closed');
      }
      if ((again?.n ?? 0) >= PHOTO_LIMITS.maxPerRequest) throw tooManyPhotos();

      const inserted = await tx
        .insert(attachments)
        .values({
          id,
          requestId,
          uploaderId: user.id,
          storageKey,
          thumbnailKey,
          mimeType: 'image/jpeg',
          sizeBytes: input.byteLength,
          width: header.width,
          height: header.height,
          idempotencyKey,
          status: 'processing',
        })
        .onConflictDoNothing({ target: [attachments.uploaderId, attachments.idempotencyKey] })
        .returning({ id: attachments.id });
      if (inserted.length === 0) throw new LostRace();
      // Sent when the transaction commits, so the worker never looks for a row it cannot see.
      await tx.execute(sql`select pg_notify(${PHOTO_JOBS_CHANNEL}, ${id})`);
    });
  } catch (err) {
    // Deleting an object that was never written is harmless.
    await store.delete(incomingKey(id)).catch(() => {});
    // A same-key upload may have committed while this one waited for the lock: then this is a
    // retry, and it gets that photo back instead of "too many photos" or "request closed".
    if (idempotencyKey && (err instanceof LostRace || err instanceof HttpError)) {
      const earlier = await findByKey(db, user, requestId, idempotencyKey);
      if (earlier) return earlier;
    }
    throw err;
  }
  return { id, replayed: false };
}

/** A photo's bytes, after checking the user can see the request it belongs to. */
export async function getPhoto(
  db: Db,
  store: PhotoStore,
  user: AuthUser,
  requestId: string,
  attachmentId: string,
  size: 'full' | 'thumb',
) {
  await loadVisible(db, user, requestId);
  const [row] = await db
    .select({ storageKey: attachments.storageKey, thumbnailKey: attachments.thumbnailKey })
    .from(attachments)
    .where(
      and(
        eq(attachments.id, attachmentId),
        eq(attachments.requestId, requestId),
        eq(attachments.status, 'ready'),
      ),
    );
  if (!row) throw notFound('Photo');
  const object = await store.get(size === 'thumb' ? row.thumbnailKey : row.storageKey);
  if (!object) throw notFound('Photo');
  return object;
}
