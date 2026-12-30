import { defineConfig } from '@playwright/test';

// Needs the local test server with the plugin installed and the sample emails (npm run seed).
export default defineConfig({
  testDir: 'e2e',
  timeout: 45_000,
  workers: 3,
  fullyParallel: true,
  outputDir: '.local/e2e',
  use: { baseURL: 'http://localhost:3100', locale: 'en-US', viewport: { width: 1300, height: 850 }, screenshot: 'only-on-failure' },
});
