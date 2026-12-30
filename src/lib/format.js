import { isVoid, scan } from './source.js';

// Spaces between these children never show.
const STRUCTURE = new Set(['html', 'head', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'colgroup', 'ul', 'ol', 'dl']);
const BLOCK = new Set(['address', 'blockquote', 'body', 'center', 'div', 'dl', 'form', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'head', 'hr', 'ol', 'p', 'style', 'table', 'ul']);
const CONTAINER = new Set(['body', 'blockquote', 'center', 'dd', 'div', 'form', 'li', 'td', 'th']);

/**
 * The same code with one element per line, indented. It adds or removes
 * spaces only where they cannot show: a space beside a text, an image or an
 * inline block would move the design. Null when the code has errors or
 * leaves end tags out, because then its structure is not certain.
 */
export function format(html) {
  const { tokens, problems } = scan(html);
  if (problems.length > 0 || tokens.some(({ type, name, close }) => type === 'start' && !isVoid(name) && close === undefined)) return null;
  const slice = ({ start, end }) => html.slice(start, end);
  const css = tokens.filter(({ name, type }) => name === 'style' && type === 'start').map(({ end, close }) => html.slice(end, tokens[close].start)).join('\n');
  // Rules may change how elements with a class, or any element, are laid out.
  const unsure = /inline|white-space|float/i.test(css);
  const inlineOrPre = (token) => {
    const tag = slice(token);
    return token.name === 'pre' || /display\s*:\s*inline|white-space\s*:|float\s*:/i.test(tag) || (unsure && /\s(?:class|id)\s*=/i.test(tag));
  };
  const blank = (token) => token.type === 'text' && !/[^ \t\r\n\f]/.test(slice(token));

  const inside = new Set(tokens.flatMap(({ children }) => children ?? []));
  const roots = tokens.map((_, i) => i).filter((i) => tokens[i].type !== 'end' && !inside.has(i));

  const canSplit = (name, children) => {
    const shown = children.map((i) => tokens[i]).filter((token) => !blank(token));
    if (shown.length === 0 || shown.some(({ type }) => type === 'text')) return false;
    if (STRUCTURE.has(name)) return true;
    return CONTAINER.has(name) && shown.some(({ type }) => type === 'start') && shown.every((token) => token.type === 'comment' || (BLOCK.has(token.name) && !inlineOrPre(token)));
  };

  const write = (index, depth) => {
    const token = tokens[index];
    if (token.type !== 'start' || isVoid(token.name)) return slice(token);
    const end = tokens[token.close];
    if (inlineOrPre(token) || !canSplit(token.name, token.children)) return html.slice(token.start, end.end);
    // <html> does not indent, so the code keeps its usual shape.
    const next = token.name === 'html' ? depth : depth + 1;
    return [slice(token), ...lines(token.children, next), '  '.repeat(depth) + slice(end)].join('\n');
  };
  const lines = (children, depth) => children.filter((i) => !blank(tokens[i])).map((i) => '  '.repeat(depth) + write(i, depth));

  if (!canSplit('html', roots) || roots.some((i) => tokens[i].type === 'start' && !BLOCK.has(tokens[i].name) && tokens[i].name !== 'html' && !['meta', 'title', 'link'].includes(tokens[i].name))) return html;
  if (roots.some((i) => tokens[i].type === 'start' && inlineOrPre(tokens[i]))) return html;
  return `${lines(roots, 0).join('\n')}\n`;
}
