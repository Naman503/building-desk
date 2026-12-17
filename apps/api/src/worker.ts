import { createDb } from './db/client';
import { loadEnv } from './env';
import { startPhotoWorker } from './jobs/photo-worker';
import { createLogger } from './lib/logger';
import { photoStoreFromEnv } from './storage/photo-store';

/**
 * A photo worker on its own, for running photo processing apart from the API (see
 * docker-compose.scale.yml). Start as many as needed; they share the queue in Postgres.
 */
const env = loadEnv();
const logger = createLogger(env.LOG_LEVEL, env.NODE_ENV === 'development');
const { db, pool } = createDb(env.DATABASE_URL);
const store = photoStoreFromEnv(env, logger);
const stop = await startPhotoWorker({ db, store, logger, databaseUrl: env.DATABASE_URL });
logger.info('Photo worker started');

const shutdown = async (signal: string) => {
  logger.info({ signal }, 'Photo worker stopping');
  setTimeout(() => process.exit(1), 30_000).unref();
  // Jobs in progress finish; anything not committed returns to the queue for another worker.
  await stop();
  await pool.end();
  process.exit(0);
};
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
