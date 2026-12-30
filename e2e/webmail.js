import { expect } from '@playwright/test';

export async function drafts(page, locale = 'en') {
  await page.addInitScript(() => {
    for (const key of ['bulwark-tour-completed', 'tour-completed', 'onboarding-completed', 'welcome-dismissed', 'pwa-install-dismissed']) {
      try { localStorage.setItem(key, 'true'); } catch { /* sandboxed frames */ }
    }
  });
  // Before this message the plugin's hooks do not exist, and Bulwark's editor would open and save over the sample.
  const started = page.waitForEvent('console', (message) => message.text().includes('"html-composer" activated'));
  await page.goto(`/${locale}/mail/folder/drafts`);
  await started;
}

export const row = (page, subject) => page.getByText(subject, { exact: true }).first();
export const composer = (page) => page.locator('[data-composer-subject],[data-composer-send]').first();

/** The plugin frame that shows the preview, and the email inside it. */
export async function preview(page) {
  let found;
  await expect(async () => {
    for (const frame of page.frames()) if (await frame.locator('iframe[sandbox=""]').count()) found = frame;
    expect(found).toBeTruthy();
  }).toPass({ timeout: 15_000 });
  return { frame: found, email: found.frameLocator('iframe[sandbox=""]') };
}
