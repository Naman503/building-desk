import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import { streamSSE } from 'hono/streaming';
import { requireAuth } from '../auth/middleware';
import { isFamilyActive } from '../auth/tokens';
import { loadAuthUser } from '../auth/users';
import { HttpError, problemResponses } from '../lib/problem';
import { canSee, type HubMessage } from '../realtime/hub';
import type { AppEnv } from '../types';

const streamRoute = createRoute({
  method: 'get',
  path: '/events',
  tags: ['Live updates'],
  summary: 'Stream live changes to the requests the caller can see',
  description: [
    'A Server-Sent Events stream, authenticated with the normal bearer token (send it in the',
    'Authorization header with a streaming fetch; tokens never go in the URL).',
    '',
    'Events: `ready` once connected; `request` with `{ requestId, type }` when a request the caller',
    'may see changes (fetch it again for the details); `resync` when changes may have been missed;',
    '`session_ended` before the server closes the stream because the session was signed out.',
    'The server also closes the stream when the access token expires (at most every 15 minutes);',
    'clients refresh the token and reconnect.',
  ].join('\n'),
  security: [{ bearerAuth: [] }],
  middleware: [requireAuth],
  responses: {
    200: {
      description: 'Event stream',
      content: { 'text/event-stream': { schema: z.string() } },
    },
    ...problemResponses(401, 429),
  },
});

export function eventRoutes() {
  const app = new OpenAPIHono<AppEnv>();

  app.openapi(streamRoute, (c) => {
    const { db, realtime } = c.get('deps');
    const session = c.get('session');
    let user = c.get('user');

    const release = realtime.openStream(user.id);
    if (!release) throw new HttpError(429, 'too_many_streams', 'Too many live connections open');

    c.header('Cache-Control', 'no-store');
    // Tells nginx and similar proxies not to buffer the stream.
    c.header('X-Accel-Buffering', 'no');

    return streamSSE(c, async (stream) => {
      const closeAt = Math.min(session.expiresAt, Date.now() + realtime.maxStreamMs);
      let open = true;
      const send = async (event: string, data: unknown, id?: string) => {
        if (!open) return;
        await stream.writeSSE({ event, data: JSON.stringify(data), id }).catch(() => {
          open = false;
        });
      };

      const unsubscribe = realtime.subscribe((m: HubMessage) => {
        if (m.kind === 'resync') void send('resync', {});
        else if (canSee(user, m.change)) {
          void send(
            'request',
            { requestId: m.change.requestId, type: m.change.type },
            m.change.eventId,
          );
        }
      });
      const finish = () => {
        open = false;
        unsubscribe();
        release();
      };
      // The client went away: free the slot now rather than at the next ping.
      stream.onAbort(finish);

      try {
        await send('ready', { closesAt: new Date(closeAt).toISOString() });
        while (open && Date.now() < closeAt) {
          await stream.sleep(Math.min(realtime.pingMs, closeAt - Date.now()));
          if (!open || Date.now() >= closeAt) break;
          // Sign-out, a disabled account or changed buildings take effect on the next ping.
          const [fresh, active] = await Promise.all([
            loadAuthUser(db, user.id),
            isFamilyActive(db, session.familyId),
          ]);
          if (!fresh || !active) {
            await send('session_ended', {});
            break;
          }
          user = fresh;
          await stream.write(': ping\n\n');
        }
      } finally {
        finish();
      }
    });
  });

  return app;
}
