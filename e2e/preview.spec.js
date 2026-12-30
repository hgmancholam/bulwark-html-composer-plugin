import { expect, test } from '@playwright/test';

const subjects = { design: 'Autumn offer', plain: 'Meeting notes', simple: 'Quick question', hostile: 'Hostile content', bcc: 'Newsletter' };

async function drafts(page, locale = 'en') {
  await page.addInitScript(() => {
    for (const key of ['bulwark-tour-completed', 'tour-completed', 'onboarding-completed', 'welcome-dismissed', 'pwa-install-dismissed']) {
      try { localStorage.setItem(key, 'true'); } catch { /* sandboxed frames */ }
    }
  });
  await page.goto(`/${locale}/login`);
  await page.locator('input:not([type="password"]):not([type="hidden"]):not([type="checkbox"])').first().fill('alice@example.org');
  await page.locator('input[type="password"]').first().fill('test-pass-123');
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.includes('/login'));
  await page.goto(`/${locale}/mail/folder/drafts`);
  await page.waitForSelector('iframe[title="plugin-html-composer-background"]', { state: 'attached' });
  await page.waitForTimeout(2000); // The plugin's hooks register after its frame appears.
}

const row = (page, subject) => page.getByText(subject, { exact: true }).first();
const composer = (page) => page.locator('[data-composer-subject],[data-composer-send]').first();

/** The plugin frame that shows the preview, and the email inside it. */
async function preview(page) {
  let found;
  await expect(async () => {
    for (const frame of page.frames()) if (await frame.locator('iframe[sandbox=""]').count()) found = frame;
    expect(found).toBeTruthy();
  }).toPass({ timeout: 15_000 });
  return { frame: found, email: found.frameLocator('iframe[sandbox=""]') };
}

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

  await page.getByRole('button', { name: 'Close', exact: true }).last().click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(composer(page)).toHaveCount(0);
});

test('Bcc recipients are shown', async ({ page }) => {
  await drafts(page);
  await row(page, subjects.bcc).click();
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

test('the normal editor opens after the warning', async ({ page }) => {
  await drafts(page);
  await row(page, subjects.design).click();
  await preview(page);
  await page.getByRole('button', { name: 'Open in the normal editor' }).click();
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
  for (const each of page.frames()) {
    const messages = await each.evaluate(() => globalThis.messages ?? []).catch(() => []);
    expect(messages.filter((text) => text.endsWith('-ran'))).toEqual([]);
  }
  expect(external).toEqual([]);
});

test('the message list opens the preview, in Spanish', async ({ page }) => {
  await drafts(page, 'es');
  await row(page, subjects.simple).click({ button: 'right' });
  await page.getByText('Más acciones').click();
  await page.getByRole('menuitem', { name: 'Previsualizar diseño' }).click();
  const { frame } = await preview(page);
  await expect(frame.getByText('Asunto')).toBeVisible();
  await page.screenshot({ path: '.local/spanish.png' });
});

test('a phone shows the preview as a page', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await drafts(page);
  await row(page, subjects.design).click();
  await page.waitForURL(/\/apps\/html-composer\/preview\//);
  const { frame, email } = await preview(page);
  await expect(email.getByText('See the offer')).toBeVisible();
  await page.screenshot({ path: '.local/phone.png' });
  await frame.getByRole('button', { name: 'Open in the normal editor' }).click();
  await page.getByRole('button', { name: 'Open anyway' }).click();
  await page.waitForURL((url) => !url.pathname.includes('/apps/'));
  await page.waitForTimeout(3000);
  await page.screenshot({ path: '.local/phone-normal.png' });
});
