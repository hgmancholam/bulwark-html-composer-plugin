import { readdirSync, readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { build } from 'esbuild';
import { format } from '../src/lib/format.js';
import { parseMessage } from '../src/lib/message.js';

// The visual editor alone, on a blank page: it needs no server.
let script;
test.beforeAll(async () => {
  const entry = "export * from './src/lib/visual.js'; export * from './src/lib/source.js';";
  const { outputFiles } = await build({ stdin: { contents: entry, resolveDir: '.' }, bundle: true, format: 'iife', globalName: 'lib', write: false });
  script = outputFiles[0].text;
});

async function open(page, html, files = []) {
  const requests = [];
  await page.route('**/*', (route) => {
    requests.push(route.request().url());
    return route.fulfill({ contentType: 'text/html', body: '<!doctype html><body></body>' });
  });
  await page.goto('http://blank.test/');
  requests.length = 0;
  await page.addScriptTag({ content: script });
  await page.evaluate(async ([source, attachments]) => {
    window.ran = [];
    window.undone = [];
    const frame = document.createElement('iframe');
    frame.setAttribute('sandbox', 'allow-same-origin');
    frame.style.cssText = 'width:800px;height:500px';
    frame.srcdoc = lib.VISUAL_FRAME;
    await new Promise((resolve) => { frame.onload = resolve; document.body.append(frame); });
    window.visual = lib.createVisual(frame.contentDocument, source, {
      files: attachments,
      onChange: (next) => { window.last = next; },
      onSelect: (what) => { window.selection = what; },
      onUndo: (redo) => window.undone.push(redo),
    });
  }, [html, files]);
  return { email: page.frameLocator('iframe'), source: () => page.evaluate(() => visual.source()), requests };
}

const DESIGN = `<!DOCTYPE html>
<html><head><style>td{color:#111}</style></head><BODY bgcolor=#ffffff>
<table width="600"><tr><td style="padding:8px" >Hello&nbsp;<b>big</b> &copy; world</td></tr>
<!--[if mso]><v:roundrect href="https://example.com/old"><![endif]-->
<tr><td bgcolor="#0066cc"><a href="https://example.com/old" style='color:#fff'>Buy</a></td></tr>
<tr><td><img src="cid:logo" ALT="Logo" width=100></td></tr></table>
</BODY></html>
`;

for (const name of readdirSync('test/fixtures')) test(`${name} is unchanged without edits`, async ({ page }) => {
  const { html = '' } = await parseMessage(readFileSync(`test/fixtures/${name}`));
  const { source } = await open(page, html);
  expect(await source()).toBe(html);
});

test('typing changes only that text', async ({ page }) => {
  const { email, source } = await open(page, DESIGN);
  const cell = email.getByText('Hello');
  await cell.click();
  await cell.evaluate((el) => el.ownerDocument.getSelection().collapse(el.lastChild, el.lastChild.length));
  await page.keyboard.type(' <now> & ñ');
  expect(await source()).toBe(DESIGN.replace('&copy; world', '© world &lt;now&gt; &amp; ñ'));
  await page.keyboard.press('Enter');
  await page.keyboard.type('x');
  expect(await source()).toBe(DESIGN.replace('&copy; world', '© world &lt;now&gt; &amp; ñ<br>x'));
});

test('text typed at the end of a button stays in it', async ({ page }) => {
  const { email, source } = await open(page, '<div><a href="https://example.com">Buy</a></div>');
  const link = email.getByText('Buy');
  await link.click();
  await link.evaluate((el) => el.ownerDocument.getSelection().collapse(el.firstChild, 3));
  await page.keyboard.type(' it now');
  expect(await source()).toBe('<div><a href="https://example.com">Buy it now</a></div>');
});

test('typing over a word keeps the spaces around it', async ({ page }) => {
  const { email, source } = await open(page, '<p>Hello <b>Bob</b> and <i>all</i></p>');
  for (const [word, next] of [['Bob', 'Rob'], ['all', 'you']]) {
    await email.getByText(word, { exact: true }).dblclick();
    await page.keyboard.type(next);
  }
  expect(await source()).toBe('<p>Hello <b>Rob</b> and <i>you</i></p>');
  await email.getByText('Rob', { exact: true }).dblclick();
  await page.keyboard.press('Backspace');
  await page.keyboard.type('Al');
  expect(await source()).toBe('<p>Hello <b>Al</b> and <i>you</i></p>');
});

for (const [html, expected] of [
  ['<p>a <b>one</b> z</p>', '<p>a one z</p>'],
  ['<p>a <strong style="color:red">one</strong> z</p>', '<p>a <span style="color:red">one</span> z</p>'],
  ['<h1>one</h1>', '<h1><span style="font-weight: normal">one</span></h1>'],
]) test(`turns bold off in ${html}`, async ({ page }) => {
  const { email, source } = await open(page, html);
  await email.getByText('one').click();
  await email.getByText('one').evaluate((el) => el.ownerDocument.getSelection().selectAllChildren(el));
  await page.evaluate(() => visual.format('bold'));
  expect(await source()).toBe(expected);
});

test('an emptied button keeps its link for what is typed next', async ({ page }) => {
  const { email, source } = await open(page, '<table><tr><td><a href="https://example.com" style="color:red">Go</a></td></tr></table>');
  const link = email.getByText('Go');
  await link.click();
  await link.evaluate((el) => el.ownerDocument.getSelection().collapse(el.firstChild, 2));
  for (const key of ['Backspace', 'Backspace']) await page.keyboard.press(key);
  await page.keyboard.type('Buy');
  expect(await source()).toContain('<td><a href="https://example.com" style="color:red">Buy</a></td>');
  await email.getByText('Buy').evaluate((el) => el.ownerDocument.getSelection().selectAllChildren(el));
  await page.keyboard.type('New');
  expect(await source()).toContain('<td><a href="https://example.com" style="color:red">New</a></td>');
});

test('names in the email do not replace what the editor uses', async ({ page }) => {
  const names = ['addEventListener', 'body', 'execCommand', 'querySelectorAll', 'documentElement', 'getSelection', 'createRange'];
  const html = `<p><b>price</b></p>${names.map((name) => `<img name="${name}" id="${name}">`).join('')}<form name="head"><input name="children"><input id="attributes"><input name="childNodes"><input name="removeAttribute"></form>`;
  const { email, source } = await open(page, html);
  await email.getByText('price').dblclick();
  await page.keyboard.type('cost');
  expect(await source()).toBe(html.replace('price', 'cost'));
});

test('finds the selected part in code already edited, and makes links', async ({ page }) => {
  const { email, source } = await open(page, '<p>one</p><p>two <b>three</b></p>');
  await email.getByText('one').click();
  await page.keyboard.press('End');
  await page.keyboard.type(' more');
  await email.getByText('three').dblclick();
  const { html, at } = await page.evaluate(() => visual.here());
  expect(html).toBe(await source());
  expect(html.slice(at)).toBe('<b>three</b></p>');
  const link = await page.evaluate(() => visual.addLink());
  expect(link.html).toMatch(/two (?:<b><a href="https:\/\/">three<\/a><\/b>|<a href="https:\/\/"><b>three<\/b><\/a>)<\/p>$/);
  expect(link.html.slice(link.at)).toMatch(/^<a /);
});

test('formats the selected text', async ({ page }) => {
  const { email, source } = await open(page, '<p>one two</p>');
  const text = email.getByText('one two');
  await text.click();
  await text.evaluate((el) => el.ownerDocument.getSelection().setBaseAndExtent(el.firstChild, 4, el.firstChild, 7));
  await page.evaluate(() => visual.format('bold'));
  expect(await source()).toBe('<p>one <b>two</b></p>');
});

test('changes links, colors and images in their tags alone', async ({ page }) => {
  const { email, source } = await open(page, DESIGN);
  await email.getByText('Buy').click();
  expect(await page.evaluate(() => selection)).toMatchObject({ editable: true, link: { href: 'https://example.com/old', elsewhere: true }, color: '#ffffff', background: '#0066cc' });
  await page.evaluate(() => { visual.setLink('https://example.com/?a=1&b=2'); visual.setColor('background-color', '#ff0000'); visual.setColor('color', '#000000'); });
  let expected = DESIGN.replace('<a href="https://example.com/old" style=\'color:#fff\'>', '<a href="https://example.com/?a=1&amp;b=2" style="color: #000000">').replace('<td bgcolor="#0066cc">', '<td bgcolor="#ff0000" style="background-color: #ff0000">');
  expect(await source()).toBe(expected);
  await email.getByText('Buy').evaluate((el) => el.ownerDocument.getSelection().collapse(el.firstChild, 3));
  await page.keyboard.type('!');
  expected = expected.replace('Buy</a>', 'Buy!</a>');
  expect(await source()).toBe(expected);
  await email.locator('img').click();
  expect(await page.evaluate(() => [selection.image, visual.imageSource()])).toEqual([{ alt: 'Logo', width: '100' }, 'cid:logo']);
  await page.evaluate(() => visual.setImage({ src: 'cid:new', shown: 'data:,', alt: 'New "x"', width: '50' }));
  expect(await source()).toContain('<td><img src="cid:new" alt="New &quot;x&quot;" width="50"></td>');
});

test('pastes only text', async ({ page }) => {
  const { email, source } = await open(page, '<p>a</p>');
  await email.getByText('a').click();
  await email.getByText('a').evaluate((el) => {
    el.ownerDocument.getSelection().collapse(el.firstChild, 1);
    const event = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: { getData: (type) => (type === 'text/plain' ? 'b\r\n<i>c</i>' : '<b>no</b>') } });
    el.dispatchEvent(event);
  });
  expect(await source()).toBe('<p>ab<br>&lt;i&gt;c&lt;/i&gt;</p>');
});

test('locks what the browser reads differently from the source', async ({ page }) => {
  const html = '<div>good</div><div><b>open</div><p>a<div>b</div></p><table><tr>loose<td>cell</td></tr></table><p>last</p>';
  const { email, source } = await open(page, html);
  await expect(email.getByText('good')).toHaveAttribute('contenteditable', 'true');
  await expect(email.getByText('cell')).toHaveAttribute('contenteditable', 'true');
  expect(await email.locator('[contenteditable]').filter({ hasText: /open|loose/ }).count()).toBe(0);
  expect(await source()).toBe(html);
});

test('asks for undo instead of doing it alone', async ({ page }) => {
  const { email } = await open(page, '<p>a</p>');
  await email.getByText('a').click();
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+Shift+z');
  expect(await page.evaluate(() => undone)).toEqual([false, true]);
});

test('a hostile email runs, loads and opens nothing', async ({ page }) => {
  const sample = (await parseMessage(readFileSync('test/fixtures/hostile.eml'))).html;
  const attacks = `<meta http-equiv="refresh" content="0;url=/refreshed"><base href="http://evil.test/">
<img src=x onerror="top.ran.push('img')"><svg onload="top.ran.push('svg')"><a xlink:href="javascript:top.ran.push('x')"><text y="20">svg link</text></a></svg>
<script>top.ran.push('script')</script><iframe srcdoc="<script>top.ran.push('frame')</script>"></iframe><object data="/object"></object><link rel="stylesheet" href="/style.css">
<p><a href="javascript:top.ran.push('link')">js link</a></p><p><a href="/away" target="_top">away</a></p>
<form action="/form"><button>Go</button></form><p autofocus tabindex=1 onfocus="top.ran.push('focus')">focus me</p>
<math><mtext><table><mglyph><style><!--</style><img title="--&gt;&lt;img src=1 onerror=top.ran.push('mxss')&gt;"></table></mtext></math><noscript><p title="</noscript><img src=x onerror=top.ran.push('noscript')>"></noscript>`;
  const { email, requests } = await open(page, sample + attacks);
  for (const text of ['js link', 'away', 'focus me', 'Go']) await email.getByText(text, { exact: true }).click();
  await page.keyboard.type('x');
  await page.waitForTimeout(1200);
  expect(await page.evaluate(() => ran)).toEqual([]);
  expect(requests).toEqual([]);
  expect(page.url()).toBe('http://blank.test/');
  expect(page.context().pages()).toHaveLength(1);
});

test('a 1 MB email opens quickly', async ({ page }) => {
  const row = '<tr><td>Fictitious line of text for a long newsletter.</td></tr>\n';
  const start = Date.now();
  const { source } = await open(page, `<table>${row.repeat(16_000)}</table>`);
  expect(Date.now() - start).toBeLessThan(6000);
  expect((await source()).length).toBeGreaterThan(1_000_000);
});

for (const name of ['bcc-unsubscribe', 'design-cid', 'nested-tables', 'utf8']) test(`putting ${name} in order does not change how it looks`, async ({ page }) => {
  const { html } = await parseMessage(readFileSync(`test/fixtures/${name}.eml`));
  const ordered = format(html);
  expect(ordered).not.toBeNull();
  const shot = async (source) => {
    await page.setContent(source);
    return page.screenshot({ fullPage: true });
  };
  expect((await shot(html)).equals(await shot(ordered))).toBe(true);
});
