import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { hasDesign } from '../src/lib/detect.js';
import { forDisplay, previewDocument } from '../src/lib/display.js';
import { parseMessage, recipientsOf } from '../src/lib/message.js';
import { checkHeaders, prepareSend, prepareTest } from '../src/lib/outgoing.js';

const names = readdirSync('test/fixtures').map((file) => file.replace('.eml', ''));
const load = (name) => new Uint8Array(readFileSync(`test/fixtures/${name}.eml`));
const parse = (name) => parseMessage(load(name));
const latin1 = (bytes) => Buffer.from(bytes).toString('latin1');
const halves = (bytes) => {
  const text = latin1(bytes);
  const at = text.indexOf('\r\n\r\n');
  return [text.slice(0, at + 2), text.slice(at)];
};
const bytes = (text) => new TextEncoder().encode(text);

describe('design detection', () => {
  test.each([
    ['design-cid', true], ['missing-cid', true], ['bcc-unsubscribe', true], ['nested-tables', true],
    ['hostile', true], ['utf8', true], ['plain-text', false], ['simple-html', false],
  ])('%s: %s', async (name, expected) => {
    expect(hasDesign((await parse(name)).html)).toBe(expected);
  });

  test.each([
    ['<p style="background-color:#eee">x</p>', true],
    ['<div bgcolor="#eee">x</div>', true],
    ['<table><tr><td>layout</td></tr></table>', true],
    ['<table border="0"><tr><td><table border="1"><tr><td>1</td></tr></table></td></tr></table>', true],
    ['', false],
    // A pasted screenshot
    ['<p>Look</p><p><img alt="a" src="cid:x@y"></p>', false],
    [undefined, false],
    ['<p>some <span style="background-color:yellow">highlight</span></p>', false],
    ['<p style="background-color:transparent">x</p>', false],
    ['<p>We sell a &lt;table&gt; with background: red</p>', false],
    ['<!--[if mso]><table><tr><td></td></tr></table><![endif]--><p>x</p>', false],
    // A table made in Bulwark's editor
    ['<table border="1" cellpadding="6" cellspacing="0" width="100%" style="width:100%"><tbody><tr><th style="background-color:#f5f5f5">a</th></tr></tbody></table>', false],
    // Bulwark drafts with a designed signature or quoted message
    ['<p>Hi</p><div data-signature-block-node><table bgcolor="red"></table></div>', false],
    ['<p>Hi</p><div data-quoted-html="1"><style>a{}</style><table></table></div>', false],
  ])('%s: %s', (html, expected) => expect(hasDesign(html)).toBe(expected));

  test('stays fast on 1 MB', () => {
    const start = performance.now();
    hasDesign('<p>plain <b>text</b></p>'.repeat(45_000));
    hasDesign('<table border="1"><tr><td>1</td></tr></table>'.repeat(23_000));
    for (const text of ['<'.repeat(60_000), '<!--'.repeat(20_000), `<a =${' '.repeat(60_000)}`, '<table '.repeat(20_000), '<a style='.repeat(20_000)]) {
      hasDesign(text);
      forDisplay({ html: text });
      previewDocument(text);
    }
    expect(performance.now() - start).toBeLessThan(1000);
  });
});

describe('display copy', () => {
  test('puts embedded images in place', async () => {
    const message = await parse('design-cid');
    const { html, warnings } = forDisplay(message);
    const [, data] = html.match(/src="data:image\/png;base64,([^"]+)"/);
    expect(Buffer.from(data, 'base64')).toEqual(Buffer.from(message.attachments[0].content));
    expect(html).not.toContain('cid:');
    expect(warnings).toEqual({ missingImages: [], remoteImages: false, variables: [] });
  });

  test('warns about missing and remote images and variables', async () => {
    expect(forDisplay(await parse('missing-cid')).warnings.missingImages).toEqual(['lost@example.org']);
    expect(forDisplay(await parse('hostile')).warnings.remoteImages).toBe(true);
    expect(forDisplay(await parse('nested-tables')).warnings.variables).toEqual(['{{name}}']);
  });

  test('handles url(), encoded references and plain text', () => {
    const attachments = [{ contentId: '<a+b@x>', mimeType: 'image/png', content: new Uint8Array([1, 2]).buffer }];
    const show = (html) => forDisplay({ html, attachments }).html;
    expect(show('<td style="background:url(&quot;cid:a+b@x&quot;)">')).toBe('<td style="background:url(&quot;data:image/png;base64,AQI=&quot;)">');
    expect(show('<img src=cid:a%2Bb%40x>')).toBe('<img src=data:image/png;base64,AQI=>');
    expect(show('<p>use cid:a+b@x</p>')).toBe('<p>use cid:a+b@x</p>');
  });

  test('does not let a MIME type break out of the attribute', () => {
    const attachments = [{ contentId: '<a>', mimeType: 'image/png" onerror="x', content: new ArrayBuffer(1) }];
    expect(forDisplay({ html: '<img src="cid:a">', attachments }).html).toBe('<img src="data:application/octet-stream;base64,AA==">');
  });

  test('lists only the files outside the design', () => {
    const file = (contentId) => ({ contentId, mimeType: 'image/png', content: new ArrayBuffer(1) });
    const attachments = [file('<used>'), file('<unused>'), file(undefined)];
    expect(forDisplay({ html: '<img src="cid:used">', attachments }).files).toEqual(attachments.slice(1));
  });

  test('the preview document keeps the doctype first and sends links nowhere', () => {
    const doc = previewDocument('<!doctype html>\n<html><a href="https://example.com" target="_self" title="t">x</a></html>');
    expect(doc).toMatch(/^<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; [^"]+"><base target="_blank">\n<html>/);
    expect(doc).toContain('data-target="_self"');
  });

  test.each(['<a title=">" target="_self" href="x">', '<a/target=_self href=x>', '<a href="x"target=\'_self\'>'])('neutralizes the target in %s', (html) => {
    expect(previewDocument(html)).not.toMatch(/[\s/"']target\s*=\s*["']?_self/);
  });

  test('drops link elements, which could open connections', () => {
    expect(previewDocument('<link rel="preconnect" href="https://t.example"><p>x</p><link title="<" href=//t.example')).not.toMatch(/<link|t\.example/);
    expect(previewDocument('<p>the target = 5</p>')).toContain('<p>the target = 5</p>');
  });

  test('a link is not a remote image', () => {
    expect(forDisplay({ html: '<a href="https://example.com">x</a>' }).warnings.remoteImages).toBe(false);
    expect(forDisplay({ html: '<img src="//example.com/a.png">' }).warnings.remoteImages).toBe(true);
  });
});

describe('recipients', () => {
  test('To, Cc and Bcc, once each', async () => {
    expect(recipientsOf(await parse('bcc-unsubscribe'))).toEqual({ addresses: ['bob@example.org', 'alice@example.org', 'carol@example.org'], invalid: [] });
  });
  test('groups, repeated fields and invalid entries', async () => {
    const message = await parseMessage('To: Team: a@example.org, b@example.org;, broken\r\nTo: c@example.org\r\nCc: A@example.org\r\n\r\n');
    expect(recipientsOf(message)).toEqual({ addresses: ['A@example.org', 'b@example.org', 'c@example.org'], invalid: ['broken'] });
  });
  test('an encoded name with a comma is one recipient', async () => {
    expect(recipientsOf(await parse('utf8'))).toEqual({ addresses: ['bob@example.org'], invalid: [] });
  });
});

describe('outgoing bytes', () => {
  const options = { now: new Date('2026-12-30T13:05:00Z'), messageId: 'new@example.org' };

  test.each(names)('%s: only Date and Bcc change', (name) => {
    const [head, body] = halves(load(name));
    const [sentHead, sentBody] = halves(prepareSend(load(name), options));
    expect(sentBody).toBe(body);
    expect(sentHead).toBe(head.replace(/^Date: .*$/m, 'Date: Wed, 30 Dec 2026 13:05:00 +0000').replace(/^Bcc: .*\r\n/m, ''));
  });

  test('removes a folded Bcc in any case and keeps its neighbours', () => {
    const raw = bytes('From: a@example.org\r\nBCC: x@example.org,\r\n\ty@example.org\r\nX-Odd:  two  spaces \r\n\r\nBcc: body text\r\n');
    const sent = latin1(prepareSend(raw, options));
    expect(sent).toBe('From: a@example.org\r\nX-Odd:  two  spaces \r\nDate: Wed, 30 Dec 2026 13:05:00 +0000\r\nMessage-ID: <new@example.org>\r\n\r\nBcc: body text\r\n');
  });

  test('keeps LF line endings and bytes that are not UTF-8', () => {
    const raw = Uint8Array.from([...bytes('Subject: '), 0xe9, 0xff, ...bytes('\nMessage-ID: <a@b>\n\n'), 0x80, 0x00, 0x0d, 0xff]);
    const sent = prepareSend(raw, options);
    expect(latin1(sent)).toBe('Subject: \xe9\xff\nMessage-ID: <a@b>\nDate: Wed, 30 Dec 2026 13:05:00 +0000\n\n\x80\x00\r\xff');
  });

  test('removes Resent-Bcc', () => {
    expect(latin1(prepareSend(bytes('Resent-Bcc: x@example.org\r\n\r\nx'), options))).not.toContain('Resent-Bcc');
  });

  test.each(['Cc : c@example.org', 'Bcc : c@example.org', 'no colon\r\nBcc: c@example.org', 'To: a@example.org\r\n \r\nBcc: body'])('refuses the header %j', (line) => {
    expect(() => checkHeaders(bytes(`Subject: x\r\n${line}\r\n\r\nbody`))).toThrow();
  });
  test.each(names)('%s has sound headers', (name) => expect(() => checkHeaders(load(name))).not.toThrow());

  test('refuses a message without an end of headers', () => {
    expect(() => prepareSend(bytes('Subject: x\r\n'), options)).toThrow();
  });

  test.each(names)('%s: the test goes only to the user', async (name) => {
    const sent = prepareTest(load(name), { ...options, to: 'alice@example.org' });
    expect(halves(sent)[1]).toBe(halves(load(name))[1]);
    const message = await parseMessage(sent);
    expect(recipientsOf(message)).toEqual({ addresses: ['alice@example.org'], invalid: [] });
    expect(message.subject).toBe(`[TEST] ${(await parse(name)).subject}`);
    expect(message.messageId).toBe('<new@example.org>');
    expect(latin1(sent)).not.toMatch(/^(cc|bcc):/im);
  });

  test('the test refuses an address that could add headers', () => {
    expect(() => prepareTest(load('plain-text'), { ...options, to: 'a@example.org\r\nBcc: b@example.org' })).toThrow();
  });
});
