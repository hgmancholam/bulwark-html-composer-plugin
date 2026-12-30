import { expect, test } from '@playwright/test';
import { body, cleanUp, head, newDraft } from './mailbox.js';
import { doubleClickFor, drafts, preview, row } from './webmail.js';

// In WebKit, requests that Bulwark's service worker makes cannot be intercepted.
test.use({ serviceWorkers: 'block' });

test.afterEach(async ({ page }) => {
  await page.close(); // An open editor could save its draft again.
  await cleanUp();
});

const button = (page, name) => page.getByRole('button', { name, exact: true });

async function expectOneCopyEach({ subject, source, alice, bob, carol }) {
  await expect.poll(async () => (await bob.find('inbox', subject)).length, { timeout: 15_000 }).toBe(1);
  await expect.poll(async () => (await carol.find('inbox', subject)).length, { timeout: 15_000 }).toBe(1);
  await new Promise((resolve) => setTimeout(resolve, 1500)); // A second copy would arrive by now.
  const [toBob, toCarol, sent] = await Promise.all([bob.find('inbox', subject), carol.find('inbox', subject), alice.find('sent', subject)]);
  const copies = [...toBob, ...toCarol, ...sent];
  expect(copies).toHaveLength(3);
  for (const copy of copies) {
    expect(body(copy)).toBe(body(source));
    expect(copy).toContain('List-Unsubscribe: <https://example.com/unsubscribe?id=1>,\r\n <mailto:unsubscribe@example.com>\r\nList-Unsubscribe-Post: List-Unsubscribe=One-Click\r\n');
    expect(head(copy)).not.toMatch(/^bcc:/im);
  }
  // Carol's own copy names her in the line her server adds; the others must not.
  for (const copy of [...toBob, ...sent]) expect(head(copy)).not.toContain('carol');
}

test('Send as is delivers one identical copy, even with double clicks', async ({ page }) => {
  const sample = await newDraft();
  await drafts(page);
  await row(page, sample.subject).click();
  await preview(page);
  await doubleClickFor(page, 'Send as is', 'Bcc (1): carol@example.org');
  await page.screenshot({ path: '.local/confirm.png' });
  expect(await sample.bob.find('inbox', sample.subject)).toHaveLength(0);
  await button(page, 'Send').dblclick();
  await expect(page.getByText('Email sent', { exact: true }).last()).toBeVisible();
  await page.screenshot({ path: '.local/sent.png' });
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expectOneCopyEach(sample);
  expect(await sample.alice.find('drafts', sample.subject)).toHaveLength(0);
  expect(await sample.alice.find('trash', sample.subject)).toHaveLength(1);
});

test('Cancel sends nothing', async ({ page }) => {
  const sample = await newDraft();
  await drafts(page);
  await row(page, sample.subject).click();
  await preview(page);
  await button(page, 'Send as is').click();
  await button(page, 'Cancel').click();
  await expect(button(page, 'Send as is')).toBeEnabled();
  await page.waitForTimeout(1500);
  expect(await sample.bob.find('inbox', sample.subject)).toHaveLength(0);
  expect(await sample.alice.find('drafts', sample.subject)).toHaveLength(1);
});

test('a lost answer keeps the draft and does not claim either way', async ({ page }) => {
  const sample = await newDraft();
  await drafts(page);
  await row(page, sample.subject).click();
  await preview(page);
  let lost = 0;
  await page.route('**/jmap/**', async (route) => {
    if (!route.request().postData()?.includes('EmailSubmission/set')) return route.continue();
    lost += 1;
    await route.fetch(); // The server sends it, but the browser never hears.
    await route.abort('connectionreset');
  });
  await button(page, 'Send as is').click();
  await button(page, 'Send').click();
  await expect(page.getByText('The email may have been sent')).toBeVisible({ timeout: 20_000 });
  await page.screenshot({ path: '.local/unconfirmed.png' });
  expect(lost).toBe(1);
  await button(page, 'OK').click();
  await button(page, 'Send as is').click();
  await expect(page.getByText('Send this email again?')).toBeVisible();
  await button(page, 'Cancel').click();
  expect(await sample.alice.find('drafts', sample.subject)).toHaveLength(1);
  await expect.poll(async () => (await sample.bob.find('inbox', sample.subject)).length).toBe(1);
});

test('a phone sends from the page', async ({ page }) => {
  const sample = await newDraft();
  await page.setViewportSize({ width: 390, height: 800 });
  await drafts(page);
  await row(page, sample.subject).click();
  const { frame } = await preview(page);
  await frame.getByRole('button', { name: 'Send as is' }).click();
  await button(page, 'Send').click();
  await expect(frame.getByText('Email sent')).toBeVisible();
  await expectOneCopyEach(sample);
  expect(await sample.alice.find('trash', sample.subject)).toHaveLength(1);
});

test('Send me a test reaches only the user and leaves the draft identical', async ({ page }) => {
  const { subject, source, alice, bob, carol } = await newDraft();
  await drafts(page);
  await row(page, subject).click();
  await preview(page);
  await doubleClickFor(page, 'Send me a test', /It goes only to alice@example\.org/);
  await page.screenshot({ path: '.local/test.png' });
  await button(page, 'Send test').dblclick();
  await expect(page.getByText('Test sent to alice@example.org', { exact: true }).last()).toBeVisible();
  const marked = `[TEST] ${subject}`;
  await expect.poll(async () => (await alice.find('inbox', marked)).length, { timeout: 15_000 }).toBe(1);
  await page.waitForTimeout(1500); // A second copy would arrive by now.
  const [received, ...more] = await alice.find('inbox', marked);
  expect(more).toHaveLength(0);
  expect(body(received)).toBe(body(source));
  expect(head(received)).not.toMatch(/bob@|carol@|^cc:|^bcc:/im);
  for (const box of [bob, carol]) for (const each of [subject, marked]) expect(await box.find('inbox', each)).toHaveLength(0);
  for (const each of [subject, marked]) expect(await alice.find('sent', each)).toHaveLength(0);
  expect(await alice.find('drafts', subject)).toEqual([source]);
  await expect(button(page, 'Send as is')).toBeEnabled();
});
