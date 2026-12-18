import { PHOTO_LIMITS } from '@building-desk/shared';
import { OpenAPIHono } from '@hono/zod-openapi';
import { Scalar } from '@scalar/hono-api-reference';
import { bodyLimit } from 'hono/body-limit';
import { compress } from 'hono/compress';
import { cors } from 'hono/cors';
import { etag } from 'hono/etag';
import { requestId } from 'hono/request-id';
import { secureHeaders } from 'hono/secure-headers';
import { HttpError, problemResponse, validationError } from './lib/problem';
import { adminRoutes } from './routes/admin';
import { aiRoutes } from './routes/ai';
import { authRoutes } from './routes/auth';
import { consoleRoutes } from './routes/console';
import { eventRoutes } from './routes/events';
import { healthRoutes } from './routes/health';
import { photoRoutes } from './routes/photos';
import { requestRoutes } from './routes/requests';
import type { AppEnv, Deps } from './types';

/** The Postgres SQLSTATE of an error, also when the driver error is wrapped as the cause. */
function postgresCode(err: unknown): string | undefined {
  for (
    let e = err as { code?: unknown; cause?: unknown } | undefined, i = 0;
    e && i < 3;
    e = e.cause as typeof e, i++
  ) {
    if (typeof e.code === 'string' && /^[0-9A-Z]{5}$/.test(e.code)) return e.code;
  }
  return undefined;
}

/** Responses that are streamed rather than built in memory: live events and photo files. */
const isStream = (path: string) =>
  path === '/v1/events' || /^\/v1\/requests\/[^/]+\/attachments\/[^/]+$/.test(path);

export function createApp(deps: Deps) {
  const app = new OpenAPIHono<AppEnv>({
    // Every validation failure becomes the same problem+json shape.
    defaultHook: (result) => {
      if (!result.success) throw validationError(result.error.issues);
    },
  });

  app.use(requestId());
  app.use(async (c, next) => {
    c.set('deps', deps);
    const start = performance.now();
    await next();
    deps.logger.info({
      requestId: c.get('requestId'),
      method: c.req.method,
      path: c.req.path,
      status: c.res.status,
      ms: Math.round(performance.now() - start),
    });
  });
  app.use(secureHeaders({ crossOriginResourcePolicy: 'same-site' }));
  app.use(
    '/v1/*',
    cors({
      origin: (origin) => (deps.env.CORS_ORIGINS.includes(origin) ? origin : null),
      credentials: true,
      allowHeaders: ['Authorization', 'Content-Type', 'Idempotency-Key'],
      exposeHeaders: ['Idempotent-Replayed', 'Retry-After', 'X-Request-Id'],
      maxAge: 600,
    }),
  );
  // Request bodies are small JSON documents, except photo uploads.
  const jsonLimit = bodyLimit({
    maxSize: 64 * 1024,
    onError: () => {
      throw new HttpError(413, 'payload_too_large', 'Request body is too large');
    },
  });
  const photoLimit = bodyLimit({
    maxSize: PHOTO_LIMITS.maxBytes + 64 * 1024,
    onError: () => {
      throw new HttpError(413, 'photo_too_large', 'Photos can be at most 8 MB');
    },
  });
  const isPhotoUpload = (method: string, path: string) =>
    method === 'POST' && /^\/v1\/requests\/[^/]+\/attachments$/.test(path);
  app.use('/v1/*', (c, next) =>
    (isPhotoUpload(c.req.method, c.req.path) ? photoLimit : jsonLimit)(c, next),
  );

  // Smaller responses for slow connections. JSON is gzipped (the compressible-type filter leaves
  // the live event stream and photos alone), and JSON reads carry an ETag, so a client that
  // already has the data gets an empty 304 instead of the same body again. The ETag hashes the
  // whole body, so it stays off the endless event stream and the photo downloads.
  app.use('/v1/*', compress());
  const jsonEtag = etag();
  app.use('/v1/*', async (c, next) => {
    if (c.req.method !== 'GET' || isStream(c.req.path)) return next();
    await jsonEtag(c, next);
    if (c.res.status === 200 || c.res.status === 304) {
      // Private data: the phone may keep it, but must check back, and no shared cache stores it.
      c.res.headers.set('Cache-Control', 'private, no-cache');
    }
  });

  app.route('/', healthRoutes());
  app.route('/v1/auth', authRoutes());
  app.route('/v1', requestRoutes());
  app.route('/v1', adminRoutes());
  app.route('/v1', consoleRoutes());
  app.route('/v1', eventRoutes());
  app.route('/v1', photoRoutes());
  app.route('/v1', aiRoutes());

  app.openAPIRegistry.registerComponent('securitySchemes', 'bearerAuth', {
    type: 'http',
    scheme: 'bearer',
    bearerFormat: 'JWT',
  });
  app.doc31('/openapi.json', {
    openapi: '3.1.0',
    info: {
      title: 'Building Desk API',
      version: '1.0.0',
      description:
        'Maintenance requests for residential buildings. Errors use application/problem+json (RFC 9457).',
    },
  });
  app.get('/docs', Scalar({ url: '/openapi.json', pageTitle: 'Building Desk API' }));

  app.notFound((c) => problemResponse(c, new HttpError(404, 'not_found', 'Route not found')));
  app.onError((err, c) => {
    if (err instanceof HttpError) return problemResponse(c, err);
    const pgCode = postgresCode(err);
    // A unique constraint lost a race with a concurrent request.
    if (pgCode === '23505') {
      return problemResponse(
        c,
        new HttpError(409, 'conflict', 'This conflicts with a recent change. Try again.'),
      );
    }
    // Database errors carry the query and its parameters in the message, which can include
    // personal data or password hashes. Log only what identifies the failure.
    deps.logger.error(
      {
        requestId: c.get('requestId'),
        error: err.name,
        pgCode,
        stack: err.stack?.split('\n').slice(1, 6),
      },
      'Unhandled error',
    );
    return problemResponse(c, new HttpError(500, 'internal_error', 'Something went wrong'));
  });

  return app;
}
