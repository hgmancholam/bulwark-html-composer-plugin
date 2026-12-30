import { escapeText, isVoid, scan } from './source.js';

export const INLINE = new Set(['a', 'abbr', 'b', 'big', 'br', 'cite', 'code', 'em', 'font', 'i', 'img', 'mark', 's', 'small', 'span', 'strike', 'strong', 'sub', 'sup', 'u', 'wbr']);
const CELL = new Set(['td', 'th']);
const HOLDER = new Set(['td', 'th', 'div', 'center', 'blockquote', 'body']);
const SECTION = new Set(['tbody', 'thead', 'tfoot']);

const gap = 'margin:0 0 16px';

/** What the palette adds. Styles are inline because many mail programs drop the rest. */
export const BLOCKS = {
  title: (t) => `<h1 style="${gap};font-size:28px;line-height:1.25">${t('block.titleText')}</h1>`,
  text: (t) => `<p style="${gap}">${t('block.textText')}</p>`,
  button: (t) => `<p style="${gap}"><a href="https://" style="display:inline-block;padding:12px 24px;background-color:#2563eb;color:#ffffff;border-radius:6px;font-weight:bold;text-decoration:none">${t('block.buttonText')}</a></p>`,
  list: (t) => `<ul style="${gap};padding-left:24px">\n${[1, 2, 3].map((n) => `<li>${t('block.item', { n })}</li>`).join('\n')}\n</ul>`,
  columns: (t) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="${gap}">\n<tr>\n${['0 8px 0 0', '0 0 0 8px'].map((padding) => `<td width="50%" valign="top" style="padding:${padding}"><p style="${gap}">${t('block.textText')}</p></td>`).join('\n')}\n</tr>\n</table>`,
  table: (t) => `<table width="100%" cellpadding="8" cellspacing="0" style="${gap};border-collapse:collapse">\n${[1, 2, 3].map((n) => `<tr>${[1, 2].map(() => `<td style="border:1px solid #cbd5e1">${t('block.item', { n })}</td>`).join('')}</tr>`).join('\n')}\n</table>`,
  divider: () => '<hr style="margin:8px 0 24px;border:0;border-top:1px solid #cbd5e1">',
  space: () => '<div style="height:24px;line-height:24px;font-size:16px">&nbsp;</div>',
};

export const imageBlock = (contentId, width, alt = '') => `<p style="${gap}"><img src="cid:${contentId}" alt="${escapeText(alt).replace(/"/g, '&quot;')}"${width ? ` width="${width}"` : ''} style="max-width:100%;height:auto"></p>`;

/** The structure of the code, or null when it is not certain. */
export function read(html) {
  const { tokens, problems } = scan(html);
  if (problems.length > 0 || tokens.some(({ type, name, close }) => type === 'start' && !isVoid(name) && close === undefined)) return null;
  const parents = new Map();
  tokens.forEach(({ children }, i) => children?.forEach((child) => parents.set(child, i)));
  const roots = tokens.map((_, i) => i).filter((i) => tokens[i].type !== 'end' && !parents.has(i));
  const endOf = (i) => tokens[tokens[i].close ?? i].end;
  const shown = ({ type, start, end }) => type === 'start' || (type === 'text' && /[^ \t\r\n\f]/.test(html.slice(start, end)));
  return {
    tokens,
    endOf,
    parent: (i) => parents.get(i) ?? -1,
    name: (i) => tokens[i]?.name,
    // Without a <body> tag the top of the code is the body.
    children: (i) => (i < 0 ? roots : tokens[i].children).filter((child) => shown(tokens[child])),
    find: (at) => tokens.findIndex(({ type, start }) => type === 'start' && start === at),
    code: (i) => html.slice(tokens[i].start, endOf(i)),
  };
}

const holds = (tree, i) => i < 0 || HOLDER.has(tree.name(i));

/** Where a new block goes: after the selected one, or at the end of the design. */
export function place(tree, from) {
  let i = from;
  while (i >= 0 && !/^(?:html|head|body)$/.test(tree.name(i))) {
    const up = tree.parent(i);
    if (CELL.has(tree.name(i))) return { inside: i };
    if (holds(tree, up)) return INLINE.has(tree.name(i)) ? { inside: up } : { after: i };
    i = up;
  }
  const body = tree.tokens.findIndex(({ type, name }) => type === 'start' && name === 'body');
  let end = body;
  for (let next = body; next !== undefined; next = tree.children(next).filter((each) => tree.tokens[each].type === 'start').at(-1)) {
    if (next >= 0 && isVoid(tree.name(next))) break;
    if (next >= 0 && !CELL.has(tree.name(next)) && !SECTION.has(tree.name(next)) && !/^(?:table|tr|body|center|div)$/.test(tree.name(next))) break;
    if (next < 0 || CELL.has(tree.name(next))) end = next;
  }
  return { inside: end };
}

/** Adds a block before or after the element `i`, or at the end inside it. */
function insertAt(html, tree, i, where, block) {
  const last = where === 'inside' ? tree.children(i).at(-1) : i;
  // An empty paragraph is only where the text would go.
  if (last !== undefined && /^<p\b[^>]*>(?:\s|&nbsp;|<br\s*\/?>)*<\/p>$/i.test(tree.code(last))) {
    const { start } = tree.tokens[last];
    return { html: html.slice(0, start) + block + html.slice(tree.endOf(last)), at: start };
  }
  const point = pointOf(html, tree, i, where);
  if (where === 'before') return { html: `${html.slice(0, point)}${block}\n${html.slice(point)}`, at: point };
  return { html: `${html.slice(0, point)}\n${block}${where === 'inside' ? '\n' : ''}${html.slice(point)}`, at: point + 1 };
}

function pointOf(html, tree, i, where) {
  if (i < 0) return html.length;
  if (where === 'before') return tree.tokens[i].start;
  return where === 'after' ? tree.endOf(i) : tree.tokens[tree.tokens[i].close].start;
}

/**
 * Adds a block by the element that starts at `at` (-1 for none). Resolves to
 * the new code and where the block starts, or null when the code is unclear.
 */
export function insertBlock(html, at, block) {
  const tree = read(html);
  if (!tree) return null;
  const { after, inside } = place(tree, at < 0 ? -1 : tree.find(at));
  return after === undefined ? insertAt(html, tree, inside, 'inside', block) : insertAt(html, tree, after, 'after', block);
}

/** Adds a block exactly there: `where` is before, after or inside the element at `at`. */
export function dropBlock(html, at, where, block) {
  const tree = read(html);
  return tree && insertAt(html, tree, at < 0 ? -1 : tree.find(at), where, block);
}

// Outlook's own tables open and close in comments: crossing one would break them.
const OUTLOOK = /<!(?:--)?\[/;

/** Moves the block at `from` before, after or inside the element at `at`. Null when it cannot. */
export function moveBlock(html, from, at, where) {
  const tree = read(html);
  if (!tree) return null;
  const unit = tree.find(from);
  const start = from;
  const end = tree.endOf(unit);
  const point = pointOf(html, tree, at < 0 ? -1 : tree.find(at), where);
  if (point >= start && point <= end) return null;
  if (OUTLOOK.test(point < start ? html.slice(point, start) : html.slice(end, point))) return null;
  const code = html.slice(start, end);
  if (point < start) return { html: `${html.slice(0, point)}${code}\n${html.slice(point, start)}${html.slice(end)}`, at: point };
  return { html: `${html.slice(0, start)}${html.slice(end, point)}\n${code}${html.slice(point)}`, at: point - code.length + 1 };
}

/** The part that moves, is copied or goes as one: a block, a list item or a row. */
export function unitOf(tree, from) {
  let i = from;
  let block = -1;
  let first = -1;
  while (i >= 0 && !/^(?:html|head|body)$/.test(tree.name(i))) {
    const up = tree.parent(i);
    const name = tree.name(i);
    const siblings = up < 0 && name === 'body' ? [] : tree.children(up);
    if (CELL.has(name)) {
      // A block alone in a column goes without the other columns.
      if (siblings.length > 1 && block >= 0) return block;
    } else if ((name === 'tr' || name === 'li') && siblings.length > 1) return i;
    else if (!INLINE.has(name) && !SECTION.has(name) && name !== 'tr' && holds(tree, up)) {
      if (siblings.length > 1) return i;
      block = i;
      // The table around the whole email is its layout, not a block.
      if (first < 0 && !(name === 'table' && (up < 0 || tree.name(up) === 'body'))) first = i;
    }
    i = up;
  }
  return first;
}

/** Moves the block at `at` one place, copies it or removes it. Null when it cannot. */
export function changeBlock(html, at, action) {
  const tree = read(html);
  const unit = tree && at >= 0 ? unitOf(tree, tree.find(at)) : -1;
  if (unit < 0) return null;
  const { start } = tree.tokens[unit];
  const end = tree.endOf(unit);
  const code = html.slice(start, end);
  if (action === 'copy') return { html: `${html.slice(0, end)}\n${code}${html.slice(end)}`, at: end + 1 };
  if (action === 'remove') return { html: html.slice(0, start).replace(/\s+$/, '') + html.slice(end), at: -1 };
  const siblings = tree.children(tree.parent(unit));
  const other = siblings[siblings.indexOf(unit) + (action === 'up' ? -1 : 1)];
  if (other === undefined || tree.tokens[other].type !== 'start') return null;
  const [first, second] = action === 'up' ? [other, unit] : [unit, other];
  const between = html.slice(tree.endOf(first), tree.tokens[second].start);
  if (OUTLOOK.test(between)) return null;
  const moved = tree.code(second) + between + tree.code(first);
  const from = tree.tokens[first].start;
  return { html: html.slice(0, from) + moved + html.slice(tree.endOf(second)), at: action === 'up' ? from : from + moved.length - code.length };
}
