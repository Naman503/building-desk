import { defineConfig } from 'tsdown';

export default defineConfig({
  entry: {
    server: 'src/server.ts',
    migrate: 'src/db/migrate.ts',
    seed: 'src/db/seed.ts',
    worker: 'src/worker.ts',
  },
  format: 'esm',
  platform: 'node',
  target: 'node22',
  dts: false,
  // The shared workspace package ships TypeScript source, so it is bundled in.
  deps: { alwaysBundle: ['@building-desk/shared'] },
});
