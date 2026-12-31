import { readFileSync } from 'node:fs';
import { beforeEach, expect, test, vi } from 'vitest';
import { newDoc, newestOf, openCopy, openDraft, saveDraft } from '../src/edit.js';
import { parseMessage } from '../src/lib/message.js';

const file = (name) => new Uint8Array(readFileSync(`test/fixtures/${name}.eml`)).buffer;
const same = (text) => text;
let api, stored, folders, raw, order;

beforeEach(() => {
  stored = new Map();
  folders = { d1: ['drafts'] };
  raw = file('bcc-unsubscribe');
  order = [];
  api = {
    i18n: { t: (key, vars) => (vars ? `${key} ${Object.values(vars).join()}` : key) },
    storage: { get: async (key) => stored.get(key) ?? null, set: async (key, value) => void stored.set(key, value) },
    toast: { warning: vi.fn() },
    ui: { alert: vi.fn(async () => {}) },
    email: { getRaw: async () => raw, get: async (id) => ({ mailboxIds: folders[id], accountId: 'own' }), move: vi.fn(async ([id]) => { order.push('move'); folders[id] = ['trash']; }) },
    mailboxes: { list: async () => [{ id: 'tr', role: 'trash' }, { id: 'drafts', role: 'drafts' }] },
    jmap: { importRaw: vi.fn(async () => { order.push('import'); return 'd2'; }) },
  };
});
const open = () => openDraft(api, { emailId: 'd1', accountId: 'a1' }, same);
const save = (doc) => saveDraft(api, doc, same);

test('saves the new version before it moves the old one', async () => {
  const doc = await open();
  expect(await save({ ...doc, subject: 'Changed' })).toMatchObject({ emailId: 'd2', accountId: 'a1' });
  expect(order).toEqual(['import', 'move']);
  expect(api.email.move).toHaveBeenCalledWith(['d1'], 'tr', 'a1');
  const [bytes, roles, options] = api.jmap.importRaw.mock.calls[0];
  expect([roles, options.accountId]).toEqual([['drafts'], 'a1']);
  const [before, after] = [await parseMessage(raw), await parseMessage(bytes)];
  expect(after).toMatchObject({ subject: 'Changed', from: before.from, to: before.to, cc: before.cc, bcc: before.bcc });
});

test('a failed save touches nothing', async () => {
  const doc = await open();
  api.jmap.importRaw.mockRejectedValue(new Error('offline'));
  expect(await save(doc)).toBeUndefined();
  expect(api.email.move).not.toHaveBeenCalled();
  expect(api.ui.alert).toHaveBeenCalledWith({ title: 'edit.notSaved', message: 'offline' });
});

test('says when the old version stays', async () => {
  const doc = await open();
  api.email.move.mockResolvedValue();
  expect(await save(doc)).toBeTruthy();
  expect(api.toast.warning).toHaveBeenCalledWith('edit.oldKept');
});

test('text attachments keep their encoding, and the AMP version goes', async () => {
  const parts = [
    ['text/plain; charset=utf-8', 'inline', 'Hi'],
    ['text/x-amp-html; charset=utf-8', '', '<html amp4email></html>'],
    ['text/html; charset=utf-8', '', '<p>Hi</p>'],
    ['text/csv; charset=windows-1252', 'attachment; filename="a.csv"', 'a\xf1o'],
    ['text/plain', 'attachment; filename="b.txt"', 'x'],
  ].map(([type, disposition, body]) => `--b\r\nContent-Type: ${type}\r\n${disposition ? `Content-Disposition: ${disposition}\r\n` : ''}Content-Transfer-Encoding: 8bit\r\n\r\n${body}\r\n`);
  raw = Uint8Array.from(Buffer.from(`From: alice@example.org\r\nMIME-Version: 1.0\r\nContent-Type: multipart/mixed; boundary=b\r\n\r\n${parts.join('')}--b--\r\n`, 'latin1')).buffer;
  await save(await open());
  const { attachments } = await parseMessage(api.jmap.importRaw.mock.calls[0][0]);
  expect(attachments.map(({ filename, mimeType, charset }) => [filename, mimeType, charset])).toEqual([['a.csv', 'text/csv', 'windows-1252'], ['b.txt', 'text/plain', undefined]]);
  expect(Buffer.from(attachments[0].content).toString('latin1')).toBe('a\xf1o');
});

test('a wrong address or too large a message is not saved', async () => {
  const doc = await open();
  expect(await save({ ...doc, cc: 'dan' })).toBeUndefined();
  expect(await save({ ...doc, files: [{ filename: 'a', mimeType: 'a/b', content: new ArrayBuffer(20 * 1024 * 1024) }] })).toBeUndefined();
  expect(api.jmap.importRaw).not.toHaveBeenCalled();
});

test('the warning about an earlier send follows the draft', async () => {
  stored.set('send:a1:d1', { state: 'sending', at: 5 });
  await save(await open());
  expect(stored.get('send:a1:d2')).toEqual({ state: 'sending', at: 5 });
});

test('keeps a plain text version written by hand, and writes the others', async () => {
  const text = async (doc) => { await save(doc); return (await parseMessage(api.jmap.importRaw.mock.calls.at(-1)[0])).text.trim(); };
  expect(await text({ ...newDoc({ email: 'alice@example.org' }), html: '<p>New</p>' })).toBe('New');
  expect(await text({ ...newDoc({ email: 'alice@example.org' }), html: '<p>New</p>', text: 'Mine', textFor: '<p>New</p>', ownText: true })).toBe('Mine');
  // The design changed after it was written.
  expect(await text({ ...newDoc({ email: 'alice@example.org' }), html: '<p>Newer</p>', text: 'Mine', textFor: '<p>New</p>', ownText: true })).toBe('Newer');
});

test('leaves out only the embedded images the design dropped', async () => {
  const content = new ArrayBuffer(3);
  await save({ ...newDoc({ email: 'alice@example.org' }), files: [{ filename: 'old', contentId: 'a@x', embedded: true, mimeType: 'image/png', content }, { filename: 'kept', contentId: 'b@x', embedded: false, mimeType: 'image/png', content }] });
  expect((await parseMessage(api.jmap.importRaw.mock.calls[0][0])).attachments.map(({ filename }) => filename)).toEqual(['kept']);
});

test('refuses to edit a signed message', async () => {
  raw = new TextEncoder().encode('Subject: x\r\nContent-Type: multipart/signed; boundary=a\r\n\r\n--a--').buffer;
  await expect(open()).rejects.toThrow('edit.uneditable');
});

test('an old address finds the newest version, unless the old one is back in Drafts', async () => {
  await save(await open());
  folders.d2 = ['drafts'];
  expect(await newestOf(api, 'd1', 'a1')).toBe('d2');
  expect(await newestOf(api, 'other', 'a1')).toBe('other');
  folders.d1 = ['drafts'];
  expect(await newestOf(api, 'd1', 'a1')).toBe('d1');
});

test('a plain text draft keeps its text as the design', async () => {
  raw = new TextEncoder().encode('From: alice@example.org\r\nSubject: x\r\nContent-Type: text/plain; charset=utf-8\r\n\r\nDear Bob, 1 < 2\r\n\r\nBye $& \r\n').buffer;
  const doc = await open();
  expect(doc.html).toContain('>Dear Bob, 1 &lt; 2<br>\n<br>\nBye $&amp;</p>');
});

test('a sender with a character outside ASCII is refused', async () => {
  expect(await save({ ...newDoc({ email: 'a\u010aX@example.org' }) })).toBeUndefined();
  expect(api.jmap.importRaw).not.toHaveBeenCalled();
});

test('keeps tags and the star', async () => {
  const { get } = api.email;
  api.email.get = async (id) => ({ ...(await get(id)), keywords: ['$label:red', '$flagged'] });
  await save(await open());
  expect(api.jmap.importRaw.mock.calls[0][2].keywords).toEqual({ '$label:red': true, $flagged: true, $draft: true, $seen: true });
});

test('a copy is a new email, and the original stays', async () => {
  const me = [{ name: 'Alice', email: 'Alice@example.org' }];
  const original = await open();
  const copy = await openCopy(api, { emailId: 'd1', accountId: 'a1' }, me, same);
  expect(copy).toMatchObject({ draft: null, keywords: [], to: original.to, bcc: original.bcc, subject: original.subject, html: original.html });
  await save(copy);
  expect(api.email.move).not.toHaveBeenCalled();
  const [bytes, , options] = api.jmap.importRaw.mock.calls[0];
  expect(options.accountId).toBeUndefined();
  expect(Buffer.from(bytes).toString('latin1')).not.toMatch(/^(?:List-Unsubscribe|Message-ID|In-Reply-To):/im);
  // Someone else's email: their recipients are not the user's.
  expect(await openCopy(api, { emailId: 'd1' }, [{ name: 'Eve', email: 'eve@example.org' }], same)).toMatchObject({ from: { address: 'eve@example.org' }, to: '', cc: '', bcc: '' });
});
