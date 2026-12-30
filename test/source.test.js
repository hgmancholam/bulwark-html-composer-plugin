import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { parseMessage } from '../src/lib/message.js';
import { lineOf, scan, setAttribute, setStyle, toText } from '../src/lib/source.js';

const decode = (text) => text.replace(/&nbsp;/g, '\u00a0').replace(/&copy;/g, '©').replace(/&amp;/g, '&');
const fixtures = readdirSync('test/fixtures');

describe('scan', () => {
  test.each(fixtures)('covers every character of %s, in order', async (name) => {
    const { html = '' } = await parseMessage(readFileSync(`test/fixtures/${name}`));
    expect(scan(html).tokens.map(({ start, end }) => html.slice(start, end)).join('')).toBe(html);
  });

  test('pairs tags, and knows quotes, comments and raw text', () => {
    const html = '<!doctype html><p title="a>b">x<br>1 < 2</p><!-- <b> --><style>a>b{}</style><![endif]>';
    const { tokens, problems } = scan(html);
    expect(problems).toEqual([]);
    expect(tokens.map(({ type, name }) => name ?? type)).toEqual(['comment', 'p', 'text', 'br', 'text', 'p', 'comment', 'style', 'text', 'style', 'comment']);
    expect(tokens[1]).toMatchObject({ close: 5, children: [2, 3, 4] });
  });

  test.each([
    ['<div>\n<b>x</div>', [['unclosed', 'b', 2]]],
    ['<table><tr><td>a<td>b</table>', []],
    ['x</div>', [['extra', 'div', 1]]],
    ['a\n<img src="x', [['tag', undefined, 2]]],
    ['a<!-- b', [['comment', undefined, 1]]],
    ['<tabel>a</tabel><o:p></o:p><svg><path/></svg>', [['unknown', 'tabel', 1]]],
    ['<svg><path/><g></svg><div/>', [['unclosed', 'g', 1], ['unclosed', 'div', 1]]],
    ['<style>a', [['unclosed', 'style', 1]]],
  ])('finds the problems of %j', (html, expected) => {
    expect(scan(html).problems.map(({ code, name, at }) => [code, name, lineOf(html, at)])).toEqual(expected);
  });

  test('stays fast with broken code', () => {
    const start = performance.now();
    for (const html of ['<'.repeat(100_000), '<b>'.repeat(50_000) + '</i>'.repeat(50_000), '<a b="'.repeat(20_000), '<!--'.repeat(50_000), `<a ${'='.repeat(100_000)}`]) scan(html);
    expect(performance.now() - start).toBeLessThan(1500);
  });
});

describe('start tags', () => {
  test.each([
    ['<a href="x" class=k>', 'href', 'https://e.com/?a=1&b="2"', '<a href="https://e.com/?a=1&amp;b=&quot;2&quot;" class=k>'],
    ["<a class='k' HREF = 'x'>", 'href', 'y', "<a class='k' href=\"y\">"],
    ['<img src="a"/>', 'alt', 'Logo', '<img src="a" alt="Logo"/>'],
    ['<img data-src="a" src=b>', 'src', 'c', '<img data-src="a" src="c">'],
    ['<img alt="src=1" width=5 src=b>', 'width', null, '<img alt="src=1" src=b>'],
    ['<p>', 'id', null, '<p>'],
  ])('%s %s=%s', (tag, name, value, expected) => expect(setAttribute(tag, name, value)).toBe(expected));

  test.each([
    ['<td>', '<td style="color: red">'],
    ['<td style="COLOR:blue;padding:1px">', '<td style="padding:1px; color: red">'],
    ['<td style="font-family:&quot;A;B&quot;;background:url(a;b)">', '<td style="font-family:&quot;A;B&quot;;background:url(a;b); color: red">'],
    ['<td style="background-color:blue;">', '<td style="background-color:blue; color: red">'],
  ])('color in %s', (tag, expected) => expect(setStyle(tag, 'color', 'red')).toBe(expected));
});

test('writes the plain text version', () => {
  const html = '<html><head><title>No</title><style>p{}</style></head><body><h1>Hi&nbsp;Bob</h1><p>A\n <b>big</b>&copy; offer<br>today</p><ul><li>One</li><li>Two</li></ul><table><tr><td>1</td><td>2</td></tr></table><img alt="Logo"><a href="https://e.com/?a=1&amp;b=2">Buy</a> <a href="mailto:a@e.com">a@e.com</a><!-- no --><script>no</script></body></html>';
  expect(toText(html, decode)).toBe('Hi Bob\n\nA big© offer\ntoday\n\n- One\n\n- Two\n\n1 2\n\nLogoBuy (https://e.com/?a=1&b=2) a@e.com');
});

test('a style change keeps entities and unquoted addresses', () => {
  expect(setStyle('<p style="font-family:&#x27;Segoe UI&#39;,&#34;A&#34;">', 'color', '#000')).toBe('<p style="font-family:\'Segoe UI\',&quot;A&quot;; color: #000">');
  expect(setStyle('<a href=https://example.com/>', 'color', '#000')).toBe('<a href=https://example.com/ style="color: #000">');
});
