import { readdirSync, readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { format } from '../src/lib/format.js';
import { parseMessage } from '../src/lib/message.js';

test('one element per line, and texts as they were', () => {
  expect(format('<!doctype html><html><head><meta charset="utf-8"><style>a{}</style></head><body><!-- x --><table><tr><td> Hi <b>you</b> </td><td><div><p>a</p><p>b</p></div></td></tr></table></body></html>')).toBe(`<!doctype html>
<html>
<head>
  <meta charset="utf-8">
  <style>a{}</style>
</head>
<body>
  <!-- x -->
  <table>
    <tr>
      <td> Hi <b>you</b> </td>
      <td>
        <div>
          <p>a</p>
          <p>b</p>
        </div>
      </td>
    </tr>
  </table>
</body>
</html>
`);
});

test.each([
  ['an image in a cell', '<table>\n  <tr>\n    <td><img src="a"></td>\n  </tr>\n</table>\n'],
  ['inline blocks', '<div><div style="display:inline-block">a</div><div style="display:inline-block">b</div></div>\n'],
  ['inline blocks by class', '<style>.c{display:inline-block}</style>\n<div><div class="c">a</div><div class="c">b</div></div>\n'],
  ['preformatted text', '<pre>\n a <b>x</b>\n</pre>\n'],
  ['text and blocks together', '<div>a<p>b</p></div>\n'],
  ['only text', 'Hello <b>you</b>'],
])('does not touch %s', (_, html) => expect(format(html)).toBe(html));

test('refuses code with errors or without end tags', () => {
  expect(format('<div><b></div>')).toBeNull();
  expect(format('<table><tr><td>a</table>')).toBeNull();
});

test.each(readdirSync('test/fixtures'))('formatting %s twice changes nothing more, and only spaces change', async (name) => {
  const { html = '' } = await parseMessage(readFileSync(`test/fixtures/${name}`));
  const once = format(html);
  if (once === null) return;
  expect(format(once)).toBe(once);
  expect(once.replace(/\s/g, '')).toBe(html.replace(/\s/g, ''));
});
