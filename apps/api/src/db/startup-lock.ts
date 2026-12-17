import type pg from 'pg';

/** Any fixed number: the advisory lock that start-up tasks (migrations, demo seed) share. */
const STARTUP_LOCK = 4_242_001;

/**
 * Runs `task` while holding a Postgres advisory lock, so when several API instances start at
 * once, one migrates (or seeds) and the others wait, then find the work done.
 */
export async function withStartupLock<T>(pool: pg.Pool, task: () => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('select pg_advisory_lock($1)', [STARTUP_LOCK]);
    return await task();
  } finally {
    await client.query('select pg_advisory_unlock($1)', [STARTUP_LOCK]).catch(() => {});
    client.release();
  }
}
