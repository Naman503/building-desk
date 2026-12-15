import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import type { AppEnv } from '../types';

const statusSchema = z.object({ status: z.enum(['ok', 'unavailable']) });
const readySchema = statusSchema.extend({
  /** Live updates degrade to manual refresh while this is reconnecting; requests still work. */
  realtime: z.enum(['connected', 'reconnecting']),
});

export function healthRoutes() {
  const app = new OpenAPIHono<AppEnv>();

  app.openapi(
    createRoute({
      method: 'get',
      path: '/health',
      tags: ['Health'],
      summary: 'Liveness: the process is up',
      responses: {
        200: { description: 'Up', content: { 'application/json': { schema: statusSchema } } },
      },
    }),
    (c) => c.json({ status: 'ok' as const }, 200),
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/ready',
      tags: ['Health'],
      summary: 'Readiness: the database is reachable',
      responses: {
        200: { description: 'Ready', content: { 'application/json': { schema: readySchema } } },
        503: {
          description: 'Not ready',
          content: { 'application/json': { schema: readySchema } },
        },
      },
    }),
    async (c) => {
      const { db, realtime } = c.get('deps');
      const live = realtime.isConnected ? ('connected' as const) : ('reconnecting' as const);
      try {
        await db.execute(sql`select 1`);
        return c.json({ status: 'ok' as const, realtime: live }, 200);
      } catch {
        return c.json({ status: 'unavailable' as const, realtime: live }, 503);
      }
    },
  );

  return app;
}
