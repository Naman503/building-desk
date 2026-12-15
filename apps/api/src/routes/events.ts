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
    'may see changes (fetch it again for the details); `session_ended` before the server closes',
    'the stream because the session was signed out. After any reconnect, refetch what is shown:',
    'changes made while disconnected are not replayed. 503 means live updates are reconnecting.',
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
    ...problemResponses(401, 429, 503),
  },
});

const MAX_PENDING_WRITES = 32;

export function eventRoutes() {
  const app = new OpenAPIHono<AppEnv>();

  app.openapi(streamRoute, (c) => {
    const { db, realtime, logger } = c.get('deps');
    const session = c.get('session');
    let user = c.get('user');

    // Without the database listener the stream would promise updates it cannot deliver.
    if (!realtime.isConnected) {
      c.header('Retry-After', '5');
      throw new HttpError(503, 'live_updates_unavailable', 'Live updates are reconnecting');
    }
    const release = realtime.openStream(user.id);
    if (!release) throw new HttpError(429, 'too_many_streams', 'Too many live connections open');

    c.header('Cache-Control', 'no-store');
    // Tells nginx and similar proxies not to buffer the stream.
    c.header('X-Accel-Buffering', 'no');

    return streamSSE(c, async (stream) => {
      const closeAt = Math.min(session.expiresAt, Date.now() + realtime.maxStreamMs);
      let open = true;
      let pendingWrites = 0;
      let wake: () => void = () => {};
      const close = () => {
        open = false;
        wake();
      };

      const send = async (event: string, data: unknown, id?: string) => {
        if (!open) return;
        // A client that stops reading would make queued writes grow without bound.
        // Drop it instead; it reconnects and refetches.
        if (pendingWrites >= MAX_PENDING_WRITES) return close();
        pendingWrites++;
        try {
          await stream.writeSSE({ event, data: JSON.stringify(data), id });
        } catch {
          close();
        } finally {
          pendingWrites--;
        }
      };

      const unsubscribe = realtime.subscribe((m: HubMessage) => {
        if (m.kind === 'end') close();
        else if (canSee(user, m.change)) {
          void send(
            'request',
            { requestId: m.change.requestId, type: m.change.type },
            m.change.eventId,
          );
        }
      });
      const finish = () => {
        close();
        unsubscribe();
        release();
      };
      // The client went away: free the slot now rather than at the next ping.
      stream.onAbort(finish);

      try {
        await send('ready', { closesAt: new Date(closeAt).toISOString() });
        while (open && Date.now() < closeAt) {
          await new Promise<void>((resolve) => {
            wake = resolve;
            stream.sleep(Math.min(realtime.pingMs, closeAt - Date.now())).then(() => resolve());
          });
          if (!open || Date.now() >= closeAt) break;
          // Sign-out, a disabled account or changed buildings take effect on the next ping.
          let fresh: Awaited<ReturnType<typeof loadAuthUser>>;
          let active: boolean;
          try {
            [fresh, active] = await Promise.all([
              loadAuthUser(db, user.id),
              isFamilyActive(db, session.familyId),
            ]);
          } catch (err) {
            // Database errors can carry query parameters; log only what identifies them.
            logger.warn({ error: (err as Error).name }, 'Live stream session check failed');
            break;
          }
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
