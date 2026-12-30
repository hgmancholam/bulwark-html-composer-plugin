import { chromium } from '@playwright/test';

/** Signs in once for all the tests: Bulwark limits how often one can. */
export default async function signIn({ projects }) {
  const { baseURL, storageState } = projects[0].use;
  const browser = await chromium.launch();
  const page = await browser.newPage({ baseURL, locale: 'en-US' });
  const started = page.waitForEvent('console', (message) => message.text().includes('"html-composer" activated'));
  await page.goto('/en/login');
  await page.locator('input:not([type="password"]):not([type="hidden"]):not([type="checkbox"])').first().fill('alice@example.org');
  await page.locator('input[type="password"]').first().fill('test-pass-123');
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.includes('/login'));
  await started;
  await page.context().storageState({ path: storageState });
  await browser.close();
}
