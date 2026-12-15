import { serve } from '@hono/node-server';
import { createApp } from './app';
import { createDb } from './db/client';
import { loadEnv } from './env';
import { createLogger } from './lib/logger';
import { RealtimeHub } from './realtime/hub';

const env = loadEnv();
const logger = createLogger(env.LOG_LEVEL, env.NODE_ENV === 'development');
const { db, pool } = createDb(env.DATABASE_URL);
const realtime = new RealtimeHub(env.DATABASE_URL, logger);
await realtime.start();
const app = createApp({ db, env, logger, realtime });

const server = serve({ fetch: app.fetch, port: env.PORT }, (info) => {
  logger.info(`API listening on http://localhost:${info.port} (docs at /docs)`);
});

const shutdown = (signal: string) => {
  logger.info({ signal }, 'Shutting down');
  // Live streams would hold the server open for minutes; end them first. Clients reconnect
  // to another instance.
  void realtime.stop();
  server.close(async () => {
    await pool.end();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
};
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
