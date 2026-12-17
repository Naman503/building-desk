import { PHOTO_LIMITS, requestDetailSchema } from '@building-desk/shared';
import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import type { MiddlewareHandler } from 'hono';
import { z } from 'zod';
import { requireAuth } from '../auth/middleware';
import { addPhoto, getPhoto } from '../domain/photos';
import { getRequestDetail } from '../domain/requests';
import { problemResponses } from '../lib/problem';
import { RateLimiter, rateLimit } from '../lib/rate-limit';
import type { AppEnv } from '../types';

const secured = { security: [{ bearerAuth: [] }], middleware: [requireAuth] };

// Photos are the most expensive thing to accept: decoding and re-encoding take real CPU.
// The limit runs as route middleware, so a refused upload is never read or parsed.
const uploadRoute = (limitUploads: MiddlewareHandler) =>
  createRoute({
    method: 'post',
    path: '/requests/{id}/attachments',
    tags: ['Photos'],
    summary: 'Add a photo to a request',
    description:
      `JPEG, PNG or WebP, at most ${PHOTO_LIMITS.maxBytes / 1024 / 1024} MB, ${PHOTO_LIMITS.maxPerRequest} per request. The type is detected from the bytes; the stored copy is re-encoded as JPEG with all metadata (including GPS) removed. ` +
      'With an `Idempotency-Key`, a retry returns the photo stored the first time with 200 and `Idempotent-Replayed: true`.',
    security: secured.security,
    middleware: [requireAuth, limitUploads] as const,
    request: {
      params: z.object({ id: z.uuid() }),
      headers: z.object({
        'idempotency-key': z.uuid().optional().describe('Client-generated UUID, one per photo'),
      }),
      body: {
        required: true,
        content: {
          'multipart/form-data': {
            schema: z.object({
              file: z
                .instanceof(File, { message: 'Attach the photo as the "file" field' })
                .meta({ type: 'string', format: 'binary', description: 'The photo' }),
            }),
          },
        },
      },
    },
    responses: {
      200: {
        description: 'Replayed: this photo was already stored with this key',
        content: { 'application/json': { schema: requestDetailSchema } },
      },
      201: {
        description: 'The request, now with the photo',
        content: { 'application/json': { schema: requestDetailSchema } },
      },
      ...problemResponses(400, 401, 404, 409, 413, 415, 422, 429),
    },
  });

const getRoute = createRoute({
  method: 'get',
  path: '/requests/{id}/attachments/{attachmentId}',
  tags: ['Photos'],
  summary: 'A photo, full size or as a thumbnail',
  ...secured,
  request: {
    params: z.object({ id: z.uuid(), attachmentId: z.uuid() }),
    query: z.object({ size: z.enum(['full', 'thumb']).default('full') }),
  },
  responses: {
    200: {
      description: 'The JPEG image',
      content: { 'image/jpeg': { schema: z.string().meta({ format: 'binary' }) } },
    },
    ...problemResponses(400, 401, 404),
  },
});

export function photoRoutes() {
  const app = new OpenAPIHono<AppEnv>();
  const uploads = new RateLimiter('uploads', 20, 60_000);
  const limitUploads = rateLimit(uploads, (c) => `user:${c.get('user')?.id ?? 'anon'}`);

  app.openapi(uploadRoute(limitUploads), async (c) => {
    const { db, photos } = c.get('deps');
    const user = c.get('user');
    const { id } = c.req.valid('param');
    const { file } = c.req.valid('form');
    const key = c.req.valid('header')['idempotency-key'];
    const result = await addPhoto(
      db,
      photos,
      user,
      id,
      new Uint8Array(await file.arrayBuffer()),
      key,
    );
    const detail = await getRequestDetail(db, user, id);
    if (result.replayed) {
      c.header('Idempotent-Replayed', 'true');
      return c.json(detail, 200);
    }
    return c.json(detail, 201);
  });

  app.openapi(getRoute, async (c) => {
    const { db, photos } = c.get('deps');
    const { id, attachmentId } = c.req.valid('param');
    const { size } = c.req.valid('query');
    const object = await getPhoto(db, photos, c.get('user'), id, attachmentId, size);
    return c.body(object.body, 200, {
      'Content-Type': 'image/jpeg',
      'Content-Length': String(object.size),
      'Content-Disposition': 'inline',
      // Never kept on disk: access can be taken away, and staff PCs are shared. The apps keep
      // the bytes in memory themselves.
      'Cache-Control': 'private, no-store',
    });
  });

  return app;
}
