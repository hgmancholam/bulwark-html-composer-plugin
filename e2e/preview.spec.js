import { expect, test } from '@playwright/test';
import { cleanUp, newDraft } from './mailbox.js';
import { askFrames, composer, drafts, preview, previewFromList, row } from './webmail.js';

const subjects = { design: 'Autumn offer', plain: 'Meeting notes', simple: 'Quick question', hostile: 'Hostile content' };

test.afterEach(async ({ page }) => {
  await page.close();
  await cleanUp();
});

test('a designed draft opens in the preview', async ({ page }) => {
  await drafts(page);
  await row(page, subjects.design).click();
  const { frame, email } = await preview(page);
  await expect(email.getByText('See the offer')).toBeVisible();
  expect(await email.locator('img').evaluate((img) => img.naturalWidth)).toBe(120);
  await expect(composer(page)).toHaveCount(0);
  await page.screenshot({ path: '.local/desktop.png' });

  await frame.getByRole('radio', { name: 'Mobile' }).click();
  expect(await frame.locator('iframe[sandbox=""]').evaluate((el) => el.clientWidth)).toBe(360);

  await email.getByText('See the offer').click();
  await page.waitForTimeout(500);
  await expect(email.getByText('See the offer')).toBeVisible();

  await page.getByRole('button', { name: 'Close', exact: true }).first().click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(composer(page)).toHaveCount(0);
});

test('Bcc recipients are shown', async ({ page }) => {
  const { subject } = await newDraft();
  await drafts(page);
  await row(page, subject).click();
  const { frame } = await preview(page);
  await expect(frame.getByText('Carol Example <carol@example.org>')).toBeVisible();
});

for (const name of ['plain', 'simple']) {
  test(`a ${name} draft opens in Bulwark's editor`, async ({ page }) => {
    await drafts(page);
    await row(page, subjects[name]).click();
    await expect(composer(page)).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });
}

test('the traditional editor opens after the warning', async ({ page }) => {
  await drafts(page);
  await row(page, subjects.design).click();
  await preview(page);
  await page.getByRole('button', { name: 'Use the traditional editor' }).click();
  await page.getByRole('button', { name: 'Open anyway' }).click();
  await expect(composer(page)).toBeVisible();
});

test('a hostile email runs and loads nothing', async ({ page }) => {
  const external = [];
  // Chromium also reports the requests the preview's policy blocks; those never leave.
  const outside = (request) => request.url().includes('example.com');
  page.on('requestfinished', (request) => { if (outside(request)) external.push(request.url()); });
  page.on('requestfailed', (request) => { if (outside(request) && request.failure().errorText !== 'csp') external.push(request.url()); });
  await page.addInitScript(() => {
    globalThis.messages = [];
    addEventListener('message', (event) => { if (typeof event.data === 'string') globalThis.messages.push(event.data); });
  });
  await drafts(page);
  await row(page, subjects.hostile).click();
  const { frame, email } = await preview(page);
  await expect(email.getByText('Visible text')).toBeVisible();
  await expect(frame.getByText(/loads images from the internet/)).toBeVisible();
  await email.getByRole('button', { name: 'Submit' }).click();
  await email.getByText('Link', { exact: true }).click();
  await page.waitForTimeout(2500); // Longer than its meta refresh.
  await expect(email.getByText('Visible text')).toBeVisible();
  const messages = (await askFrames(page, () => globalThis.messages)).filter(Boolean);
  expect(messages.length).toBeGreaterThan(1); // The webmail and the plugin's frames did listen.
  expect(messages.flat().filter((text) => text.endsWith('-ran'))).toEqual([]);
  expect(external).toEqual([]);
});

test('the message list opens the preview, in Spanish', async ({ page }) => {
  await drafts(page, 'es');
  await previewFromList(page, subjects.simple, 'Más acciones', 'Previsualizar diseño');
  const { frame } = await preview(page);
  await expect(frame.getByText('Asunto')).toBeVisible();
  await page.screenshot({ path: '.local/spanish.png' });
});

test('a phone shows the preview as a page', async ({ page }) => {
  // Tall, for the same reason as in playwright.config.js.
  await page.setViewportSize({ width: 390, height: 2400 });
  await drafts(page);
  await row(page, subjects.design).click();
  await page.waitForURL(/\/apps\/html-composer\/preview\//);
  const { frame, email } = await preview(page);
  await expect(email.getByText('See the offer')).toBeVisible();
  await page.screenshot({ path: '.local/phone.png' });
  await frame.getByRole('button', { name: 'Use the traditional editor' }).click();
  await page.getByRole('button', { name: 'Open anyway' }).click();
  await page.waitForURL((url) => !url.pathname.includes('/apps/'));
  await page.waitForTimeout(3000);
  await page.screenshot({ path: '.local/phone-normal.png' });
});
