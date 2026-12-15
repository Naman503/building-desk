import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end tests against the running stack: `docker compose up --build`, then `pnpm e2e`.
 * PORTAL_URL points them elsewhere.
 */
export default defineConfig({
  testDir: './tests',
  fullyParallel: false,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: process.env.PORTAL_URL ?? 'http://localhost:8080',
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
