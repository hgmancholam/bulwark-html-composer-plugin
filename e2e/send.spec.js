import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { drafts, preview, row } from './webmail.js';

const SERVER = 'http://localhost:3100'; // Never a real server.

/** Direct access to a local mailbox, to check what really arrived. */
async function mailbox(user) {
  const headers = { Authorization: `Basic ${btoa(`${user}@example.org:test-pass-123`)}` };
  const account = (await (await fetch(`${SERVER}/.well-known/jmap`, { headers })).json()).primaryAccounts['urn:ietf:params:jmap:mail'];
  const call = async (method, args) => {
    const body = JSON.stringify({ using: ['urn:ietf:params:jmap:core', 'urn:ietf:params:jmap:mail'], methodCalls: [[method, { accountId: account, ...args }, '0']] });
    return (await (await fetch(`${SERVER}/jmap/`, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body })).json()).methodResponses[0][1];
  };
  const folders = (await call('Mailbox/get', {})).list;
  const folder = (role) => folders.find((each) => each.role === role).id;
  return {
    async addDraft(source) {
      const { blobId } = await (await fetch(`${SERVER}/jmap/upload/${account}/`, { method: 'POST', headers: { ...headers, 'Content-Type': 'message/rfc822' }, body: source })).json();
      const { created } = await call('Email/import', { emails: { draft: { blobId, mailboxIds: { [folder('drafts')]: true }, keywords: { $draft: true, $seen: true } } } });
      expect(created?.draft).toBeTruthy();
    },
    /** The sources of the messages with this subject in a folder. */
    async find(role, subject) {
      const { ids } = await call('Email/query', { filter: { inMailbox: folder(role) }, sort: [{ property: 'receivedAt', isAscending: false }], limit: 100 });
      const { list } = await call('Email/get', { ids, properties: ['subject', 'blobId'] });
      return Promise.all(list.filter((email) => email.subject === subject).map(async ({ blobId }) => (await fetch(`${SERVER}/jmap/download/${account}/${blobId}/m.eml?accept=message/rfc822`, { headers })).text()));
    },
  };
}

const head = (source) => source.slice(0, source.indexOf('\r\n\r\n'));
const body = (source) => source.slice(source.indexOf('\r\n\r\n')).trimEnd();
const button = (page, name) => page.getByRole('button', { name, exact: true });

/** A new draft of the newsletter sample: Bcc, List-Unsubscribe, images and plain text. */
async function newDraft() {
  const subject = `Send test ${crypto.randomUUID()}`;
  const source = readFileSync('test/fixtures/bcc-unsubscribe.eml', 'latin1')
    .replace(/^Subject: .*$/m, `Subject: ${subject}`)
    .replace(/^Message-ID: .*$/m, `Message-ID: <${crypto.randomUUID()}@example.org>`);
  const alice = await mailbox('alice');
  await alice.addDraft(source);
  return { subject, source, alice, bob: await mailbox('bob'), carol: await mailbox('carol') };
}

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
  await button(page, 'Send as is').dblclick();
  await expect(page.getByText('Bcc (1): carol@example.org')).toBeVisible();
  await page.screenshot({ path: '.local/confirm.png' });
  expect(await sample.bob.find('inbox', sample.subject)).toHaveLength(0);
  await button(page, 'Send').dblclick();
  await expect(page.getByText('Email sent', { exact: true })).toBeVisible();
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
