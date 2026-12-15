import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import type { TestProject } from 'vitest/node';
import { runMigrations } from '../src/db/migrate';

let container: StartedPostgreSqlContainer | undefined;

/** One real Postgres for the whole run, migrated once. Set TEST_DATABASE_URL to reuse your own. */
export async function setup(project: TestProject) {
  let url = process.env.TEST_DATABASE_URL;
  if (!url) {
    container = await new PostgreSqlContainer('postgres:18.7-alpine').start();
    url = container.getConnectionUri();
  }
  await runMigrations(url);
  project.provide('databaseUrl', url);
}

export async function teardown() {
  await container?.stop();
}

declare module 'vitest' {
  export interface ProvidedContext {
    databaseUrl: string;
  }
}
