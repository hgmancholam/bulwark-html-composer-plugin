// Reads and edits an email's HTML as text. The source is never rebuilt from
// the browser's DOM: only the pieces the user changed are replaced (FR-45).

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
const RAW = new Set(['script', 'style', 'title', 'textarea', 'xmp', 'noframes', 'iframe', 'noembed']);
// End tags that HTML lets authors leave out.
const OPTIONAL_END = new Set(['p', 'li', 'dt', 'dd', 'tr', 'td', 'th', 'thead', 'tbody', 'tfoot', 'colgroup', 'option', 'html', 'head', 'body']);

const KNOWN = new Set(('a abbr acronym address applet area article aside audio b base basefont bdi bdo big blockquote body br button canvas caption center cite code col colgroup data datalist dd del details dfn dialog dir div dl dt em embed fieldset figcaption figure font footer form frame frameset h1 h2 h3 h4 h5 h6 head header hgroup hr html i iframe img input ins kbd label legend li link main map mark marquee menu meta meter nav nobr noembed noframes noscript object ol optgroup option output p param picture pre progress q rp rt ruby s samp script search section select slot small source span strike strong style sub summary sup svg math table tbody td template textarea tfoot th thead time title tr track tt u ul var video wbr xmp').split(' '));

/** In `<a href=x/>` the slash belongs to the value. */
const slashInValue = (tag) => /=[^\s"'>]*\/>$/.test(tag);

/** Where the tag at `from` ends; -1 if it never does. */
function tagEnd(html, from) {
  let quote = '';
  let afterEquals = false;
  for (let i = from; i < html.length; i++) {
    const char = html[i];
    if (quote) {
      if (char === quote) quote = '';
    } else if (char === '>') return i + 1;
    // A quote only opens a value right after the equals sign.
    else if (afterEquals && (char === '"' || char === "'")) quote = char;
    if (!/\s/.test(char)) afterEquals = char === '=' && !quote;
  }
  return -1;
}

/**
 * The pieces of the source, in order: `text`, `comment`, `start` and `end`.
 * A start tag has its `children` and, when it has an end tag, `close`: the
 * index of each in `tokens`. `problems` is what looks wrong (FR-52).
 */
export function scan(html) {
  const tokens = [];
  const problems = [];
  const open = [];
  const openNames = new Map();
  const count = (name, by) => openNames.set(name, (openNames.get(name) ?? 0) + by);
  const add = (token) => {
    const last = tokens.at(-1);
    if (token.type === 'text' && last?.type === 'text') last.end = token.end;
    else {
      tokens.push(token);
      if (token.type !== 'end' && open.length > 0) tokens[open.at(-1)].children.push(tokens.length - 1);
    }
  };
  const unclosed = (index) => {
    const { name, start } = tokens[index];
    count(name, -1);
    if (!OPTIONAL_END.has(name)) problems.push({ at: start, code: 'unclosed', name });
  };

  let i = 0;
  while (i < html.length) {
    const next = html.indexOf('<', i);
    if (next !== i) {
      const end = next < 0 ? html.length : next;
      add({ type: 'text', start: i, end });
      i = end;
      continue;
    }
    const tag = /^<(\/?)([a-z][^\s/>]*)/i.exec(html.slice(i, i + 80));
    if (!tag && !/[!?/]/.test(html[i + 1] ?? '')) {
      add({ type: 'text', start: i, end: i + 1 });
      i += 1;
      continue;
    }
    const comment = html.startsWith('<!--', i);
    let end;
    if (comment) end = html.indexOf('-->', i + 4) + 3;
    else if (tag) end = tagEnd(html, i + tag[0].length);
    else end = html.indexOf('>', i) + 1;
    if (end < (comment ? 3 : 1)) end = 0;
    if (end <= i) {
      // Nothing after this can be read with certainty.
      problems.push({ at: i, code: comment ? 'comment' : 'tag' });
      add({ type: 'comment', start: i, end: html.length });
      break;
    }
    const start = i;
    i = end;
    // <!doctype>, <![endif]> and the like are comments here.
    if (!tag) {
      add({ type: 'comment', start, end });
      continue;
    }
    const name = tag[2].toLowerCase();
    if (tag[1]) {
      add({ type: 'end', start, end, name });
      if (!openNames.get(name)) {
        problems.push({ at: start, code: 'extra', name });
        continue;
      }
      let index = open.pop();
      while (tokens[index].name !== name) {
        unclosed(index);
        index = open.pop();
      }
      count(name, -1);
      tokens[index].close = tokens.length - 1;
      continue;
    }
    // Names with a colon or a hyphen are Outlook's or custom ones.
    if (!KNOWN.has(name) && !/[:-]/.test(name) && !openNames.get('svg') && !openNames.get('math')) problems.push({ at: start, code: 'unknown', name });
    add({ type: 'start', start, end, name, children: [] });
    if (VOID.has(name)) continue;
    // Only drawings have tags that close themselves.
    const drawing = name === 'svg' || name === 'math' || openNames.get('svg') || openNames.get('math');
    if (drawing && html[end - 2] === '/' && !slashInValue(html.slice(start, end))) {
      tokens.at(-1).close = tokens.length - 1;
      continue;
    }
    open.push(tokens.length - 1);
    count(name, 1);
    if (!RAW.has(name)) continue;
    const closing = new RegExp(`</${name}[\\s/>]`, 'gi');
    closing.lastIndex = i;
    const found = closing.exec(html)?.index ?? html.length;
    if (found > i) add({ type: 'text', start: i, end: found });
    i = found;
  }
  for (const index of open) unclosed(index);
  return { tokens, problems: problems.sort((a, b) => a.at - b.at) };
}

export const isVoid = (name) => VOID.has(name);

export const lineOf = (html, at) => html.slice(0, at).split('\n').length;

const escapeAttribute = (value) => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const character = (code) => (code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '\ufffd');
const unescapeAttribute = (value) => value.replace(/&#x([\da-f]+);/gi, (_, hex) => character(parseInt(hex, 16))).replace(/&#(\d+);/g, (_, number) => character(Number(number))).replace(/&quot;/gi, '"').replace(/&apos;/gi, "'").replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&amp;/gi, '&');

export const escapeText = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\u00a0/g, '&nbsp;');

/** The attribute's place in a start tag, and its value with the quotes. */
function findAttribute(tag, name) {
  const pattern = /([^\s"'<>/=]+)(?:\s*=\s*("[^"]*"|'[^']*'|[^\s"'>][^\s>]*))?/g;
  pattern.lastIndex = tag.match(/^<[^\s/>]+/)[0].length;
  for (let found = pattern.exec(tag); found; found = pattern.exec(tag)) if (found[1].toLowerCase() === name) return found;
  return null;
}

/** The start tag with that attribute set, or removed when `value` is null. */
export function setAttribute(tag, name, value) {
  const found = findAttribute(tag, name);
  const text = value === null ? '' : `${name}="${escapeAttribute(value)}"`;
  if (found) {
    const before = tag.slice(0, found.index);
    return (value === null ? before.replace(/\s+$/, '') : before) + text + tag.slice(found.index + found[0].length);
  }
  if (value === null) return tag;
  const end = slashInValue(tag) ? tag.length - 1 : tag.match(/\s*\/?>$/).index;
  return `${tag.slice(0, end)} ${text}${tag.slice(end)}`;
}

/** The start tag with one style property set; the others keep their text. */
export function setStyle(tag, property, value) {
  const raw = findAttribute(tag, 'style')?.[2] ?? '';
  const style = unescapeAttribute(/^["']/.test(raw) ? raw.slice(1, -1) : raw);
  const kept = (style.match(/(?:"[^"]*"|'[^']*'|\([^)]*\)|[^;])+/g) ?? []).filter((each) => each.trim() && each.slice(0, each.indexOf(':')).trim().toLowerCase() !== property);
  return setAttribute(tag, 'style', [...kept, `${kept.length > 0 ? ' ' : ''}${property}: ${value}`].join(';'));
}

const BLOCK = new Set(['address', 'blockquote', 'center', 'div', 'dl', 'dt', 'dd', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'li', 'ol', 'p', 'pre', 'table', 'tr', 'ul']);
const SKIPPED = new Set(['head', 'script', 'style', 'title', 'textarea', 'iframe', 'xmp', 'noembed', 'noframes']);

/** The plain text version (FR-24). `decode` turns entities into characters. */
export function toText(html, decode) {
  const { tokens } = scan(html);
  let out = '';
  const links = [];
  const value = (token, name) => decode((findAttribute(html.slice(token.start, token.end), name)?.[2] ?? '').replace(/^(["'])([^]*)\1$/, '$2'));
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (token.type === 'start' && SKIPPED.has(token.name)) {
      if (token.close === undefined && token.name !== 'head') break;
      i = token.close ?? i;
      continue;
    }
    if (token.type === 'text') out += decode(html.slice(token.start, token.end)).replace(/[ \t\r\n]+/g, ' ');
    if (token.type === 'start') {
      if (token.name === 'br') out += '\n';
      if (token.name === 'img') out += value(token, 'alt');
      if (token.name === 'li') out += '\n- ';
      else if (BLOCK.has(token.name)) out += '\n';
      if (token.name === 'a') links.push({ href: value(token, 'href'), from: out.length });
    }
    if (token.type === 'end') {
      if (token.name === 'a') {
        const { href, from } = links.pop() ?? {};
        const shown = out.slice(from).trim();
        if (/^(https?|mailto|tel):/i.test(href) && shown !== href && shown !== href.replace(/^(mailto|tel):/i, '')) out += ` (${href})`;
      } else if (token.name === 'td' || token.name === 'th') out += ' ';
      else if (/^(p|h\d|table|ul|ol|blockquote)$/.test(token.name)) out += '\n\n';
      else if (BLOCK.has(token.name)) out += '\n';
    }
  }
  return out.replace(/\u00a0/g, ' ').replace(/[ \t]*\n[ \t]*/g, '\n').replace(/ {2,}/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
}

/** The images only this computer can show, or that many programs refuse. */
export function unreachableImages(html) {
  const found = scan(html).tokens.filter(({ type, name }) => type === 'start' && name === 'img').map(({ start, end }) => (findAttribute(html.slice(start, end), 'src')?.[2] ?? '').replace(/^["']|["']$/g, '').trim());
  return [...new Set(found.filter((src) => src && !/^(?:https?:|cid:|\/\/|\{\{)/i.test(src)).map((src) => (src.length > 60 ? `${src.slice(0, 60)}…` : src)))];
}
