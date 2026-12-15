import { OpenAPIHono } from '@hono/zod-openapi';
import { Scalar } from '@scalar/hono-api-reference';
import { bodyLimit } from 'hono/body-limit';
import { cors } from 'hono/cors';
import { requestId } from 'hono/request-id';
import { secureHeaders } from 'hono/secure-headers';
import { HttpError, problemResponse, validationError } from './lib/problem';
import { adminRoutes } from './routes/admin';
import { authRoutes } from './routes/auth';
import { healthRoutes } from './routes/health';
import { requestRoutes } from './routes/requests';
import type { AppEnv, Deps } from './types';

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
  // JSON bodies are small. Photo uploads get their own, larger limit on their route.
  app.use('/v1/*', async (c, next) => {
    if (c.req.header('content-type')?.startsWith('multipart/form-data')) return next();
    return bodyLimit({
      maxSize: 64 * 1024,
      onError: () => {
        throw new HttpError(413, 'payload_too_large', 'Request body is too large');
      },
    })(c, next);
  });

  app.route('/', healthRoutes());
  app.route('/v1/auth', authRoutes());
  app.route('/v1', requestRoutes());
  app.route('/v1', adminRoutes());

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
    deps.logger.error({ err, requestId: c.get('requestId') }, 'Unhandled error');
    return problemResponse(c, new HttpError(500, 'internal_error', 'Something went wrong'));
  });

  return app;
}
