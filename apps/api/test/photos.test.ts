import { randomUUID } from 'node:crypto';
import { PHOTO_LIMITS } from '@building-desk/shared';
import { sql } from 'drizzle-orm';
import sharp from 'sharp';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DemoUserKey } from '../src/db/seed-data';
import {
  drainPhotoQueue,
  ORPHAN_AGE_MS,
  PHOTO_MAX_ATTEMPTS,
  sweepOrphanedOriginals,
} from '../src/jobs/photo-worker';
import { MAX_INPUT_PIXELS } from '../src/lib/images';
import { api, loginAs, requestIds, setupTestApp } from './helpers';

const ctx = setupTestApp();

/** A phone-style photo: 400×300 pixels, EXIF with a GPS position, rotated by its EXIF tag. */
async function phonePhoto(format: 'jpeg' | 'png' | 'webp' | 'gif' = 'jpeg') {
  const image = sharp({
    create: { width: 400, height: 300, channels: 3, background: '#3a7' },
  })
    .withExif({
      IFD0: { Make: 'PhoneMaker', Model: 'Model X', Artist: 'Ana Silva' },
      IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '52/1 22/1 0/1' },
    })
    .withMetadata({ orientation: 6 });
  return new Uint8Array(await image.toFormat(format).toBuffer());
}

/** Runs the photo worker until the queue is empty, as the API process does in the background. */
const processQueued = () => drainPhotoQueue(ctx.db, ctx.photos, ctx.logger);

/** The queue as the worker sees it. */
const queueRows = async () =>
  (
    await ctx.db.execute<{ attempts: number; due: boolean }>(
      sql`select attempts, (retry_at is null or retry_at <= now()) as due from attachments where status = 'processing'`,
    )
  ).rows;

/** Moves every queued photo's retry time to now, as if the wait had passed. */
const makeDue = () =>
  ctx.db.execute(
    sql`update attachments set retry_at = now() - interval '1 second' where status = 'processing'`,
  );

/** Uploads a photo and lets the worker process it; see sendPhoto for the upload alone. */
async function upload(...args: Parameters<typeof sendPhoto>) {
  const res = await sendPhoto(...args);
  await processQueued();
  return res;
}

async function sendPhoto(
  requestId: string,
  token: string | undefined,
  bytes: Uint8Array,
  name = 'photo.jpg',
  type = 'image/jpeg',
  idempotencyKey?: string,
) {
  const form = new FormData();
  form.append('file', new File([new Uint8Array(bytes)], name, { type }));
  const headers: Record<string, string> = {};
  if (token) headers.authorization = `Bearer ${token}`;
  if (idempotencyKey) headers['idempotency-key'] = idempotencyKey;
  const res = await ctx.app.request(`/v1/requests/${requestId}/attachments`, {
    method: 'POST',
    headers,
    body: form,
  });
  const text = await res.text();
  return {
    status: res.status,
    replayed: res.headers.get('idempotent-replayed') === 'true',
    // biome-ignore lint/suspicious/noExplicitAny: asserted field by field
    json: (text ? JSON.parse(text) : null) as any,
  };
}

async function fetchPhoto(requestId: string, attachmentId: string, token?: string, size = 'full') {
  return ctx.app.request(`/v1/requests/${requestId}/attachments/${attachmentId}?size=${size}`, {
    headers: token ? { authorization: `Bearer ${token}` } : {},
  });
}

/** The seeded requests these tests use; see requestIds() for who owns which. */
let ids: Record<1001 | 1002 | 1003, string>;
const tokens: Partial<Record<DemoUserKey, string>> = {};
const token = async (who: DemoUserKey) => {
  tokens[who] ??= (await loginAs(ctx.app, who)).accessToken;
  return tokens[who];
};

beforeEach(async () => {
  ids = (await requestIds(ctx.db)) as typeof ids;
  for (const k of Object.keys(tokens)) delete tokens[k as DemoUserKey];
});

describe('adding photos', () => {
  it('stores a cleaned copy: no EXIF or GPS, orientation applied, plus a thumbnail', async () => {
    const res = await upload(ids[1001], await token('ana'), await phonePhoto());
    expect(res.status).toBe(201);
    expect(res.json.attachments).toHaveLength(1);
    const detail = await api(ctx.app).get(`/v1/requests/${ids[1001]}`, await token('ana'));
    const [photo] = detail.json.attachments;
    // EXIF orientation 6 means "rotate 90°": the stored copy is upright, so 300×400.
    expect(photo).toMatchObject({
      status: 'ready',
      width: 300,
      height: 400,
      uploadedBy: { name: 'Ana Silva' },
    });
    expect(detail.json.events.at(-1)).toMatchObject({
      type: 'attachment_added',
      data: { attachmentId: photo.id },
    });

    const served = await fetchPhoto(ids[1001], photo.id, await token('ana'));
    expect(served.status).toBe(200);
    expect(served.headers.get('content-type')).toBe('image/jpeg');
    expect(served.headers.get('cache-control')).toBe('private, no-store');
    const meta = await sharp(new Uint8Array(await served.arrayBuffer())).metadata();
    expect(meta.exif).toBeUndefined();
    expect(meta.orientation).toBeUndefined();
    expect([meta.width, meta.height]).toEqual([300, 400]);

    const thumb = await fetchPhoto(ids[1001], photo.id, await token('ana'), 'thumb');
    const thumbMeta = await sharp(new Uint8Array(await thumb.arrayBuffer())).metadata();
    expect(thumbMeta.width).toBeLessThanOrEqual(480);
    expect(thumbMeta.exif).toBeUndefined();
  });

  it('keys stored objects randomly, with nothing about the tenant or request in them', async () => {
    await upload(ids[1001], await token('ana'), await phonePhoto());
    const keys = [...ctx.photos.objects.keys()];
    expect(keys).toHaveLength(2);
    for (const key of keys) {
      expect(key).toMatch(/^photos\/[0-9a-f-]{36}(-thumb)?\.jpg$/);
      expect(key).not.toContain(ids[1001]);
    }
  });

  it('accepts PNG and WebP, and stores them as JPEG', async () => {
    for (const format of ['png', 'webp'] as const) {
      const res = await upload(ids[1001], await token('ana'), await phonePhoto(format));
      expect(res.status).toBe(201);
    }
  });

  it('reads the type from the bytes, not the file name or declared type', async () => {
    const ana = await token('ana');
    const script = new TextEncoder().encode('<script>alert(1)</script>');
    expect((await upload(ids[1001], ana, script, 'photo.jpg', 'image/jpeg')).json.code).toBe(
      'unsupported_photo',
    );
    const gif = await upload(ids[1001], ana, await phonePhoto('gif'), 'photo.jpg');
    expect(gif.status).toBe(415);

    const jpeg = await phonePhoto();
    const truncated = await upload(ids[1001], ana, jpeg.slice(0, jpeg.length / 2));
    expect(truncated.status).toBe(415);
    expect(ctx.photos.objects.size).toBe(0);
  });

  it('drops a photo whose header is fine but whose pixels are broken, keeping nothing', async () => {
    const ana = await token('ana');
    const png = await phonePhoto('png');
    // An intact header, then zeros where the compressed pixels should be.
    const damaged = png.slice();
    damaged.fill(0, Math.floor(png.length * 0.3), Math.floor(png.length * 0.9));
    const res = await upload(ids[1001], ana, damaged, 'photo.png', 'image/png');
    // The header is all that is checked while the tenant waits; the worker finds the damage.
    expect(res.status).toBe(201);
    const detail = await api(ctx.app).get(`/v1/requests/${ids[1001]}`, ana);
    expect(detail.json.attachments).toHaveLength(0);
    expect(detail.json.events.some((e: { type: string }) => e.type === 'attachment_added')).toBe(
      false,
    );
    expect(ctx.photos.objects.size).toBe(0);
  });

  it('refuses photos over 8 MB', async () => {
    const huge = new Uint8Array(PHOTO_LIMITS.maxBytes + 1024);
    const res = await upload(ids[1001], await token('ana'), huge);
    expect(res.status).toBe(413);
    expect(res.json.code).toBe('photo_too_large');
  });

  it('refuses a body over the upload limit before reading it as a photo', async () => {
    const res = await upload(
      ids[1001],
      await token('ana'),
      new Uint8Array(PHOTO_LIMITS.maxBytes + 128 * 1024),
    );
    expect(res.status).toBe(413);
    expect(res.json.code).toBe('photo_too_large');
  });

  it('refuses images with too many pixels without decoding them', async () => {
    // A plain colour compresses to almost nothing, but would decode to hundreds of MB.
    const side = Math.ceil(Math.sqrt(MAX_INPUT_PIXELS)) + 100;
    const bomb = await sharp({
      create: { width: side, height: side, channels: 3, background: '#fff' },
    })
      .png({ compressionLevel: 9 })
      .toBuffer();
    expect(bomb.byteLength).toBeLessThan(PHOTO_LIMITS.maxBytes);
    const res = await upload(
      ids[1001],
      await token('ana'),
      new Uint8Array(bomb),
      'p.png',
      'image/png',
    );
    expect(res.status).toBe(413);
    expect(res.json.code).toBe('photo_too_large');
    expect(ctx.photos.objects.size).toBe(0);
  });

  it('refuses the upload and keeps nothing when storage is down', async () => {
    const spy = vi.spyOn(ctx.photos, 'put').mockRejectedValueOnce(new Error('storage down'));
    const res = await upload(ids[1001], await token('ana'), await phonePhoto());
    spy.mockRestore();
    expect(res.status).toBe(500);
    expect(ctx.photos.objects.size).toBe(0);
    const detail = await api(ctx.app).get(`/v1/requests/${ids[1001]}`, await token('ana'));
    expect(detail.json.attachments).toHaveLength(0);
  });

  it('limits uploads per user before reading the body', async () => {
    const ana = await token('ana');
    const send = () =>
      ctx.app.request(`/v1/requests/${ids[1001]}/attachments`, {
        method: 'POST',
        headers: { authorization: `Bearer ${ana}` },
        body: new FormData(),
      });
    for (let i = 0; i < 20; i++) expect((await send()).status).toBe(400);
    const limited = await send();
    expect(limited.status).toBe(429);
    expect(limited.headers.get('retry-after')).toBeTruthy();
  });

  it('refuses an upload with no file', async () => {
    const res = await ctx.app.request(`/v1/requests/${ids[1001]}/attachments`, {
      method: 'POST',
      headers: { authorization: `Bearer ${await token('ana')}` },
      body: new FormData(),
    });
    expect(res.status).toBe(400);
  });

  it(`allows at most ${PHOTO_LIMITS.maxPerRequest} photos per request, also when uploads race`, async () => {
    const ana = await token('ana');
    const photo = await phonePhoto();
    for (let i = 0; i < PHOTO_LIMITS.maxPerRequest - 1; i++) {
      expect((await upload(ids[1001], ana, photo)).status).toBe(201);
    }
    const racing = await Promise.all([
      upload(ids[1001], ana, photo),
      upload(ids[1001], ana, photo),
      upload(ids[1001], ana, photo),
    ]);
    expect(racing.map((r) => r.status).sort()).toEqual([201, 409, 409]);
    expect(racing.find((r) => r.status === 409)?.json.code).toBe('too_many_photos');

    const detail = await api(ctx.app).get(`/v1/requests/${ids[1001]}`, ana);
    expect(detail.json.attachments).toHaveLength(PHOTO_LIMITS.maxPerRequest);
    expect(detail.json.canAddPhotos).toBe(false);
    // The losers' objects were removed again: two per stored photo, nothing else.
    expect(ctx.photos.objects.size).toBe(PHOTO_LIMITS.maxPerRequest * 2);
  });

  it('refuses photos on a cancelled request', async () => {
    const ben = await token('ben');
    await api(ctx.app).post(`/v1/requests/${ids[1003]}/transitions`, { to: 'cancelled' }, ben);
    const res = await upload(ids[1003], ben, await phonePhoto());
    expect(res.status).toBe(409);
    expect(res.json.code).toBe('request_closed');
  });
});

describe('the photo queue', () => {
  it('answers at once with the photo processing, and adds it to the timeline when ready', async () => {
    const ana = await token('ana');
    const res = await sendPhoto(ids[1001], ana, await phonePhoto());
    expect(res.status).toBe(201);
    const [queued] = res.json.attachments;
    expect(queued.status).toBe('processing');
    expect(res.json.events.some((e: { type: string }) => e.type === 'attachment_added')).toBe(
      false,
    );
    // Only the private original is stored, and it cannot be fetched.
    expect([...ctx.photos.objects.keys()]).toEqual([`incoming/${queued.id}`]);
    expect((await fetchPhoto(ids[1001], queued.id, ana)).status).toBe(404);

    expect(await processQueued()).toBe(1);
    const detail = await api(ctx.app).get(`/v1/requests/${ids[1001]}`, ana);
    expect(detail.json.attachments[0]).toMatchObject({ id: queued.id, status: 'ready' });
    expect(detail.json.events.at(-1)).toMatchObject({
      type: 'attachment_added',
      data: { attachmentId: queued.id },
    });
    expect((await fetchPhoto(ids[1001], queued.id, ana)).status).toBe(200);
    // The original, with its location data, is gone.
    expect([...ctx.photos.objects.keys()].some((k) => k.startsWith('incoming/'))).toBe(false);
  });

  it('retries a job later when storage fails during processing, then finishes it', async () => {
    const ana = await token('ana');
    await sendPhoto(ids[1001], ana, await phonePhoto());
    const spy = vi.spyOn(ctx.photos, 'put').mockRejectedValueOnce(new Error('storage down'));
    await processQueued();
    spy.mockRestore();
    const waiting = await api(ctx.app).get(`/v1/requests/${ids[1001]}`, ana);
    expect(waiting.json.attachments[0].status).toBe('processing');
    const [job] = await queueRows();
    expect(job?.attempts).toBe(1);
    // Not picked up again at once: it waits for its retry time.
    expect(job?.due).toBe(false);
    expect(await processQueued()).toBe(0);

    await makeDue();
    expect(await processQueued()).toBe(1);
    const done = await api(ctx.app).get(`/v1/requests/${ids[1001]}`, ana);
    expect(done.json.attachments[0].status).toBe('ready');
  });

  it(`gives up on a photo after ${PHOTO_MAX_ATTEMPTS} failed attempts, keeping nothing`, async () => {
    const ana = await token('ana');
    await sendPhoto(ids[1001], ana, await phonePhoto());
    const spy = vi.spyOn(ctx.photos, 'put').mockRejectedValue(new Error('storage down'));
    for (let i = 0; i < PHOTO_MAX_ATTEMPTS; i++) {
      await makeDue();
      await processQueued();
    }
    spy.mockRestore();
    expect(await queueRows()).toHaveLength(0);
    const detail = await api(ctx.app).get(`/v1/requests/${ids[1001]}`, ana);
    expect(detail.json.attachments).toHaveLength(0);
    expect(ctx.photos.objects.size).toBe(0);
  });

  it("takes over a job whose worker stopped, once that worker's lease runs out", async () => {
    const ana = await token('ana');
    await sendPhoto(ids[1001], ana, await phonePhoto());
    // A worker claimed it (one attempt, leased) and then died.
    await ctx.db.execute(
      sql`update attachments set attempts = 1, retry_at = now() + interval '5 minutes'`,
    );
    expect(await processQueued()).toBe(0);
    await makeDue();
    expect(await processQueued()).toBe(1);
    const detail = await api(ctx.app).get(`/v1/requests/${ids[1001]}`, ana);
    expect(detail.json.attachments[0].status).toBe('ready');
  });

  it('deletes originals left behind by a crash, and only those', async () => {
    const ana = await token('ana');
    const queued = await sendPhoto(ids[1001], ana, await phonePhoto());
    const queuedKey = `incoming/${queued.json.attachments[0].id}`;
    const orphanKey = `incoming/${randomUUID()}`;
    const recentKey = `incoming/${randomUUID()}`;
    const old = new Date(Date.now() - ORPHAN_AGE_MS - 60_000);
    const bytes = new Uint8Array([1]);
    ctx.photos.objects.set(orphanKey, { bytes, contentType: 'x', writtenAt: old });
    ctx.photos.objects.set(recentKey, { bytes, contentType: 'x', writtenAt: new Date() });
    const waiting = ctx.photos.objects.get(queuedKey);
    if (waiting) waiting.writtenAt = old;

    expect(await sweepOrphanedOriginals(ctx.db, ctx.photos)).toBe(1);
    expect(ctx.photos.objects.has(orphanKey)).toBe(false);
    // Still queued, or too recent to judge: kept.
    expect(ctx.photos.objects.has(queuedKey)).toBe(true);
    expect(ctx.photos.objects.has(recentKey)).toBe(true);
  });

  it('never gives the same photo to two workers', async () => {
    const ana = await token('ana');
    const photo = await phonePhoto();
    for (let i = 0; i < 4; i++) await sendPhoto(ids[1001], ana, photo);
    const handled = await Promise.all([processQueued(), processQueued(), processQueued()]);
    expect(handled.reduce((a, b) => a + b, 0)).toBe(4);
    const detail = await api(ctx.app).get(`/v1/requests/${ids[1001]}`, ana);
    const added = detail.json.events.filter((e: { type: string }) => e.type === 'attachment_added');
    expect(added).toHaveLength(4);
  });
});

describe('retried uploads', () => {
  const withKey = async (requestId: string, key: string) =>
    upload(requestId, await token('ana'), await phonePhoto(), 'photo.jpg', 'image/jpeg', key);

  it('stores a photo once however often it is retried with the same key', async () => {
    const key = randomUUID();
    const first = await withKey(ids[1001], key);
    const again = await withKey(ids[1001], key);
    expect(first.status).toBe(201);
    expect(again.status).toBe(200);
    expect(again.replayed).toBe(true);
    expect(again.json.attachments).toHaveLength(1);
    expect(again.json.attachments[0].id).toBe(first.json.attachments[0].id);
    expect(ctx.photos.objects.size).toBe(2);
  });

  it('replays the last photo allowed instead of refusing it as one too many', async () => {
    const keys = Array.from({ length: PHOTO_LIMITS.maxPerRequest }, () => randomUUID());
    for (const key of keys) expect((await withKey(ids[1001], key)).status).toBe(201);
    const retry = await withKey(ids[1001], keys.at(-1) as string);
    expect(retry.status).toBe(200);
    expect((await withKey(ids[1001], randomUUID())).status).toBe(409);
  });

  it('stores one photo when retries with the same key race', async () => {
    const key = randomUUID();
    const results = await Promise.all([1, 2, 3].map(() => withKey(ids[1001], key)));
    expect(results.map((r) => r.status).sort()).toEqual([200, 200, 201]);
    const ids_ = new Set(results.map((r) => r.json.attachments[0].id));
    expect(ids_.size).toBe(1);
    expect(ctx.photos.objects.size).toBe(2);
  });

  it('replays the last photo allowed when its retry races the first attempt', async () => {
    for (let i = 0; i < PHOTO_LIMITS.maxPerRequest - 1; i++) {
      expect((await withKey(ids[1001], randomUUID())).status).toBe(201);
    }
    const key = randomUUID();
    const results = await Promise.all([withKey(ids[1001], key), withKey(ids[1001], key)]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 201]);
    expect(results[0].json.attachments.at(-1).id).toBe(results[1].json.attachments.at(-1).id);
    expect(ctx.photos.objects.size).toBe(PHOTO_LIMITS.maxPerRequest * 2);
  });

  it('replays a photo even after its request was closed', async () => {
    const key = randomUUID();
    const ben = await token('ben');
    const first = await upload(ids[1003], ben, await phonePhoto(), 'p.jpg', 'image/jpeg', key);
    expect(first.status).toBe(201);
    await api(ctx.app).post(`/v1/requests/${ids[1003]}/transitions`, { to: 'cancelled' }, ben);
    const retry = await upload(ids[1003], ben, await phonePhoto(), 'p.jpg', 'image/jpeg', key);
    expect(retry.status).toBe(200);
    expect(retry.replayed).toBe(true);
  });

  it('refuses a key already used for a photo on another request', async () => {
    const key = randomUUID();
    expect((await withKey(ids[1001], key)).status).toBe(201);
    const other = await withKey(ids[1002], key);
    expect(other.status).toBe(422);
    expect(other.json.code).toBe('idempotency_key_reused');
  });

  it('keeps keys apart per uploader', async () => {
    const key = randomUUID();
    expect((await withKey(ids[1001], key)).status).toBe(201);
    const tom = await upload(
      ids[1001],
      await token('tom'),
      await phonePhoto(),
      'p.jpg',
      'image/jpeg',
      key,
    );
    expect(tom.status).toBe(201);
    expect(tom.json.attachments).toHaveLength(2);
  });
});

describe('who can add and see photos', () => {
  it('lets the people on a request add photos: its tenant, the assigned technician, its manager', async () => {
    const photo = await phonePhoto();
    for (const who of ['ana', 'tom', 'maya'] as const) {
      expect((await upload(ids[1001], await token(who), photo)).status).toBe(201);
    }
  });

  it('hides the request from everyone else: other tenants, other technicians, other buildings', async () => {
    const photo = await phonePhoto();
    for (const who of ['ben', 'priya', 'omar', 'leo'] as const) {
      const res = await upload(ids[1001], await token(who), photo);
      expect(res.status, who).toBe(404);
    }
    expect((await upload(ids[1001], undefined, photo)).status).toBe(401);
    expect(ctx.photos.objects.size).toBe(0);
  });

  it('serves a photo only to people who can see its request', async () => {
    const added = await upload(ids[1001], await token('ana'), await phonePhoto());
    const photoId = added.json.attachments[0].id;

    for (const who of ['ana', 'tom', 'maya'] as const) {
      expect((await fetchPhoto(ids[1001], photoId, await token(who))).status, who).toBe(200);
    }
    for (const who of ['ben', 'priya', 'omar', 'leo'] as const) {
      expect((await fetchPhoto(ids[1001], photoId, await token(who))).status, who).toBe(404);
    }
    expect((await fetchPhoto(ids[1001], photoId)).status).toBe(401);
  });

  it("does not serve a photo through another request's URL", async () => {
    const added = await upload(ids[1001], await token('ana'), await phonePhoto());
    const photoId = added.json.attachments[0].id;
    // Ana can see 1002, but the photo belongs to 1001.
    const res = await fetchPhoto(ids[1002], photoId, await token('ana'));
    expect(res.status).toBe(404);
  });
});
