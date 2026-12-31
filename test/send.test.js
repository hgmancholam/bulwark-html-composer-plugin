import { readFileSync } from 'node:fs';
import { beforeEach, expect, onTestFinished, test, vi } from 'vitest';
import { parseMessage } from '../src/lib/message.js';
import { finishTrash, moveToTrash, sendAsIs, sendTest } from '../src/send.js';

const file = (name) => new Uint8Array(readFileSync(`test/fixtures/${name}.eml`)).buffer;
const text = (bytes) => Buffer.from(bytes).toString('latin1');
const draft = { emailId: 'd1' };
let api, stored, folder, current;

beforeEach(() => {
  stored = new Map();
  folder = ['drafts'];
  current = file('bcc-unsubscribe');
  api = {
    i18n: { t: (key, vars) => (vars ? `${key} ${Object.values(vars).join()}` : key), locale: 'en' },
    storage: { get: async (key) => stored.get(key) ?? null, set: vi.fn(async (key, value) => void stored.set(key, value)), remove: async (key) => void stored.delete(key) },
    toast: { success: vi.fn() },
    ui: { alert: vi.fn(async () => {}), confirm: vi.fn(async () => true) },
    user: { getIdentities: async () => [{ id: 'x', email: 'other@example.org' }, { id: 'i1', email: 'Alice@example.org' }] },
    email: { getRaw: vi.fn(async () => current), get: async () => ({ mailboxIds: folder }), move: vi.fn(async () => { folder = ['trash']; }) },
    mailboxes: { list: async () => [{ id: 'in', role: 'inbox' }, { id: 'tr', role: 'trash' }] },
    jmap: { sendRaw: vi.fn(async () => ({ emailAccountId: 'a1' })), submitRaw: vi.fn(async () => ({})) },
  };
});
const send = async (raw = current, options = draft) => sendAsIs(api, options, { raw, message: await parseMessage(raw) });
const body = (raw) => text(raw).slice(text(raw).indexOf('\r\n\r\n'));

test('sends the same body to everyone, without Bcc, then trashes the draft', async () => {
  expect(await send()).toBe('sent');
  const [bytes, identity, options] = api.jmap.sendRaw.mock.calls[0];
  expect(body(bytes)).toBe(body(current));
  expect(text(bytes)).not.toMatch(/^Bcc:/m);
  expect(identity).toBe('i1');
  expect(options).toEqual({ envelopeRecipients: ['bob@example.org', 'alice@example.org', 'carol@example.org'] });
  expect(api.email.move).toHaveBeenCalledWith(['d1'], 'tr', 'a1');
  expect(api.toast.success).toHaveBeenCalled();
  const { items } = api.ui.confirm.mock.calls[0][0];
  expect(items).toContain('preview.bcc (1): carol@example.org');
});

test('sends nothing when the user cancels', async () => {
  api.ui.confirm.mockResolvedValue(false);
  expect(await send()).toBe('stopped');
  expect(api.jmap.sendRaw).not.toHaveBeenCalled();
  expect(stored.size).toBe(0);
});

test('sends nothing when the draft is not the one shown', async () => {
  const shown = current;
  current = file('design-cid');
  expect(await send(shown)).toBe('changed');
  expect(api.jmap.sendRaw).not.toHaveBeenCalled();
});

test.each([
  ['no recipients', 'From: alice@example.org\r\n\r\nx'],
  ['an invalid recipient', 'From: alice@example.org\r\nTo: bob@example.org, broken\r\n\r\nx'],
  ['a sender that is not the user', 'From: eve@example.org\r\nTo: bob@example.org\r\n\r\nx'],
  ['two senders', 'From: alice@example.org, eve@example.org\r\nTo: bob@example.org\r\n\r\nx'],
  ['a malformed header', 'From: alice@example.org\r\nTo: bob@example.org\r\nCc : carol@example.org\r\n\r\nx'],
  ['no sender', 'To: bob@example.org\r\n\r\nx'],
])('refuses %s', async (_, source) => {
  current = new TextEncoder().encode(source).buffer;
  expect(await send()).toBe('stopped');
  expect(api.ui.alert.mock.calls[0][0].title).toBe('send.notSent');
  expect(api.ui.confirm).not.toHaveBeenCalled();
  expect(api.jmap.sendRaw).not.toHaveBeenCalled();
});

test('a refused send keeps the draft and says so', async () => {
  api.jmap.sendRaw.mockRejectedValue(new Error('quota'));
  expect(await send()).toBe('stopped');
  expect(api.ui.alert).toHaveBeenCalledWith({ title: 'send.notSent', message: 'quota' });
  expect(api.email.move).not.toHaveBeenCalled();
  expect(stored.size).toBe(0);
});

test('an unconfirmed send keeps the draft, never retries, and warns the next time', async () => {
  api.jmap.sendRaw.mockRejectedValue(Object.assign(new Error('lost'), { code: 'send_unconfirmed' }));
  expect(await send()).toBe('stopped');
  expect(api.jmap.sendRaw).toHaveBeenCalledTimes(1);
  expect(api.ui.alert.mock.calls[0][0].title).toBe('send.unknownTitle');
  expect(api.email.move).not.toHaveBeenCalled();
  api.ui.confirm.mockResolvedValue(false);
  await send();
  expect(api.ui.confirm.mock.calls[1][0].title).toBe('send.againTitle');
  expect(api.ui.confirm.mock.calls[1][0].message).toMatch(/^send.maybeSent/);
  expect(api.jmap.sendRaw).toHaveBeenCalledTimes(1);
});

test('does not send if it cannot note the attempt', async () => {
  api.storage.set.mockRejectedValue(new Error('full'));
  expect(await send()).toBe('stopped');
  expect(api.jmap.sendRaw).not.toHaveBeenCalled();
});

test('a draft that stays after sending is reported as sent and warned about later', async () => {
  api.email.move.mockResolvedValue();
  expect(await send()).toBe('sent');
  expect(api.ui.alert).toHaveBeenCalledWith({ title: 'send.sent', message: 'send.draftKept' });
  await send();
  expect(api.ui.confirm.mock.calls[1][0].message).toMatch(/^send.alreadySent/);
});

test('a shared draft moves within its own account', async () => {
  await send(current, { emailId: 'd1', accountId: 's1' });
  expect(api.email.getRaw).toHaveBeenCalledWith('d1', 's1');
  expect(api.email.move).toHaveBeenCalledWith(['d1'], 'tr', 's1');
});

test('a draft without a Message-ID gets the same one each time', async () => {
  current = new TextEncoder().encode('From: alice@example.org\r\nTo: bob@example.org\r\n\r\nx').buffer;
  await send();
  await send();
  const ids = api.jmap.sendRaw.mock.calls.map(([bytes]) => text(bytes).match(/^Message-ID: <[0-9a-f]{32}@example\.org>/m)[0]);
  expect(ids[0]).toBe(ids[1]);
});

const sendMeTest = async (raw = current) => sendTest(api, draft, { raw, message: await parseMessage(raw) });

test('the test goes only to the sender and leaves the draft alone', async () => {
  expect(await sendMeTest()).toBe('tested');
  const [bytes, identity, options] = api.jmap.submitRaw.mock.calls[0];
  expect(identity).toBe('i1');
  expect(options).toEqual({ envelopeRecipients: ['Alice@example.org'] });
  expect(body(bytes)).toBe(body(current));
  expect(text(bytes)).toMatch(/^Subject: \[TEST\] /m);
  expect(text(bytes)).not.toMatch(/bob@|carol@/);
  expect(api.ui.confirm.mock.calls[0][0].message).toContain('Alice@example.org');
  expect(api.jmap.sendRaw).not.toHaveBeenCalled();
  expect(api.email.move).not.toHaveBeenCalled();
  expect(stored.size).toBe(0);
});

test('no test without confirmation, with a changed draft or with a foreign sender', async () => {
  api.ui.confirm.mockResolvedValueOnce(false);
  expect(await sendMeTest()).toBe('stopped');
  const shown = current;
  current = file('design-cid');
  expect(await sendMeTest(shown)).toBe('changed');
  current = new TextEncoder().encode('From: eve@example.org\r\n\r\nx').buffer;
  expect(await sendMeTest()).toBe('stopped');
  expect(api.jmap.submitRaw).not.toHaveBeenCalled();
});

test('a failed test says whether it may have gone out', async () => {
  api.jmap.submitRaw.mockRejectedValueOnce(new Error('quota'));
  await sendMeTest();
  api.jmap.submitRaw.mockRejectedValueOnce(Object.assign(new Error('lost'), { code: 'send_unconfirmed' }));
  await sendMeTest();
  expect(api.ui.alert.mock.calls.map(([options]) => options.title)).toEqual(['send.notSent', 'test.unknownTitle']);
});

test('says who was refused when the server accepts only some', async () => {
  api.jmap.sendRaw.mockResolvedValue({ emailAccountId: 'a1', rejectedRecipients: [{ email: 'carol@example.org', smtpReply: '550 no such user' }] });
  expect(await send()).toBe('sent');
  expect(api.ui.alert.mock.calls[0][0]).toEqual({ title: 'send.partly', message: 'send.refused\ncarol@example.org: 550 no such user' });
  expect(api.toast.success).not.toHaveBeenCalled();
});

test('the confirmation shows every recipient within Bulwark\'s limits', async () => {
  const everyone = Array.from({ length: 60 }, (_, i) => `person${i}.surname@example.org`);
  current = new TextEncoder().encode(`From: alice@example.org\r\nTo: ${everyone.join(',\r\n ')}\r\n\r\nx`).buffer;
  await send();
  const { items } = api.ui.confirm.mock.calls[0][0];
  expect(items.every((item) => item.length <= 500)).toBe(true);
  for (const address of everyone) expect(items.join(' ')).toContain(address);
});

test('asks again when another tab sent it during the confirmation', async () => {
  api.ui.confirm.mockImplementationOnce(async () => {
    stored.set('send::d1', { state: 'sent', at: 5 });
    return true;
  }).mockResolvedValueOnce(false);
  expect(await send()).toBe('stopped');
  expect(api.ui.confirm.mock.calls[1][0].message).toMatch(/^send.alreadySent/);
  expect(api.jmap.sendRaw).not.toHaveBeenCalled();
});

test('the copy in Sent gets the tags of the draft, and only them', async () => {
  api.jmap.sendRaw.mockResolvedValue({ emailId: 's1', emailAccountId: 'a1' });
  api.email.get = async () => ({ mailboxIds: folder, keywords: ['$label:red', '$draft'] });
  api.email.updateKeywords = vi.fn(async () => true);
  api.toast.warning = vi.fn();
  expect(await send()).toBe('sent');
  expect(api.email.updateKeywords).toHaveBeenCalledWith('s1', { '$label:red': true }, 'a1');
  api.email.updateKeywords.mockRejectedValue(new Error('no'));
  stored.clear();
  folder = ['drafts'];
  expect(await send()).toBe('sent');
  expect(api.toast.warning).toHaveBeenCalledWith('send.tagsLost');
});

test('a scheduled send asks with its date and hands it to the server', async () => {
  const at = new Date('2030-01-02T10:00:00Z');
  await sendAsIs(api, draft, { raw: current, message: await parseMessage(current) }, at);
  expect(api.ui.confirm.mock.calls[0][0]).toMatchObject({ title: 'send.laterTitle', confirmLabel: 'send.later' });
  const [bytes, , options] = api.jmap.sendRaw.mock.calls[0];
  expect(options.delayedUntil).toBe('2030-01-02T10:00:00.000Z');
  expect(text(bytes)).toContain('Date: Wed, 02 Jan 2030 10:00:00 +0000');
});

test('a draft Bulwark refuses to move goes to the trash once it has its folders', async () => {
  vi.useFakeTimers();
  onTestFinished(() => vi.useRealTimers());
  let loaded = false;
  let trash = [{ id: 'tr', role: 'trash' }];
  const boxes = { d1: 'in', d2: 'in', d3: 'in' };
  const kept = new Map();
  const quiet = {
    email: {
      get: async (id) => ({ mailboxIds: [boxes[id]] }),
      move: async ([id]) => { if (!loaded) throw new Error('no folder with id "tr"'); boxes[id] = 'tr'; },
    },
    mailboxes: { list: async () => trash },
    storage: { get: async (key) => kept.get(key), set: async (key, value) => void kept.set(key, value), remove: async (key) => void kept.delete(key), keys: async () => [...kept.keys()] },
    log: { warn: vi.fn() },
  };
  const run = async (done) => {
    await vi.advanceTimersByTimeAsync(20_000);
    return done;
  };
  expect(await run(moveToTrash(quiet, { emailId: 'd1' }))).toBe(true);
  expect(await run(moveToTrash(quiet, { emailId: 'd2' }))).toBe(true);
  await run(finishTrash(quiet));
  expect([boxes.d1, kept.size]).toEqual(['in', 2]);
  loaded = true;
  boxes.d2 = 'sent';
  await run(finishTrash(quiet));
  expect(boxes).toEqual({ d1: 'tr', d2: 'sent', d3: 'in' });
  expect(kept.size).toBe(0);
  trash = [];
  expect(await run(moveToTrash(quiet, { emailId: 'd3' }))).toBe(false);
  expect(kept.size).toBe(0);
});

test('the confirmation repeats what looks like a mistake, and still lets it go', async () => {
  const source = (subject, html) => new TextEncoder().encode(`From: alice@example.org\r\nTo: bob@example.org\r\n${subject}Content-Type: text/html\r\n\r\n${html}`).buffer;
  current = source('', '<p>Hi {{name}}</p><img src="cid:gone"><a href="https://">Go</a><img src="C:/logo.png">');
  expect(await send()).toBe('sent');
  expect(api.ui.confirm.mock.calls[0][0].message.split('\n')).toEqual(['⚠ send.noSubject', '⚠ warn.variables {{name}}', '⚠ warn.missingImages gone', '⚠ edit.emptyLink', '⚠ edit.unreachable C:/logo.png']);
  stored.clear();
  current = source('Subject: Hi\r\n', '<p>Hi</p>');
  await send();
  expect(api.ui.confirm.mock.calls[1][0].message).toBeUndefined();
});
