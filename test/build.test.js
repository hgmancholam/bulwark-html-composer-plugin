import { readdirSync, readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { buildMessage, isUsed, readOptions, readPeople, uneditable, writePeople } from '../src/lib/build.js';
import { parseMessage, recipientsOf } from '../src/lib/message.js';
import { checkHeaders } from '../src/lib/outgoing.js';

const latin1 = (bytes) => Buffer.from(bytes).toString('latin1');
const base = { from: { name: 'Alice', address: 'alice@example.org' }, to: [], cc: [], bcc: [], subject: 'Hi', html: '<p>Hi</p>', text: 'Hi', files: [] };
const read = (message) => parseMessage(buildMessage({ ...base, ...message }));

test('text, names and files come back the same', async () => {
  const html = `<p style="a=b">ñ 🍂 = . \t\n.\n${'x'.repeat(200)}é </p>\n<img src="cid:logo@x">`;
  const files = [
    { filename: 'logo.png', mimeType: 'image/png', contentId: '<logo@x>', content: new Uint8Array([0, 255, 13, 10]).buffer },
    { filename: 'año "1".pdf', mimeType: 'application/pdf', content: new Uint8Array(100_000).map((_, i) => i).buffer },
  ];
  const subject = `Diseño ${'muy largo '.repeat(12)}🍂`;
  const message = await read({ html, text: 'Año\n\nx', files, subject, to: [{ name: 'Muñoz, "B"', address: 'b@example.org' }, { name: '', address: 'c@example.org' }] });
  expect(message.html.replace(/\r\n/g, '\n').trimEnd()).toBe(html);
  expect(message.text.replace(/\r\n/g, '\n').trimEnd()).toBe('Año\n\nx');
  expect(message.subject).toBe(subject);
  expect(message.to).toEqual([{ name: 'Muñoz, "B"', address: 'b@example.org' }, { name: '', address: 'c@example.org' }]);
  expect(message.attachments.map(({ filename, mimeType, disposition }) => [filename, mimeType, disposition])).toEqual([['logo.png', 'image/png', 'inline'], ['año _1_.pdf', 'application/pdf', 'attachment']]);
  message.attachments.forEach(({ content }, i) => expect(Buffer.from(content).equals(Buffer.from(files[i].content))).toBe(true));
});

test('nothing typed can add a header', async () => {
  const bytes = buildMessage({ ...base, subject: 'a\r\nBcc: x@example.org', from: { name: 'A\nCc: y@example.org', address: 'alice@example.org' }, files: [{ filename: 'a\r\nX: 1', mimeType: 'a/b\r\nX: 1', contentId: 'c\r\nX: 1', content: new ArrayBuffer(1) }] });
  expect(latin1(bytes)).not.toMatch(/^(?:bcc|cc|x):/im);
  expect(recipientsOf(await parseMessage(bytes)).addresses).toEqual([]);
});

test('lines stay within the limits of email', () => {
  const text = latin1(buildMessage({ ...base, html: 'é'.repeat(3000), subject: 'é'.repeat(300), files: [{ filename: 'a', mimeType: 'a/b', content: new ArrayBuffer(60_000) }] }));
  expect(Math.max(...text.split('\r\n').map((line) => line.length))).toBeLessThanOrEqual(78);
  expect(text.replace(/\r\n/g, '')).not.toMatch(/[\r\n]/);
});

test.each(readdirSync('test/fixtures'))('%s keeps its content and other headers', async (name) => {
  const original = readFileSync(`test/fixtures/${name}`);
  const before = await parseMessage(original);
  const bytes = buildMessage({ ...base, original, html: before.html ?? '', text: before.text ?? '', files: before.attachments });
  const after = await parseMessage(bytes);
  expect(() => checkHeaders(bytes)).not.toThrow();
  const same = (text = '') => text.replace(/\r\n/g, '\n').trimEnd();
  expect(same(after.html)).toBe(same(before.html));
  const hashes = (message) => message.attachments.map(({ content }) => Buffer.from(content).toString('base64')).sort();
  expect(hashes(after)).toEqual(hashes(before));
  const others = (message) => message.headers.filter(({ key }) => !/^(from|to|cc|bcc|subject|date|message-id|mime-version|content-.*)$/.test(key)).map(({ key, value }) => [key, value]);
  expect(others(after)).toEqual(others(before));
});

test('reads typed people and reports the rest', () => {
  expect(readPeople('Bob <bob@example.org>, carol@example.org; dan')).toMatchObject({ people: [{ name: 'Bob', address: 'bob@example.org' }, { address: 'carol@example.org' }], invalid: ['dan'] });
  expect(readPeople('ñ@example.org').invalid).toEqual(['ñ@example.org']);
  const list = [{ name: 'Muñoz, "B" \\', address: 'b@example.org' }];
  expect(readPeople(writePeople(list)).people).toEqual(list);
});

test('knows which images the design uses', () => {
  const file = { contentId: '<a b@x>' };
  expect(isUsed('<img src="cid:a%20b%40x">', file)).toBe(true);
  expect(isUsed('<img src="cid:other">', file)).toBe(false);
  expect(isUsed('cid:', {})).toBe(false);
});

test.each([['multipart/signed', true], ['\r\n message/rfc822', true], ['application/pkcs7-mime', true], ['multipart/mixed', false]])('a message with %s: uneditable %s', (type, expected) => {
  expect(Boolean(uneditable(Buffer.from(`Subject: x\r\nContent-Type: ${type}\r\n\r\nx`)))).toBe(expected);
});

test('the read receipt and priority are written and read back', async () => {
  for (const options of [{ receipt: true, priority: 'high' }, { receipt: 'boss@example.org', priority: 'low' }, { receipt: false, priority: 'normal' }]) {
    const message = await read(options);
    expect(readOptions(message)).toEqual(options);
    // Changing them does not leave the old ones behind.
    const again = latin1(buildMessage({ ...base, original: buildMessage({ ...base, ...options }), receipt: false, priority: 'normal' }));
    expect(again).not.toMatch(/^(?:disposition-notification-to|x-priority|importance):/im);
  }
});
