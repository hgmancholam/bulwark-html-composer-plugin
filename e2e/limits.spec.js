import { expect, test } from '@playwright/test';
import { body, cleanUp, newDraft } from './mailbox.js';
import { drafts, preview, previewFromList, row } from './webmail.js';

test.afterEach(async ({ page }) => {
  await page.close();
  await cleanUp();
});

const button = (page, name) => page.getByRole('button', { name, exact: true });

test('a 1 MB email shows in under 2 seconds', async ({ page }) => {
  const filler = '<tr><td>Fictitious line of text for a long newsletter.</td></tr>\r\n'.repeat(16_000);
  const { subject } = await newDraft((source) => source.replace(/<\/table>/, () => `${filler}</table>`));
  await drafts(page);
  const start = Date.now();
  await row(page, subject).click();
  // Not with preview(), which can wait a second for frames that do not answer.
  const email = page.getByRole('dialog').frameLocator('iframe').frameLocator('iframe[sandbox=""]');
  await email.getByText('See the offer').waitFor();
  expect(Date.now() - start).toBeLessThan(2000);
});

test('an email with a 15 MB attachment arrives identical', async ({ page }) => {
  // Each run uses about 40 MB of the 50 MB that Stalwart lets a user upload in a period.
  test.skip(!process.env.E2E_LARGE, 'Set E2E_LARGE=1 to run it');
  test.slow();
  const line = `${'QUJD'.repeat(19)}\r\n`;
  const file = `--REL\r\nContent-Type: application/octet-stream; name="big.bin"\r\nContent-Transfer-Encoding: base64\r\nContent-Disposition: attachment; filename="big.bin"\r\n\r\n${line.repeat(Math.ceil((20 * 1024 * 1024) / line.length))}`;
  const { subject, source, bob } = await newDraft((text) => text.replace(/--REL--/, () => `${file}--REL--`));
  await drafts(page);
  await row(page, subject).click();
  const { frame } = await preview(page);
  await expect(frame.getByText('big.bin')).toBeVisible();
  await button(page, 'Send as is').click();
  await button(page, 'Send').click();
  await expect(page.getByText('Email sent', { exact: true }).last()).toBeVisible({ timeout: 30_000 });
  await expect.poll(async () => (await bob.find('inbox', subject)).length, { timeout: 20_000 }).toBe(1);
  expect(body((await bob.find('inbox', subject))[0]) === body(source)).toBe(true);
});

test('losing the connection before sending keeps the draft and sends nothing', async ({ page }) => {
  const { subject, alice, bob } = await newDraft();
  await drafts(page);
  await row(page, subject).click();
  await preview(page);
  await button(page, 'Send as is').click();
  await page.context().setOffline(true);
  await button(page, 'Send').click();
  await expect(page.getByText('The email was not sent')).toBeVisible({ timeout: 40_000 });
  await page.context().setOffline(false);
  expect(await alice.find('drafts', subject)).toHaveLength(1);
  expect(await bob.find('inbox', subject)).toHaveLength(0);
});

test.describe('dark theme', () => {
  test.use({ colorScheme: 'dark' });
  test('the email keeps its own colors', async ({ page }) => {
    await drafts(page);
    await previewFromList(page, 'Quick question');
    const { frame } = await preview(page);
    expect(await frame.locator('iframe[sandbox=""]').evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgb(255, 255, 255)');
    await page.waitForTimeout(500);
    await page.screenshot({ path: '.local/dark.png' });
  });
});
