import { expect, test } from '@playwright/test';
import { body, cleanUp, newDraft } from './mailbox.js';
import { composer, drafts, preview, row } from './webmail.js';

// In WebKit, requests that Bulwark's service worker makes cannot be intercepted.
test.use({ serviceWorkers: 'block' });

test.afterEach(async ({ page }) => {
  await page.close(); // An open editor could save its draft again.
  await cleanUp();
});

/** Opens the draft while the plugin has not started, then lets it start. */
async function openEarly(page, subject) {
  await drafts(page);
  let release;
  const hold = new Promise((resolve) => { release = resolve; });
  await page.route('**/api/plugins**', async (route) => {
    await hold;
    await route.continue();
  });
  const started = page.waitForEvent('console', (message) => message.text().includes('"html-composer" activated'));
  await page.reload({ waitUntil: 'commit' });
  await row(page, subject).click();
  await expect(composer(page)).toBeVisible();
  release();
  await started;
}

test('a draft edited after opening before the plugin starts keeps its original', async ({ page }) => {
  const { subject, source, alice } = await newDraft();
  await openEarly(page, subject);
  const editor = page.locator('[contenteditable="true"]').first();
  await editor.click();
  await page.keyboard.type('first');
  await expect(page.getByText('The original design was kept')).toBeVisible();
  await page.screenshot({ path: '.local/early.png' });
  await page.getByRole('button', { name: 'OK', exact: true }).click();

  // More edits make more saves, but no more copies.
  await editor.click();
  await page.keyboard.type('second');
  await page.waitForTimeout(4000);
  const kept = await alice.find('drafts', subject);
  expect(kept).toHaveLength(2);
  expect(kept.filter((each) => each === source)).toHaveLength(1);
  expect(kept.filter((each) => body(each) !== body(source))).toHaveLength(1);

  // The copy opens in the preview like any designed draft.
  await drafts(page);
  const rows = page.getByText(subject, { exact: true });
  await expect(rows).toHaveCount(2);
  await rows.last().click();
  await preview(page);
});

test('closing the editor right after an edit keeps the original too', async ({ page }) => {
  const { subject, source, alice } = await newDraft();
  await openEarly(page, subject);
  await page.locator('[contenteditable="true"]').first().click();
  await page.keyboard.type('x');
  await page.getByRole('button', { name: 'Close', exact: true }).first().click(); // Before the 2-second automatic save.
  await expect(page.getByText('The original design was kept')).toBeVisible();
  // One draft is Bulwark's version, already saved, and the other is the original.
  await expect.poll(async () => (await alice.find('drafts', subject)).map((each) => each === source).sort()).toEqual([false, true]);
});
