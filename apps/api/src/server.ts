import { serve } from '@hono/node-server';
import { createApp } from './app';
import { createDb } from './db/client';
import { loadEnv } from './env';
import { createLogger } from './lib/logger';
import { PostgresLimitStore } from './lib/rate-limit';
import { RealtimeHub } from './realtime/hub';
import { MemoryPhotoStore, type PhotoStore, S3PhotoStore } from './storage/photo-store';

const env = loadEnv();
const logger = createLogger(env.LOG_LEVEL, env.NODE_ENV === 'development');
const { db, pool } = createDb(env.DATABASE_URL);
const realtime = new RealtimeHub(env.DATABASE_URL, logger);
await realtime.start();
let photos: PhotoStore;
if (env.S3_BUCKET && env.S3_ACCESS_KEY_ID && env.S3_SECRET_ACCESS_KEY) {
  photos = new S3PhotoStore({
    endpoint: env.S3_ENDPOINT,
    region: env.S3_REGION,
    bucket: env.S3_BUCKET,
    accessKeyId: env.S3_ACCESS_KEY_ID,
    secretAccessKey: env.S3_SECRET_ACCESS_KEY,
    forcePathStyle: env.S3_FORCE_PATH_STYLE,
  });
} else {
  logger.warn('S3_BUCKET is not set: photos are kept in memory and lost on restart');
  photos = new MemoryPhotoStore();
}
const app = createApp({
  db,
  env,
  logger,
  realtime,
  photos,
  limits: new PostgresLimitStore(db),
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
    await pool.end();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
};
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
