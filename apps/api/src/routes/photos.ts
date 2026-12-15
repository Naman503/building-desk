import { PHOTO_LIMITS, requestDetailSchema } from '@building-desk/shared';
import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import { z } from 'zod';
import { requireAuth } from '../auth/middleware';
import { addPhoto, getPhoto } from '../domain/photos';
import { getRequestDetail } from '../domain/requests';
import { problemResponses } from '../lib/problem';
import { RateLimiter, rateLimit } from '../lib/rate-limit';
import type { AppEnv } from '../types';

const secured = { security: [{ bearerAuth: [] }], middleware: [requireAuth] };

const uploadRoute = createRoute({
  method: 'post',
  path: '/requests/{id}/attachments',
  tags: ['Photos'],
  summary: 'Add a photo to a request',
  description: `JPEG, PNG or WebP, at most ${PHOTO_LIMITS.maxBytes / 1024 / 1024} MB, ${PHOTO_LIMITS.maxPerRequest} per request. The type is detected from the bytes; the stored copy is re-encoded as JPEG with all metadata (including GPS) removed.`,
  ...secured,
  request: {
    params: z.object({ id: z.uuid() }),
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
    201: {
      description: 'The request, now with the photo',
      content: { 'application/json': { schema: requestDetailSchema } },
    },
    ...problemResponses(400, 401, 404, 409, 413, 415, 429),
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
    ...problemResponses(401, 404),
  },
});

export function photoRoutes() {
  const app = new OpenAPIHono<AppEnv>();
  // Photos are the most expensive thing to accept: decoding and re-encoding take real CPU.
  const uploads = new RateLimiter(20, 60_000);
  const limitUploads = rateLimit(uploads, (c) => `user:${c.get('user')?.id ?? 'anon'}`);

  app.openapi(uploadRoute, async (c) => {
    await limitUploads(c, async () => {});
    const { db, photos } = c.get('deps');
    const user = c.get('user');
    const { id } = c.req.valid('param');
    const { file } = c.req.valid('form');
    await addPhoto(db, photos, user, id, new Uint8Array(await file.arrayBuffer()));
    return c.json(await getRequestDetail(db, user, id), 201);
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
      // A photo never changes once stored; only this signed-in user's browser may keep it.
      'Cache-Control': 'private, max-age=86400, immutable',
    });
  });

  return app;
}
