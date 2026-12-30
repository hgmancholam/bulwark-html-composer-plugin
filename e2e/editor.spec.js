import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { body, cleanUp, head, newDraft, track } from './mailbox.js';
import { composer, drafts, previewFromList, row } from './webmail.js';
import { parseMessage } from '../src/lib/message.js';

test.afterEach(async ({ page }) => {
  await page.close();
  await cleanUp();
});

const PNG = readFileSync('e2e/pixel.png');
const HTML = `<!DOCTYPE html>
<html><head><meta charset="utf-8"><style>.b{color:#fff}</style></head><body bgcolor="#eeeeee">
<!--[if mso]><p>Outlook</p><![endif]-->
<table width="600" style="background:#ffffff"><tr><td>Hello &ntilde; <b>Bob</b></td></tr>
<tr><td bgcolor="#0066cc"><a class="b" href="https://example.com/a">See more</a></td></tr></table>
</body></html>
`;

const frameOf = (page) => page.frameLocator('[data-plugin-page^="html-composer/editor"] iframe');
const emailOf = (frame) => frame.frameLocator('iframe[sandbox="allow-same-origin"]');
const view = (frame, name) => frame.getByRole('radio', { name, exact: true }).click();
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const codeOf = (frame) => frame.getByLabel('HTML code');
const readCode = async (frame) => (await frame.locator('.cm-line').allTextContents()).join('\n');
const expectCode = (frame, value) => (value instanceof RegExp ? expect.poll(() => readCode(frame)).toMatch(value) : expect.poll(() => readCode(frame)).toBe(value));
async function writeCode(page, frame, html) {
  await codeOf(frame).click();
  await page.keyboard.press('ControlOrMeta+a');
  if (html) await page.keyboard.insertText(html);
  else await page.keyboard.press('Backspace');
}
const importHtml = (frame, html) => frame.locator('input[accept*=".html"]').setInputFiles({ name: 'design.html', mimeType: 'text/html', buffer: Buffer.from(html) });

async function newEmail(page) {
  await drafts(page);
  // A click while Bulwark is still starting can get lost.
  await expect(async () => {
    await page.getByRole('link', { name: 'New HTML email' }).or(page.getByRole('button', { name: 'New HTML email' })).first().click({ timeout: 2000 });
    await expect(page).toHaveURL(/html-composer\/editor/, { timeout: 2000 });
  }).toPass({ timeout: 15_000 });
  const frame = frameOf(page);
  await expect(frame.getByLabel('Subject').or(button(frame, 'Continue with them'))).toBeVisible({ timeout: 10_000 });
  return frame;
}

// New messages move the list, and a click can land on another row.
const editFromPreview = (page, subject) =>
  expect(async () => {
    if (!(await button(page, 'Edit HTML').isVisible())) await row(page, subject).click({ timeout: 2000 });
    await button(page, 'Edit HTML').click({ timeout: 5000 });
  }).toPass({ timeout: 25_000 });

const editFromList = (page, subject) => previewFromList(page, subject, 'More actions', 'Edit design');

const save = async (frame) => {
  await button(frame, 'Save draft').click();
  await expect(frame.getByText('Draft saved')).toBeVisible();
};

test('writes, saves, tests and sends a designed email', async ({ page }) => {
  const { subject, alice, bob } = await track();
  const frame = await newEmail(page);
  await frame.getByLabel('To', { exact: true }).fill('Bob Example <bob@example.org>');
  await frame.getByLabel('Subject').fill(subject);
  await importHtml(frame, HTML);
  const email = emailOf(frame);
  await email.getByText('See more').click();
  await frame.getByLabel('Link address').fill('example.com/new?a=1&b=2');
  await frame.getByLabel('Link address').press('Enter');
  await email.getByText('Bob', { exact: true }).dblclick();
  await page.keyboard.type('Robert');
  await page.screenshot({ path: '.local/editor-visual.png' });
  const expected = HTML.replace('<b>Bob</b>', '<b>Robert</b>').replace('https://example.com/a', 'https://example.com/new?a=1&amp;b=2');
  await view(frame, 'HTML');
  await expectCode(frame, expected);
  await page.screenshot({ path: '.local/editor-html.png' });

  await save(frame);
  await frame.getByLabel('Cc', { exact: true }).fill('alice@example.org');
  await save(frame);
  expect(await alice.find('drafts', subject)).toHaveLength(1);
  await button(frame, 'Send me a test').click();
  await button(page, 'Send test').click();
  await expect.poll(async () => (await alice.find('inbox', `[TEST] ${subject}`)).length, { timeout: 15_000 }).toBe(1);
  await button(frame, 'Send').click();
  await expect(page.getByText('To (1): bob@example.org')).toBeVisible();
  await button(page.getByRole('dialog'), 'Send').click();
  await expect(frame.getByText('Email sent')).toBeVisible();
  await expect.poll(async () => (await bob.find('inbox', subject)).length, { timeout: 15_000 }).toBe(1);
  const message = await parseMessage((await bob.find('inbox', subject))[0]);
  expect(message.html.replace(/\r\n/g, '\n').trimEnd()).toBe(expected.trimEnd());
  expect(message.text.trim()).toBe('Hello ñ Robert\n\nSee more (https://example.com/new?a=1&b=2)');
  expect(await alice.find('drafts', subject)).toHaveLength(0);
});

test('editing a draft keeps its images, other headers and the rest of the code', async ({ page }) => {
  const { subject, source, alice } = await newDraft();
  await drafts(page);
  await editFromPreview(page, subject);
  const frame = frameOf(page);
  await emailOf(frame).getByText('See the offer').click();
  await emailOf(frame).getByText('See the offer').evaluate((el) => {
    const text = el.ownerDocument.createTreeWalker(el, 4).nextNode();
    el.ownerDocument.getSelection().collapse(text, text.length);
  });
  await page.keyboard.type(' now');
  await save(frame);
  const [saved, ...more] = await alice.find('drafts', subject);
  expect(more).toHaveLength(0);
  expect(await alice.find('trash', subject)).toEqual([source]);
  const [before, after] = [await parseMessage(source), await parseMessage(saved)];
  expect(after.html.replace(/\r\n/g, '\n').trimEnd()).toBe(before.html.replace(/\r\n/g, '\n').trimEnd().replace('See the offer', 'See the offer now'));
  expect(after.attachments.map(({ content }) => Buffer.from(content).toString('base64'))).toEqual(before.attachments.map(({ content }) => Buffer.from(content).toString('base64')));
  expect(head(saved)).toContain('List-Unsubscribe: <https://example.com/unsubscribe?id=1>,\r\n <mailto:unsubscribe@example.com>');
  expect(head(saved)).toMatch(/^Bcc: .*carol@example\.org/m);

  // The page's address still has the first id.
  await page.reload();
  await expect(emailOf(frame).getByText('See the offer now')).toBeVisible();

  // It opens again with the same code.
  await drafts(page);
  await editFromPreview(page, subject);
  await view(frame, 'HTML');
  expect((await readCode(frame)).trimEnd()).toBe(after.html.replace(/\r\n/g, '\n').trimEnd());
  await expect(button(frame, 'Save draft')).toBeDisabled();
});

test('a change in one view shows in the other, and undo follows', async ({ page }) => {
  const frame = await newEmail(page);
  await importHtml(frame, HTML);
  await emailOf(frame).getByText('See more').click();
  await page.waitForTimeout(900); // The next change is another step.
  await page.keyboard.type('X');
  await view(frame, 'HTML');
  await expectCode(frame, /X/);
  await page.waitForTimeout(900);
  await writeCode(page, frame, HTML.replace('Hello', 'Goodbye').replace('</b>', ''));
  await expect(frame.getByText('Line 4: <b> is not closed').first()).toBeVisible();
  await expect(frame.locator('.cm-lintRange-error')).toHaveText('<b');
  await expect(frame.frameLocator('iframe[sandbox=""]').getByText('Goodbye')).toBeVisible();
  await codeOf(frame).press('ControlOrMeta+z');
  await expectCode(frame, /X/);
  await view(frame, 'Visual');
  await button(frame, 'Undo').click();
  await expect(emailOf(frame).getByText('See more', { exact: true })).toBeVisible();
  await button(frame, 'Redo').click();
  await expect(emailOf(frame).getByText('X')).toBeVisible();
});

test('completes tags and attributes, closes tags, and puts the code in order', async ({ page }) => {
  const frame = await newEmail(page);
  await view(frame, 'HTML');
  await writeCode(page, frame, '');
  await page.keyboard.type('<tab');
  await expect(frame.getByRole('option', { name: 'table', exact: true })).toBeVisible();
  await page.screenshot({ path: '.local/complete.png' });
  await page.waitForTimeout(100); // CodeMirror ignores a choice made at once.
  await page.keyboard.press('Enter');
  await page.keyboard.type('>');
  await expectCode(frame, '<table></table>');
  await writeCode(page, frame, '<table><tr><td>Hi <b>you</b></td></tr></table>');
  await button(frame, 'Format code').click();
  await expectCode(frame, '<table>\n  <tr>\n    <td>Hi <b>you</b></td>\n  </tr>\n</table>\n');
  await button(frame, 'Undo').click();
  await expectCode(frame, '<table><tr><td>Hi <b>you</b></td></tr></table>');
  await writeCode(page, frame, '<tabel>');
  await button(frame, 'Format code').click();
  await expect(page.getByText('Fix the errors first').last()).toBeVisible();
});

test('from a draft, goes to the preview and back, and exits to the mail', async ({ page }) => {
  const { subject, alice } = await newDraft();
  await drafts(page);
  await editFromPreview(page, subject);
  const frame = frameOf(page);
  await frame.getByLabel('Subject').fill(`${subject} 2`);
  await button(frame, 'Preview').click();
  const dialog = page.getByRole('dialog');
  await expect(button(dialog, 'Edit HTML')).toBeVisible();
  await expect.poll(async () => (await alice.find('drafts', `${subject} 2`)).length).toBe(1);
  await button(dialog, 'Edit HTML').click();
  await expect(dialog).toBeHidden();
  await expect(frame.getByLabel('Subject')).toHaveValue(`${subject} 2`);
  await page.screenshot({ path: '.local/draft-buttons.png' });
  await button(frame, 'Exit').click();
  await expect(page).not.toHaveURL(/html-composer/);
  await expect(row(page, `${subject} 2`)).toBeVisible();
});

test('from a draft, goes to Bulwark\'s editor after a warning, with the changes', async ({ page }) => {
  const { subject } = await newDraft();
  await drafts(page);
  await editFromPreview(page, subject);
  const frame = frameOf(page);
  await frame.getByLabel('Subject').fill(`${subject} 2`);
  await button(frame, 'Use the traditional editor').click();
  await expect(page.getByText("Bulwark's editor may damage the design")).toBeVisible();
  await button(page, 'Open anyway').click();
  await expect(page).not.toHaveURL(/html-composer/);
  await page.getByRole('button', { name: /^Edit/ }).first().click();
  await expect(composer(page)).toBeVisible();
});

test('keeps the options and tags of the email', async ({ page }) => {
  const { subject, alice } = await track();
  const frame = await newEmail(page);
  await frame.getByLabel('Subject').fill(subject);
  const pick = async (menu, role, name) => {
    await frame.getByRole('button', { name: menu }).click();
    await page.getByRole(role, { name }).click();
  };
  await pick('Options', 'menuitemcheckbox', /read receipt/);
  await pick('Options', 'menuitemradio', 'High');
  await pick('Tags', 'menuitemcheckbox', 'Red');
  await frame.getByRole('button', { name: 'Options (2)' }).click();
  await expect(page.getByRole('menuitemradio', { name: 'High' })).toBeChecked();
  await page.screenshot({ path: '.local/options.png' });
  await page.keyboard.press('Escape');
  await save(frame);
  const [saved] = await alice.find('drafts', subject);
  expect(head(saved)).toContain('Disposition-Notification-To: alice@example.org\r\nX-Priority: 1 (Highest)\r\nImportance: high');

  await drafts(page);
  await editFromList(page, subject);
  await expect(frame.getByRole('button', { name: 'Options (2)' })).toBeVisible();
  await expect(frame.getByRole('button', { name: 'Tags (1)' })).toBeVisible();
});

test('recipients become chips', async ({ page }) => {
  const { subject, alice } = await track();
  const frame = await newEmail(page);
  await frame.getByLabel('Subject').fill(subject);
  const to = frame.getByLabel('To', { exact: true });
  await to.click();
  await page.keyboard.type('"Doe, Bob" <bob@example.org>,carol@example.org, dan');
  await page.keyboard.press('Enter');
  await expect(frame.getByText('Doe, Bob', { exact: true })).toBeVisible();
  await expect(frame.getByTitle('This address cannot be used')).toHaveText('dan');
  await page.screenshot({ path: '.local/chips.png' });
  await button(frame, 'Remove dan').click();
  await to.click();
  await page.keyboard.press('Backspace');
  await expect(to).toHaveValue('carol@example.org');
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('alice@example.org');
  await save(frame);
  const [saved] = await alice.find('drafts', subject);
  expect(head(saved)).toContain('To: "Doe, Bob" <bob@example.org>,\r\n alice@example.org');
});

test('what is typed right after undo stays, where the change was', async ({ page }) => {
  const frame = await newEmail(page);
  await importHtml(frame, '<p>one &amp; two</p><p>last</p>');
  const email = emailOf(frame);
  await email.getByText('one & two').click();
  await page.keyboard.press('End');
  await page.keyboard.type(' three');
  await page.keyboard.press('ControlOrMeta+z');
  await page.keyboard.type('XYZ');
  await expect(email.locator('p')).toHaveText(['one & twoXYZ', 'last']);
  await page.keyboard.press('ControlOrMeta+z');
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await page.keyboard.type('!');
  await expect(email.locator('p')).toHaveText(['one & twoXYZ!', 'last']);
  await view(frame, 'HTML');
  await expectCode(frame, /^<p>one &amp; twoXYZ!<\/p><p>last<\/p>$/);
});

test('builds an email without code', async ({ page }) => {
  const { subject, alice } = await track();
  const frame = await newEmail(page);
  await frame.getByLabel('Subject').fill(subject);
  const email = emailOf(frame);
  await button(frame, 'Title').click();
  await expect(email.getByText('Your title')).toBeFocused();
  await page.keyboard.type('Summer sale');
  await button(frame, 'Center').click();
  await button(frame, 'Text').click();
  await expect(email.getByText('Write your text here')).toBeFocused();
  await page.keyboard.type('Only this week');
  await button(frame, 'Button').click();
  await expect(email.getByText('Button text')).toBeVisible();
  await expect(frame.getByText('has no address yet')).toBeVisible();
  await page.keyboard.type('Buy');
  await frame.getByLabel('Link address').fill('https://example.com/buy');
  await frame.getByLabel('Link address').press('Enter');
  await expect(frame.getByText('has no address yet')).toBeHidden();
  await button(frame, 'Move up').click();
  await button(frame, 'Columns').click();
  await expect(email.getByText('Write your text here')).toHaveCount(2);
  await frame.getByRole('group', { name: 'Add' }).locator('input[type=file]').setInputFiles({ name: 'dot.png', mimeType: 'image/png', buffer: PNG });
  await expect(email.locator('img')).toBeVisible();
  await button(frame, 'Delete').click();
  await expect(email.locator('img')).toHaveCount(0);
  await button(frame, 'Undo').click();
  await expect(email.locator('img')).toBeVisible();
  await page.screenshot({ path: '.local/palette.png' });
  await save(frame);
  const { html, attachments } = await parseMessage((await alice.find('drafts', subject))[0]);
  expect(html).toMatch(/text-align: center">Summer sale<\/h1>\s*<p[^>]*><a href="https:\/\/example\.com\/buy"[^>]*>Buy<\/a><\/p>\s*<table[^]*<\/table>\s*<p[^>]*>Only this week<\/p>/);
  expect(attachments).toHaveLength(1);
});

test('drags blocks into the email and to another place', async ({ page }) => {
  const frame = await newEmail(page);
  const email = emailOf(frame);
  const tile = (name) => button(frame, name);
  const dragTo = async (from, to, edge) => {
    const [a, b] = [await from.boundingBox(), await to.boundingBox()];
    await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
    await page.mouse.down();
    await page.mouse.move(b.x + 20, b.y + b.height / 2, { steps: 4 });
    await page.mouse.move(b.x + 20, edge === 'top' ? b.y + 2 : b.y + b.height - 2, { steps: 2 });
    await expect(frame.locator('[data-drop-line]')).toBeVisible();
    await page.screenshot({ path: '.local/drag.png' });
    await page.mouse.up();
  };
  await tile('Text').click();
  await expect(email.locator('p')).toHaveCount(1);
  await dragTo(tile('Title'), email.locator('p'), 'top');
  await expect(email.locator('p, h1')).toHaveText(['Your title', 'Write your text here']);
  await dragTo(tile('Button'), email.locator('h1'), 'bottom');
  await expect(email.locator('p, h1')).toHaveText(['Your title', 'Button text', 'Write your text here']);
  await frame.getByLabel('Size').selectOption('24');
  await expect(email.locator('a')).toHaveCSS('font-size', '24px');
  await page.screenshot({ path: '.local/panel.png' });
  await dragTo(frame.getByTitle('Drag to move'), email.locator('h1'), 'top');
  await expect(email.locator('p, h1')).toHaveText(['Button text', 'Your title', 'Write your text here']);
  // Dropped outside the email, nothing changes.
  await tile('Line').hover();
  await page.mouse.down();
  await tile('Title').hover();
  await page.mouse.up();
  await expect(email.locator('hr')).toHaveCount(0);
});

test.describe('dark theme', () => {
  test.use({ colorScheme: 'dark', viewport: { width: 1300, height: 760 } });
  test('the format bar keeps its height, so the email does not move on a click', async ({ page }) => {
    const frame = await newEmail(page);
    const top = async () => (await frame.locator('iframe[sandbox="allow-same-origin"]').boundingBox()).y;
    const before = await top();
    await button(frame, 'Button').click();
    await expect(frame.getByLabel('Link address')).toBeVisible();
    await page.waitForTimeout(500);
    await page.screenshot({ path: '.local/bar-dark.png' });
    for (const name of ['Discard draft', 'Delete']) {
      await button(frame, name).hover();
      await expect(button(frame, name)).toHaveCSS('color', 'rgb(239, 68, 68)'); // As in Bulwark's editor.
    }
    await emailOf(frame).locator('a').click();
    // The notice about the empty address goes once it has one.
    await frame.getByLabel('Link address').fill('example.com');
    await frame.getByLabel('Link address').press('Enter');
    await expect(frame.getByText('has no address yet')).toBeHidden();
    expect(await top()).toBe(before);
  });
});

test('continues a message from the traditional editor', async ({ page }) => {
  const { subject, alice } = await track();
  await drafts(page);
  await expect(async () => {
    await page.getByRole('button', { name: /^(Compose|New message)/ }).first().click({ timeout: 2000 });
    await expect(composer(page)).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 15_000 });
  await page.locator('[data-composer-subject] input').first().fill(subject);
  await page.locator('[contenteditable=true]').last().click();
  await page.keyboard.type('Started here');
  await page.screenshot({ path: '.local/composer.png' });
  await page.getByRole('button', { name: 'HTML editor', exact: true }).click();
  const frame = frameOf(page);
  await expect(frame.getByLabel('Subject')).toHaveValue(subject, { timeout: 20_000 });
  await expect(emailOf(frame).getByText('Started here')).toBeVisible();
  await page.waitForTimeout(3000); // A late save would leave a second draft.
  expect(await alice.find('drafts', subject)).toHaveLength(1);
});

test('schedules an email', async ({ page }) => {
  const { subject, alice, bob } = await track();
  const frame = await newEmail(page);
  await frame.getByLabel('Subject').fill(subject);
  await frame.getByLabel('To', { exact: true }).fill('bob@example.org');
  const times = frame.getByRole('dialog', { name: 'Schedule send' });
  await button(frame, 'Schedule send').click();
  await expect(times.getByRole('button').first()).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(times).toHaveCount(0);
  await button(frame, 'Schedule send').click();
  const past = new Date(Date.now() - 60_000);
  const iso = (date) => new Date(date - date.getTimezoneOffset() * 60_000).toISOString();
  await times.getByLabel('Date', { exact: true }).fill(iso(past).slice(0, 10));
  await times.getByLabel('Time', { exact: true }).fill(iso(past).slice(11, 16));
  await button(times, 'Schedule send').click();
  await expect(times.getByRole('alert')).toHaveText('Choose a future date and time.');
  const at = new Date();
  at.setDate(at.getDate() + 1);
  at.setHours(8, 0, 0, 0);
  await times.getByRole('button', { name: /^Tomorrow morning/ }).click();
  await expect(page.getByText('Will be sent:')).toBeVisible();
  await button(page.getByRole('dialog'), 'Schedule').click();
  await expect(frame.getByText('Scheduled for')).toBeVisible();
  expect(await alice.find('drafts', subject)).toHaveLength(0);
  expect(await bob.find('inbox', subject)).toHaveLength(0);
  const [sendAt, ...more] = await alice.cancelScheduled(subject);
  expect(more).toHaveLength(0);
  expect(Math.abs(new Date(sendAt) - at)).toBeLessThan(120_000);
});

test('schedules an email for a typed date and time', async ({ page }) => {
  const { subject, alice } = await track();
  const frame = await newEmail(page);
  await frame.getByLabel('Subject').fill(subject);
  await frame.getByLabel('To', { exact: true }).fill('bob@example.org');
  await button(frame, 'Schedule send').click();
  const times = frame.getByRole('dialog', { name: 'Schedule send' });
  await times.getByLabel('Time', { exact: true }).fill('09:30');
  await button(times, 'Schedule send').click();
  await button(page.getByRole('dialog'), 'Schedule').click();
  await expect(frame.getByText('Scheduled for')).toBeVisible();
  const at = new Date();
  at.setDate(at.getDate() + 1);
  at.setHours(9, 30, 0, 0);
  const [sendAt] = await alice.cancelScheduled(subject);
  expect(Math.abs(new Date(sendAt) - at)).toBeLessThan(120_000);
});

test('discards right after a reload, with nothing else changing in the mailbox', async ({ page }) => {
  const { subject, alice } = await newDraft();
  await drafts(page);
  await editFromPreview(page, subject);
  const frame = frameOf(page);
  await expect(frame.getByLabel('Subject')).toHaveValue(subject, { timeout: 15_000 });
  await page.reload();
  await expect(frame.getByLabel('Subject')).toHaveValue(subject, { timeout: 15_000 });
  await button(frame, 'Discard draft').click();
  await button(page.getByRole('dialog'), 'Discard').click();
  await expect(frame.getByText('Draft discarded')).toBeVisible({ timeout: 15_000 });
  // Bulwark may only have its folders once it is back in the mail.
  await drafts(page);
  await expect.poll(async () => (await alice.find('trash', subject)).length, { timeout: 20_000 }).toBe(1);
});

test('expands, moves to a new tab, and discards', async ({ page }) => {
  const { subject, alice } = await newDraft();
  await drafts(page);
  await editFromPreview(page, subject);
  const frame = frameOf(page);
  // A click while the page is still loading can get lost.
  await expect(async () => {
    await button(frame, 'Expand').click({ timeout: 2000 });
    await expect(frame.getByLabel('Subject')).toBeHidden({ timeout: 2000 });
  }).toPass({ timeout: 15_000 });
  await page.screenshot({ path: '.local/wide.png' });
  await button(frame, 'Show the fields').click();
  const [tab] = await Promise.all([page.waitForEvent('popup'), button(frame, 'Open in a new tab').click()]);
  await expect(page).not.toHaveURL(/html-composer/);
  const other = frameOf(tab);
  await expect(other.getByLabel('Subject')).toHaveValue(subject, { timeout: 15_000 });
  await other.getByLabel('Subject').fill('changed');
  await button(other, 'Discard draft').click();
  await button(tab.getByRole('dialog'), 'Discard').click();
  await expect(other.getByText('Draft discarded')).toBeVisible({ timeout: 15_000 });
  // The new tab may have no folders; the one in the mail then moves the draft.
  await expect.poll(async () => (await alice.find('drafts', subject)).length, { timeout: 20_000 }).toBe(0);
  expect(await alice.find('trash', subject)).toHaveLength(1);
  await tab.waitForTimeout(1000);
  await tab.reload();
  await expect(other.getByText('unsaved changes')).toHaveCount(0);
});

test('embeds an image and attaches a file', async ({ page }) => {
  const { subject, alice } = await track();
  const frame = await newEmail(page);
  await frame.getByLabel('Subject').fill(subject);
  await view(frame, 'HTML');
  await writeCode(page, frame, '<p>Look: </p>');
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowLeft');
  await frame.locator('input[accept^="image/png"]').setInputFiles({ name: 'dot.png', mimeType: 'image/png', buffer: PNG });
  await expectCode(frame, /^<p>Look: <img src="cid:[^"]+" alt="" style="max-width:100%"><\/p>$/);
  await frame.locator('input[multiple]').setInputFiles({ name: 'año.txt', mimeType: 'text/plain', buffer: Buffer.from('ñ') });
  await view(frame, 'Visual');
  await emailOf(frame).locator('img').click();
  await frame.getByLabel('Image description').fill('A dot');
  await frame.locator('input[accept^="image/png"]').first().setInputFiles({ name: 'other.png', mimeType: 'image/png', buffer: PNG });
  await save(frame);
  const message = await parseMessage((await alice.find('drafts', subject))[0]);
  expect(message.attachments.map(({ filename, disposition }) => [filename, disposition])).toEqual([['other.png', 'inline'], ['año.txt', 'attachment']]);
  expect(Buffer.from(message.attachments[0].content).equals(PNG)).toBe(true);
  expect(message.html).toContain(`<img src="cid:${message.attachments[0].contentId.slice(1, -1)}" alt="A dot"`);
});

test('offers unsaved changes back after leaving the page', async ({ page }) => {
  const { subject } = await track();
  let frame = await newEmail(page);
  await frame.getByLabel('Subject').fill(subject);
  await importHtml(frame, HTML);
  await page.waitForTimeout(1200);
  frame = await newEmail(page);
  await button(frame, 'Continue with them').click();
  await expect(frame.getByLabel('Subject')).toHaveValue(subject);
  await expect(emailOf(frame).getByText('See more')).toBeVisible();
  await page.waitForTimeout(200);
  await page.reload();
  await button(frame, 'Discard them').click();
  await expect(frame.getByLabel('Subject')).toHaveValue('');
});

test('a wrong address stops saving and sending', async ({ page }) => {
  const { subject, alice } = await track();
  const frame = await newEmail(page);
  await frame.getByLabel('Subject').fill(subject);
  await frame.getByLabel('To', { exact: true }).fill('bob@example.org, carol');
  await button(frame, 'Send').click();
  await expect(page.getByText('The draft was not saved')).toBeVisible();
  await expect(page.getByRole('dialog').getByText(/carol/)).toBeVisible();
  expect(await alice.find('drafts', subject)).toHaveLength(0);
});

test('New message opens Bulwark\'s editor unless the setting is on', async ({ page }) => {
  await drafts(page);
  await page.getByRole('button', { name: 'Compose', exact: true }).first().click();
  await expect(composer(page)).toBeVisible();
});
