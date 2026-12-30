import { defineConfig } from '@playwright/test';

// Needs the local test server with the plugin installed and the sample emails (npm run seed).
export default defineConfig({
  testDir: 'e2e',
  globalSetup: './e2e/sign-in.js',
  timeout: 45_000,
  workers: 4,
  fullyParallel: true,
  outputDir: '.local/e2e',
  projects: [
    { name: 'chromium' },
    { name: 'firefox', use: { browserName: 'firefox' } },
    { name: 'webkit', use: { browserName: 'webkit' } },
  ],
  // Tall, so other drafts in the mailbox do not push the samples out of the list.
  use: { storageState: '.local/session.json', baseURL: 'http://localhost:3100', locale: 'en-US', viewport: { width: 1300, height: 1800 }, screenshot: 'only-on-failure' },
});
