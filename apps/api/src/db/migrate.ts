import { fileURLToPath, pathToFileURL } from 'node:url';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { createDb } from './client';
import { withStartupLock } from './startup-lock';

export const migrationsFolder =
  process.env.MIGRATIONS_DIR ?? fileURLToPath(new URL('../../drizzle', import.meta.url));

export async function runMigrations(databaseUrl: string, folder = migrationsFolder) {
  const { db, pool } = createDb(databaseUrl);
  try {
    await withStartupLock(pool, () => migrate(db, { migrationsFolder: folder }));
  } finally {
    await pool.end();
  }
}

// Compared as URLs, so a folder name with spaces (encoded as %20) still matches.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set');
  await runMigrations(url);
  console.warn('Migrations applied');
}
