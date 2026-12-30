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

/**
 * Double-clicks a button until `text` shows. Bulwark cancels a confirmation
 * that opens between the two clicks, because the second lands outside it.
 */
export const doubleClickFor = (page, name, text) =>
  expect(async () => {
    await page.getByRole('button', { name, exact: true }).dblclick({ timeout: 2000 });
    await expect(page.getByText(text)).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 20_000 });

/** Opens the preview from the message list's menu. New messages redraw the list and close the menu. */
export const previewFromList = (page, subject, more = 'More actions', name = 'Preview design') =>
  expect(async () => {
    await row(page, subject).click({ button: 'right', timeout: 2000 });
    await page.getByText(more).click({ timeout: 2000 });
    await page.getByRole('menuitem', { name }).click({ timeout: 2000 });
  }).toPass({ timeout: 20_000 });

/** Runs a function in every frame. In WebKit a blocked frame never answers. */
export const askFrames = (page, question) =>
  Promise.all(page.frames().map((frame) => Promise.race([frame.evaluate(question).catch(() => undefined), new Promise((resolve) => setTimeout(resolve, 1000))])));

/** The plugin frame that shows the preview, and the email inside it. */
export async function preview(page) {
  let found;
  await expect(async () => {
    const counts = await askFrames(page, () => document.querySelectorAll('iframe[sandbox=""]').length);
    found = page.frames()[counts.findIndex((count) => count > 0)];
    expect(found).toBeTruthy();
  }).toPass({ timeout: 15_000 });
  return { frame: found, email: found.frameLocator('iframe[sandbox=""]') };
}
