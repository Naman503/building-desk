import { createDb } from './client';
import { DEMO_USERS, isSeeded, resetDatabase, seedDemoData } from './seed-data';
import { withStartupLock } from './startup-lock';

/**
 * Seeds demo data. Skips if data exists, so it is safe to run on every container start.
 * `--reset` wipes all data first.
 */
const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is not set');
const reset = process.argv.includes('--reset');

const { db, pool } = createDb(url);
try {
  // Several instances may start together: one seeds, the others then see the data and skip.
  await withStartupLock(pool, async () => {
    if (reset) await resetDatabase(db);
    if (!reset && (await isSeeded(db))) {
      console.warn('Database already has data; skipping seed (use --reset to start over)');
    } else {
      await seedDemoData(db);
      console.warn(`Seeded demo data with ${Object.keys(DEMO_USERS).length} accounts`);
    }
  });
} finally {
  await pool.end();
}
