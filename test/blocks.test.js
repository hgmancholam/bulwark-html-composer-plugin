import { expect, test } from 'vitest';
import { BLANK } from '../src/edit.js';
import { BLOCKS, changeBlock, insertBlock } from '../src/lib/blocks.js';
import { scan } from '../src/lib/source.js';

const insert = (html, at) => insertBlock(html, at === undefined ? -1 : html.indexOf(at), '<X>'.replace('X', 'hr'))?.html.replace(/\n/g, '');
const change = (html, at, action) => changeBlock(html, html.indexOf(at), action)?.html;

test('a new block goes below the selected one, inside its cell', () => {
  expect(insert('<table><tr><td><p>a</p><p>b</p></td></tr></table>', '<p>a')).toBe('<table><tr><td><p>a</p><hr><p>b</p></td></tr></table>');
  expect(insert('<table><tr><td>a <b>b</b></td><td>c</td></tr></table>', '<b>')).toBe('<table><tr><td>a <b>b</b><hr></td><td>c</td></tr></table>');
  expect(insert('<body><ul><li>a</li></ul></body>', '<li>')).toBe('<body><ul><li>a</li></ul><hr></body>');
});

test('without a selection it goes at the end of the design', () => {
  expect(insert('<body><table><tr><td>a</td></tr><tr><td>b</td></tr></table></body>')).toBe('<body><table><tr><td>a</td></tr><tr><td>b<hr></td></tr></table></body>');
  expect(insert('<p>a</p>')).toBe('<p>a</p><hr>');
});

test('the empty paragraph of a new email is replaced', () => {
  expect(insertBlock(BLANK, -1, '<hr>').html).toBe(BLANK.replace(/<p.*<\/p>/, '<hr>'));
});

test('moves, copies and removes', () => {
  const html = '<table><tr><td><p>a</p> <p>b</p></td></tr></table>';
  expect(change(html, '<p>b', 'up')).toBe('<table><tr><td><p>b</p> <p>a</p></td></tr></table>');
  expect(change(html, '<p>b', 'down')).toBeUndefined();
  expect(change(html, '<p>a', 'copy')).toBe('<table><tr><td><p>a</p>\n<p>a</p> <p>b</p></td></tr></table>');
  expect(change(html, '<p>b', 'remove')).toBe('<table><tr><td><p>a</p></td></tr></table>');
});

test('takes the whole row when the cell holds only that', () => {
  const rows = '<table><tr><td><a>x</a></td></tr><tr><td>y</td></tr></table>';
  expect(change(rows, '<a>', 'remove')).toBe('<table><tr><td>y</td></tr></table>');
  // But not the other column.
  expect(change('<table><tr><td><p>x</p></td><td>y</td></tr></table>', '<p>', 'remove')).toBe('<table><tr><td></td><td>y</td></tr></table>');
});

test('does not cross Outlook comments, nor touch unclear code', () => {
  expect(change('<div><p>a</p><!--[if mso]></td><td><![endif]--><p>b</p></div>', '<p>a', 'down')).toBeUndefined();
  expect(insert('<div><b>a</div>', '<b>')).toBeUndefined();
});

test.each(Object.entries(BLOCKS))('the %s block is complete code', (_, block) => {
  expect(scan(block((key) => key)).problems).toEqual([]);
});
