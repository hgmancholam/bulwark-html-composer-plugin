import { expect, test } from 'vitest';
import { BLANK } from '../src/edit.js';
import { BLOCKS, changeBlock, dropBlock, insertBlock, moveBlock } from '../src/lib/blocks.js';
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

test('drops a block before, after or inside', () => {
  const html = '<div><p>a</p></div>';
  const drop = (at, where) => dropBlock(html, html.indexOf(at), where, '<hr>');
  expect(drop('<p>', 'before')).toEqual({ html: '<div><hr>\n<p>a</p></div>', at: 5 });
  expect(drop('<p>', 'after')).toEqual({ html: '<div><p>a</p>\n<hr></div>', at: 14 });
  expect(drop('<div>', 'inside')).toEqual({ html: '<div><p>a</p>\n<hr>\n</div>', at: 14 });
});

test('moves a block to another place, but not into itself or across Outlook comments', () => {
  const html = '<table><tr><td><p>a</p><p>b</p></td><td><p>c</p></td></tr></table>';
  const move = (code, from, at, where) => moveBlock(code, code.indexOf(from), code.indexOf(at), where);
  const right = move(html, '<p>a', '<p>c', 'after');
  expect(right.html).toBe('<table><tr><td><p>b</p></td><td><p>c</p>\n<p>a</p></td></tr></table>');
  expect(right.html.slice(right.at)).toMatch(/^<p>a/);
  const left = move(html, '<p>c', '<p>a', 'before');
  expect(left.html).toBe('<table><tr><td><p>c</p>\n<p>a</p><p>b</p></td><td></td></tr></table>');
  expect(left.html.slice(left.at)).toMatch(/^<p>c/);
  expect(move(html, '<table', '<p>a', 'after')).toBeNull();
  expect(move('<div><p>a</p><!--[if mso]><br><![endif]--><p>b</p></div>', '<p>a', '<p>b', 'after')).toBeNull();
});

test('takes the whole row when the cell holds only that', () => {
  const rows = '<table><tr><td><a>x</a></td></tr><tr><td>y</td></tr></table>';
  expect(change(rows, '<a>', 'remove')).toBe('<table><tr><td>y</td></tr></table>');
  // But not the other column.
  expect(change('<table><tr><td><p>x</p></td><td>y</td></tr></table>', '<p>', 'remove')).toBe('<table><tr><td></td><td>y</td></tr></table>');
});

test('the only block goes without the layout around the email', () => {
  const html = '<body><table><tr><td><p>a</p></td></tr></table></body>';
  expect(change(html, '<p>', 'remove')).toBe('<body><table><tr><td></td></tr></table></body>');
  expect(change('<body><table><tr><td>a</td></tr></table></body>', '<td>', 'remove')).toBeUndefined();
});

test('does not cross Outlook comments, nor touch unclear code', () => {
  expect(change('<div><p>a</p><!--[if mso]></td><td><![endif]--><p>b</p></div>', '<p>a', 'down')).toBeUndefined();
  expect(insert('<div><b>a</div>', '<b>')).toBeUndefined();
});

test.each(Object.entries(BLOCKS))('the %s block is complete code', (_, block) => {
  expect(scan(block((key) => key)).problems).toEqual([]);
});
