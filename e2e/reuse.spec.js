import { expect, test } from '@playwright/test';
import { cleanUp, head, mailbox, newDraft, track } from './mailbox.js';
import { drafts, previewFromList } from './webmail.js';
import { parseMessage } from '../src/lib/message.js';

// So the test can answer for the server.
test.use({ serviceWorkers: 'block' });
test.afterEach(async ({ page }) => {
  await page.close();
  await cleanUp();
});

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const editorOf = (page) => page.frameLocator('[data-plugin-page^="html-composer/editor"] iframe');
const emailOf = (frame) => frame.frameLocator('iframe[sandbox="allow-same-origin"]');

async function newEmail(page) {
  await drafts(page);
  await expect(async () => {
    await page.getByRole('link', { name: 'New HTML email' }).or(button(page, 'New HTML email')).first().click({ timeout: 2000 });
    await expect(page).toHaveURL(/html-composer\/editor/, { timeout: 2000 });
  }).toPass({ timeout: 15_000 });
  const frame = editorOf(page);
  const fresh = button(frame, 'Discard them');
  await expect(frame.getByLabel('Subject').or(fresh)).toBeVisible({ timeout: 10_000 });
  if (await fresh.isVisible()) await fresh.click();
  return frame;
}

test('a sent email becomes a new one, and stays in Sent', async ({ page }) => {
  const { subject, source, alice, bob } = await newDraft();
  await drafts(page);
  await previewFromList(page, subject);
  await button(page, 'Send as is').click();
  await button(page, 'Send').last().click();
  await expect.poll(async () => (await alice.find('sent', subject)).length, { timeout: 15_000 }).toBe(1);
  const [sent] = await alice.find('sent', subject);
  await page.goto('/en/mail/folder/sent');
  await previewFromList(page, subject, 'More actions', 'Use design as new');
  const frame = editorOf(page);
  await expect(emailOf(frame).getByText('See the offer')).toBeVisible({ timeout: 15_000 });
  await frame.getByLabel('Subject').fill(`${subject} 2`);
  // What was changed outlives a reload.
  await page.waitForTimeout(1500);
  await page.reload();
  await button(frame, 'Continue with them').click();
  await expect(frame.getByLabel('Subject')).toHaveValue(`${subject} 2`);
  await button(frame, 'Save draft').click();
  await expect(frame.getByText('Draft saved')).toBeVisible();
  const [copy] = await alice.find('drafts', `${subject} 2`);
  const [before, after] = [await parseMessage(source), await parseMessage(copy)];
  expect(after.html.replace(/\r\n/g, '\n').trimEnd()).toBe(before.html.replace(/\r\n/g, '\n').trimEnd());
  expect(after.to).toEqual(before.to);
  expect(head(copy)).not.toMatch(/^(?:Message-ID|List-Unsubscribe|Received):/im);
  expect(await alice.find('sent', subject)).toEqual([sent]);
  expect(await bob.find('inbox', `${subject} 2`)).toHaveLength(0);
});

test('suggests contacts, and Enter takes what was typed unless one is chosen', async ({ page }) => {
  const { subject, alice } = await track();
  const word = `Zo${crypto.randomUUID().slice(0, 8)}`;
  const remove = await (await mailbox('alice')).addContact(`${word} Pérez`, `${word}@example.org`);
  try {
    const frame = await newEmail(page);
    await frame.getByLabel('Subject').fill(subject);
    const to = frame.getByRole('combobox', { name: 'To', exact: true });
    await to.click();
    await page.keyboard.type(word.toLowerCase());
    const option = frame.getByRole('option', { name: `${word} Pérez` });
    await expect(option).toBeVisible();
    await page.screenshot({ path: '.local/contacts.png' });
    await page.keyboard.press('Enter');
    await expect(frame.getByTitle('This address cannot be used')).toHaveText(word.toLowerCase());
    await page.keyboard.press('Backspace');
    await page.keyboard.press('ArrowDown');
    await expect(option).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('Enter');
    await expect(frame.getByText(`${word} Pérez`, { exact: true })).toBeVisible();
    const cc = frame.getByRole('combobox', { name: 'Cc', exact: true });
    await cc.click();
    await page.keyboard.type(word);
    await option.click();
    await button(frame, 'Save draft').click();
    await expect(frame.getByText('Draft saved')).toBeVisible();
    const saved = await parseMessage((await alice.find('drafts', subject))[0]);
    const person = [{ name: `${word} Pérez`, address: `${word}@example.org` }];
    expect([saved.to, saved.cc]).toEqual([person, person]);
  } finally {
    await remove();
  }
});

test('adds the signature of the sender, and warns before it sends', async ({ page }) => {
  const { subject, bob } = await track();
  const pixel = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  // Only in this page: a signature on the server would reach the other tests.
  await page.route(/\/jmap\/?(?:\?.*)?$/, async (route) => {
    if (!route.request().postData()?.includes('Identity/get')) return route.fallback();
    const response = await route.fetch();
    const json = await response.json();
    for (const [name, result] of json.methodResponses) if (name === 'Identity/get') for (const each of result.list) each.htmlSignature = `<p>Alice, Sales</p><img alt="Logo" src="data:image/png;base64,${pixel}">`;
    await route.fulfill({ response, json });
  });
  const frame = await newEmail(page);
  await frame.getByLabel('To', { exact: true }).fill('bob@example.org');
  await frame.getByLabel('To', { exact: true }).press('Enter');
  await frame.getByLabel('Subject').fill(subject);
  await button(frame, 'Button').click();
  await button(frame, 'Signature').click();
  await expect(emailOf(frame).getByText('Alice, Sales')).toBeVisible();
  await page.screenshot({ path: '.local/signature.png' });
  await button(frame, 'Send').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('A link or button has no address yet.')).toBeVisible();
  await page.screenshot({ path: '.local/warnings.png' });
  await expect(dialog.getByText('To (1): bob@example.org')).toBeVisible();
  await button(dialog, 'Send').click();
  await expect.poll(async () => (await bob.find('inbox', subject)).length, { timeout: 15_000 }).toBe(1);
  const { html, attachments } = await parseMessage((await bob.find('inbox', subject))[0]);
  expect(html).toMatch(/<p>Alice, Sales<\/p><img alt="Logo" src="cid:[^"]+">/);
  expect(attachments.map(({ content }) => Buffer.from(content).toString('base64'))).toEqual([pixel]);
});
