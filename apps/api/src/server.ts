import { serve } from '@hono/node-server';
import { AiKeyStore } from './ai/keys';
import { OllamaClient } from './ai/ollama';
import { createConnector } from './ai/providers';
import { createApp } from './app';
import { createDb } from './db/client';
import { loadEnv } from './env';
import { startPhotoWorker } from './jobs/photo-worker';
import { createLogger } from './lib/logger';
import { PostgresLimitStore } from './lib/rate-limit';
import { RealtimeHub } from './realtime/hub';
import { hasSharedPhotoStore, photoStoreFromEnv } from './storage/photo-store';

const env = loadEnv();
const logger = createLogger(env.LOG_LEVEL, env.NODE_ENV === 'development');
const { db, pool } = createDb(env.DATABASE_URL);
const realtime = new RealtimeHub(env.DATABASE_URL, logger);
await realtime.start();
if (env.PHOTO_WORKER === 'off' && !hasSharedPhotoStore(env)) {
  // Separate workers cannot read photos kept in this process's memory.
  logger.error('PHOTO_WORKER=off needs S3 settings, so separate workers can read the uploads');
  process.exit(1);
}
const photos = photoStoreFromEnv(env, logger);
// Photos are processed off the request path. "inline" runs the worker in this process (one
// command for development and the demo); "off" leaves it to separate worker processes
// (src/worker.ts), which then need S3, since memory is not shared.
const stopWorker =
  env.PHOTO_WORKER === 'inline'
    ? await startPhotoWorker({ db, store: photos, logger, databaseUrl: env.DATABASE_URL })
    : null;
const aiKeys = new AiKeyStore(env.AI_KEYS_SECRET, logger);
await aiKeys.load(db);
// Other API instances may save keys too: pick their changes up every half minute.
const keyRefresh = setInterval(() => {
  aiKeys.load(db).catch((err) => logger.warn({ err }, 'Could not reload saved AI keys'));
}, 30_000);
keyRefresh.unref();
const app = createApp({
  db,
  env,
  logger,
  realtime,
  photos,
  limits: new PostgresLimitStore(db),
  ai: createConnector(env, aiKeys),
  aiKeys,
  ollama: OllamaClient.fromBaseUrl(env.LOCAL_AI_BASE_URL, logger),
});

const server = serve({ fetch: app.fetch, port: env.PORT }, (info) => {
  logger.info(`API listening on http://localhost:${info.port} (docs at /docs)`);
});

const shutdown = (signal: string) => {
  logger.info({ signal }, 'Shutting down');
  // Live streams would hold the server open for minutes; end them first. Clients reconnect
  // to another instance.
  void realtime.stop();
  server.close(async () => {
    await stopWorker?.();
    await pool.end();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
};
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
