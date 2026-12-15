import { randomUUID } from 'node:crypto';
import { PHOTO_LIMITS } from '@building-desk/shared';
import { and, count, eq } from 'drizzle-orm';
import type { Db } from '../db/client';
import { attachments, requestEvents, maintenanceRequests as requests } from '../db/schema';
import { processPhoto } from '../lib/images';
import { conflict, notFound } from '../lib/problem';
import type { PhotoStore } from '../storage/photo-store';
import type { AuthUser } from '../types';
import { canAddPhotos, loadVisible } from './requests';

const tooManyPhotos = () =>
  conflict('too_many_photos', `A request can have at most ${PHOTO_LIMITS.maxPerRequest} photos`);

/**
 * Adds a photo to a request the user can see. The bytes are cleaned and stored first; the
 * database row is written in a transaction that locks the request, so two uploads at once can
 * never go past the limit. If the row cannot be written, the stored objects are removed again.
 */
export async function addPhoto(
  db: Db,
  store: PhotoStore,
  user: AuthUser,
  requestId: string,
  input: Uint8Array,
) {
  const current = await loadVisible(db, user, requestId);
  const [existing] = await db
    .select({ n: count() })
    .from(attachments)
    .where(eq(attachments.requestId, requestId));
  if (!canAddPhotos(current.status, existing?.n ?? 0)) {
    throw (existing?.n ?? 0) >= PHOTO_LIMITS.maxPerRequest
      ? tooManyPhotos()
      : conflict('request_closed', 'This request is closed');
  }

  const photo = await processPhoto(input);
  // Random keys: nothing about the tenant or request can be read from a key.
  const id = randomUUID();
  const storageKey = `photos/${id}.jpg`;
  const thumbnailKey = `photos/${id}-thumb.jpg`;
  await store.put(storageKey, photo.full.bytes, 'image/jpeg');
  await store.put(thumbnailKey, photo.thumb.bytes, 'image/jpeg');

  try {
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

      await tx.insert(attachments).values({
        id,
        requestId,
        uploaderId: user.id,
        storageKey,
        thumbnailKey,
        mimeType: 'image/jpeg',
        sizeBytes: photo.full.bytes.byteLength,
        width: photo.full.width,
        height: photo.full.height,
      });
      await tx.insert(requestEvents).values({
        requestId,
        actorId: user.id,
        type: 'attachment_added',
        visibility: 'all',
        data: { attachmentId: id },
      });
      await tx.update(requests).set({ updatedAt: new Date() }).where(eq(requests.id, requestId));
    });
  } catch (err) {
    await Promise.allSettled([store.delete(storageKey), store.delete(thumbnailKey)]);
    throw err;
  }
  return id;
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
    .where(and(eq(attachments.id, attachmentId), eq(attachments.requestId, requestId)));
  if (!row) throw notFound('Photo');
  const object = await store.get(size === 'thumb' ? row.thumbnailKey : row.storageKey);
  if (!object) throw notFound('Photo');
  return object;
}
