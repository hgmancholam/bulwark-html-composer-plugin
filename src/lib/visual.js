import { forDisplay, POLICY } from './display.js';
import { INLINE, place, read, unitOf } from './blocks.js';
import { escapeText, isVoid, scan, setAttribute, setStyle } from './source.js';

const HERE = 'data-hc-here';
// Not a real address: it finds the link just added.
const NEW_LINK = 'https://new-link.invalid/';
// Each element shown carries the index of its start tag in the source.
const MARK = 'data-hc';
// What typing and the format buttons may add, and with which attributes.
const ADDED = new Set(['b', 'br', 'em', 'i', 'strong', 'u']);
// A form or image named like a method of the document would take its place.
const NAMED = 'img, embed, object, iframe, input, button, select, textarea, fieldset, output';
const REMOVED = 'script, base, link, meta[http-equiv], iframe, frame, object, embed, applet, portal';

/** The document of the visual frame before the email is put in it. */
export const VISUAL_FRAME = `<!doctype html><meta http-equiv="Content-Security-Policy" content="${POLICY}">`;

export const isSafeLink = (href) => /^(?:https?:\/\/|mailto:|tel:|#|\{\{)/i.test(href);

const toHex = (color) => {
  const [r, g, b, a] = color.match(/[\d.]+/g) ?? [];
  return b === undefined || a === '0' ? '' : `#${[r, g, b].map((each) => Math.round(each).toString(16).padStart(2, '0')).join('')}`;
};

/**
 * Shows `source` in `doc`, the document of a frame where no script can run,
 * and lets the user edit it there. What the user did not touch keeps its
 * exact source: `source()` replaces only the edited pieces.
 */
export function createVisual(doc, html, { files, onChange, onSelect, onUndo, onBox }) {
  const { tokens } = scan(html);
  const slice = ({ start, end }) => html.slice(start, end);
  const tags = new Map(); // start tags the user changed, by index
  const edited = new Set(); // text blocks the user typed in
  const originals = new WeakMap(); // text and comments: their source and their data
  const names = new Map(); // what the browser called each element
  const implied = new WeakSet(); // <tbody> the browser added
  const sound = new WeakSet(); // elements that match their source exactly
  let selected = null;

  const indexOf = (el) => (el.hasAttribute?.(MARK) ? Number(el.getAttribute(MARK)) : -1);
  const nameOf = (el) => el.localName;

  function mount() {
    let marked = '';
    for (let i = 0; i < tokens.length; i++) {
      const text = slice(tokens[i]);
      const at = tokens[i].type === 'start' ? 1 + tokens[i].name.length : 0;
      marked += at ? `${text.slice(0, at)} ${MARK}="${i}"${text.slice(at)}` : text;
    }
    const parsed = new DOMParser().parseFromString(forDisplay({ html: marked, attachments: files }).html, 'text/html');
    const all = (selector) => Document.prototype.querySelectorAll.call(parsed, selector);
    for (const el of all(NAMED)) {
      el.removeAttribute('name');
      if (nameOf(el) !== 'img' || el.closest('form')) el.removeAttribute('id');
    }
    for (const el of all('form')) el.removeAttribute('name');
    check(parsed.documentElement);
    for (const el of all(`[${MARK}]`)) names.set(indexOf(el), nameOf(el));
    // The frame already refuses all of this; removing it is a second lock.
    for (const el of parsed.querySelectorAll(REMOVED)) el.remove();
    for (const el of parsed.querySelectorAll('*')) for (const { name } of [...el.attributes]) if (/^on|^(?:target|contenteditable|autofocus|tabindex)$/i.test(name)) el.removeAttribute(name);
    const style = parsed.createElement('style');
    style.textContent = '[contenteditable]{outline:1px dashed transparent;outline-offset:2px;cursor:text}[contenteditable]:hover{outline-color:#94a3b8}[data-hc-on]{outline:1px dashed #2563eb!important;outline-offset:2px}[contenteditable]:focus{outline-color:transparent}';
    parsed.head.append(style);
    const root = importDeep(parsed.documentElement);
    doc.replaceChild(root, doc.documentElement);
    doc.execCommand('styleWithCSS', false, 'false');
    allowTyping(doc.body);
  }

  /** Copies into the frame, keeping what is known about each node. */
  function importDeep(node) {
    const copy = doc.importNode(node, false);
    if (originals.has(node)) originals.set(copy, originals.get(node));
    if (implied.has(node)) implied.add(copy);
    if (sound.has(node)) sound.add(copy);
    for (const child of node.childNodes) copy.append(importDeep(child));
    return copy;
  }

  /** Whether the browser read the element as the source says it is. */
  function check(el) {
    const flat = [...el.childNodes].flatMap((child) => {
      if (nameOf(child) !== 'tbody' || indexOf(child) >= 0) return [child];
      implied.add(child);
      return [...child.childNodes];
    });
    const token = tokens[indexOf(el)];
    const children = token?.children ?? [];
    let same = Boolean(token) && (isVoid(token.name) || token.close !== undefined) && flat.length === children.length;
    flat.forEach((child, i) => {
      const own = tokens[children[i]];
      if (child.nodeType === 1) {
        const good = check(child);
        same &&= good && indexOf(child) === children[i];
      } else {
        const type = child.nodeType === 3 ? 'text' : 'comment';
        same &&= own?.type === type;
        if (same) originals.set(child, { source: slice(own), data: child.data, start: own.start });
      }
    });
    if (same) sound.add(el);
    return same;
  }

  const hasText = (nodes) => [...nodes].some((node) => (node.nodeType === 3 ? node.data.trim() : INLINE.has(nameOf(node)) && nameOf(node) !== 'img' && (nameOf(node) === 'br' || hasText(node.childNodes))));

  /** Text blocks can be typed in; tables and unclear code around them cannot. */
  function allowTyping(el) {
    if (sound.has(el) && !el.querySelector('table') && !/^(?:table|tbody|thead|tfoot|tr|ul|ol|dl|head|style|title|colgroup)$/.test(nameOf(el)) && hasText(el.childNodes)) {
      el.contentEditable = 'true';
      return;
    }
    for (const child of el.children) if (!INLINE.has(nameOf(child)) || child.children.length > 0) allowTyping(child);
  }

  const write = (nodes) => [...nodes].map((node) => {
    if (node.nodeType !== 1) {
      const original = originals.get(node);
      if (original && original.data === node.data) return original.source;
      return node.nodeType === 3 ? escapeText(node.data) : '';
    }
    const index = indexOf(node);
    if (index >= 0) {
      const { name, close } = tokens[index];
      const start = tags.get(index) ?? slice(tokens[index]);
      // Turning bold off makes the <b> a <span>, which only matters if it carries something else.
      if (nameOf(node) !== names.get(index)) return /^<[^\s/>]+\s*>$/.test(start) ? write(node.childNodes) : `<${nameOf(node)}${start.slice(1 + name.length)}${write(node.childNodes)}</${nameOf(node)}>`;
      return isVoid(name) ? start : start + write(node.childNodes) + slice(tokens[close]);
    }
    const name = nameOf(node);
    // Turns off a bold or italic that comes from the design's styles.
    const off = name === 'span' ? ['font-weight', 'font-style'].filter((each) => node.style.getPropertyValue(each) === 'normal') : [];
    if (off.length > 0) return `<span style="${off.map((each) => `${each}: normal`).join('; ')}">${write(node.childNodes)}</span>`;
    const href = name === 'a' ? node.getAttribute('href') ?? '' : '';
    if (isSafeLink(href)) return `<a href="${escapeText(href).replace(/"/g, '&quot;')}">${write(node.childNodes)}</a>`;
    if (!ADDED.has(name)) return write(node.childNodes);
    return name === 'br' ? '<br>' : `<${name}>${write(node.childNodes)}</${name}>`;
  }).join('');

  function source() {
    const pieces = [];
    for (const el of edited) {
      const { end, close } = tokens[indexOf(el)];
      pieces.push({ start: end, end: tokens[close].start, text: write(el.childNodes) });
    }
    for (const [index, text] of tags) {
      const { start, end } = tokens[index];
      // Inside an edited block the tag is already written with the block.
      if (!pieces.some((piece) => piece.start <= start && end <= piece.end)) pieces.push({ start, end, text });
    }
    let out = '';
    let at = 0;
    for (const { start, end, text } of pieces.sort((a, b) => a.start - b.start)) {
      out += html.slice(at, start) + text;
      at = end;
    }
    return out + html.slice(at);
  }

  const changed = () => {
    onChange(source());
    showBox();
  };

  function changeTag(el, change) {
    const index = indexOf(el);
    tags.set(index, change(tags.get(index) ?? slice(tokens[index])));
  }

  function attribute(el, name, value) {
    changeTag(el, (tag) => setAttribute(tag, name, value));
    if (value === null) el.removeAttribute(name);
    else el.setAttribute(name, value);
  }

  const owner = (node, test) => {
    for (let el = node.nodeType === 1 ? node : node.parentElement; el; el = el.parentElement) if (indexOf(el) >= 0 && test(el)) return el;
    return null;
  };

  function select(node) {
    const el = owner(node, () => true);
    selected?.el.removeAttribute('data-hc-on');
    selected = null;
    if (el && el !== doc.body && el !== doc.documentElement) {
      const filled = (each) => toHex(doc.defaultView.getComputedStyle(each).backgroundColor);
      selected = {
        el,
        link: el.closest(`a[${MARK}]`),
        image: nameOf(el) === 'img' ? el : null,
        text: owner(el, (each) => nameOf(each) !== 'img'),
        block: owner(el, (each) => !INLINE.has(nameOf(each))),
        fill: owner(el, (each) => nameOf(each) !== 'img' && filled(each)) ?? owner(el, (each) => !INLINE.has(nameOf(each))),
      };
      if (!el.isContentEditable) el.setAttribute('data-hc-on', '');
    }
    report();
  }

  const elementOf = (index) => doc.querySelector(`[${MARK}="${index}"]`);

  /** The code now, and where each of these elements starts in it; -1 for none. */
  function locate(els) {
    const before = new Map(tags);
    const cuts = els.map((el, n) => {
      const index = el ? indexOf(el) : -1;
      if (index < 0) return 0;
      const tag = tags.get(index) ?? slice(tokens[index]);
      const cut = 1 + tokens[index].name.length;
      tags.set(index, `${tag.slice(0, cut)} ${HERE}="${n}"${tag.slice(cut)}`);
      return cut;
    });
    const marked = source();
    tags.clear();
    for (const [index, tag] of before) tags.set(index, tag);
    const at = els.map(() => -1);
    let removed = 0;
    const clean = marked.replace(new RegExp(` ${HERE}="(\\d+)"`, 'g'), (mark, n, found) => {
      at[n] = found - removed - cuts[n];
      removed += mark.length;
      return '';
    });
    return { html: clean, at };
  }

  function here() {
    const { html: now, at } = locate([selected?.el]);
    return { html: now, at: at[0] };
  }

  // Typing changes texts, not the structure, so the first one serves until the email is shown again.
  let structure;
  const tree = () => (structure === undefined ? (structure = read(html)) : structure);

  /** The block the selected element is in: what moves, is copied or goes. */
  function unit() {
    const index = selected && tree() ? unitOf(tree(), indexOf(selected.el)) : -1;
    return index < 0 ? null : elementOf(index);
  }

  function showBox() {
    const rect = unit()?.getBoundingClientRect();
    onBox?.(rect ? { left: rect.left, top: rect.top, width: rect.width, height: rect.height } : null);
  }

  /**
   * Where a block would land at a point of the page around the frame, with the
   * line to draw. With `moving`, for the selected block. Null when nowhere.
   */
  function aim(pageX, pageY, moving) {
    const frame = doc.defaultView.frameElement.getBoundingClientRect();
    const x = pageX - frame.left;
    const y = pageY - frame.top;
    if (!tree() || x < 0 || y < 0 || x >= frame.width || y >= frame.height) return null;
    if (y < 40) doc.defaultView.scrollBy(0, -12);
    else if (y > frame.height - 40) doc.defaultView.scrollBy(0, 12);
    const over = doc.elementFromPoint(x, y);
    let index = over ? indexOf(owner(over, () => true) ?? doc.body) : -1;
    const own = moving ? unit() : null;
    if (moving && !own) return null;
    let where;
    if (own && /^(?:tr|li)$/.test(nameOf(own))) {
      // A row or an item only fits among its own.
      const home = tree().parent(indexOf(own));
      while (index >= 0 && tree().parent(index) !== home) index = tree().parent(index);
      if (index < 0) return null;
    } else {
      const { after, inside } = place(tree(), index);
      index = after ?? inside;
      if (after === undefined) {
        where = 'inside';
        const blocks = tree().children(inside).filter((each) => tree().name(each) && !INLINE.has(tree().name(each)) && elementOf(each));
        const middle = (each) => { const rect = elementOf(each).getBoundingClientRect(); return rect.top + rect.height / 2; };
        const next = blocks.find((each) => middle(each) > y) ?? blocks.at(-1);
        if (next !== undefined) [index, where] = [next, undefined];
      }
    }
    const el = index < 0 ? doc.body : elementOf(index);
    if (!el || own?.contains(el)) return null;
    const rect = el.getBoundingClientRect();
    where ??= y < rect.top + rect.height / 2 ? 'before' : 'after';
    return { el, where, line: { left: rect.left, top: where === 'before' ? rect.top : rect.bottom, width: rect.width } };
  }

  /** Selects the element that starts there, with its first text ready to be replaced. */
  function selectAt(at) {
    const el = elementOf(tokens.findIndex(({ type, start }) => type === 'start' && start === at));
    if (!el) return;
    const walker = doc.createTreeWalker(el, 4, { acceptNode: ({ data }) => (data.trim() ? 1 : 3) });
    const text = walker.nextNode();
    const block = text?.parentElement.closest('[contenteditable]');
    if (block) {
      block.focus({ preventScroll: true });
      doc.getSelection().selectAllChildren(text.parentElement);
    }
    select(text?.parentElement ?? el.querySelector('img') ?? el);
    el.scrollIntoView({ block: 'nearest' });
  }

  /** Puts the cursor in the text at that place of the source, or in the nearest one before it. */
  function putCursor(at) {
    let found = null;
    const walker = doc.createTreeWalker(doc.body, 4);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const original = originals.get(node);
      if (!original || !node.parentElement.isContentEditable) continue;
      if (found && original.start > at) break;
      found = node;
    }
    if (!found) return;
    const { source: text, start } = originals.get(found);
    // An entity is one character.
    const before = text.slice(0, Math.max(0, at - start)).replace(/\r\n/g, '\n').replace(/&(?:#\w+|\w+);/g, 'x').length;
    found.parentElement.closest('[contenteditable]').focus({ preventScroll: true });
    doc.getSelection().collapse(found, Math.min(before, found.length));
    select(found);
  }

  function report() {
    showBox();
    if (!selected) return onSelect(null);
    const { el, link, image, text, fill, block } = selected;
    const style = (each) => doc.defaultView.getComputedStyle(each);
    const href = link?.getAttribute('href') ?? '';
    onSelect({
      editable: el.isContentEditable,
      link: link && { href, elsewhere: Boolean(selected.oldHref ?? href) && tokens.some((token) => token.type === 'comment' && html.slice(token.start, token.end).includes(escapeText(selected.oldHref ?? href))) },
      image: image && { alt: image.getAttribute('alt') ?? '', width: image.getAttribute('width') ?? '' },
      color: text && toHex(style(text).color),
      align: block && ({ start: 'left', '-webkit-center': 'center', '-moz-center': 'center' }[style(block).textAlign] ?? style(block).textAlign),
      font: text && style(text).fontFamily.split(',')[0].replace(/["']/g, '').trim(),
      size: text && Math.round(parseFloat(style(text).fontSize)),
      background: fill && toHex(style(fill).backgroundColor),
    });
  }

  /**
   * Writes here what browsers get wrong: Firefox loses the spaces around a
   * replaced word, and Chrome writes after a link when the cursor is at its
   * end, so more text for a button would land outside it. True when done.
   */
  function typeHere(text, target) {
    const selection = doc.getSelection();
    if (selection.rangeCount === 0) return false;
    const range = selection.isCollapsed && !text && target ? target : selection.getRangeAt(0);
    const start = range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement;
    const block = start?.closest('[contenteditable]');
    if (!block?.contains(range.endContainer)) return false;
    const piece = onlyText(range, block);
    if (!piece) return false;
    const { node, from, to } = piece;
    const whole = from === 0 && to === node.length;
    if (from === to) {
      if (!text || !(node.length === 0 || atLinkEnd(node, from, block))) return false;
      // Emptied here: the browser would drop the link or the style around it.
    } else if (!text && !(whole && (node.parentElement !== block || block.textContent.length > node.length))) return false;
    // A space at the end of a line only shows as a fixed one.
    if (from === to && /[^\s]\u00a0$/.test(node.data) && /^\S/.test(text)) node.replaceData(from - 1, 1, ' ');
    node.replaceData(from, to - from, to === node.length ? text.replace(/ $/, '\u00a0') : text);
    selection.collapse(node, from + text.length);
    edited.add(block);
    changed();
    return true;
  }

  /** The one text the range covers, however its ends are written; null when it covers more. */
  function onlyText({ startContainer, startOffset, endContainer, endOffset }, block) {
    if (startContainer === endContainer && startOffset === endOffset) return startContainer.nodeType === 3 ? { node: startContainer, from: startOffset, to: endOffset } : null;
    const range = doc.createRange();
    range.setStart(startContainer, startOffset);
    range.setEnd(endContainer, endOffset);
    if (range.cloneContents().querySelector('img, br')) return null;
    const found = [];
    const walker = doc.createTreeWalker(block, 4);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!range.intersectsNode(node)) continue;
      const from = node === startContainer ? startOffset : 0;
      const to = node === endContainer ? endOffset : node.length;
      if (to > from) found.push({ node, from, to });
    }
    return found.length === 1 ? found[0] : null;
  }

  function atLinkEnd(node, at, block) {
    if (at !== node.length || !block.contains(node.parentElement.closest('a')) || node.parentElement.closest('a') === block) return false;
    const after = doc.createRange();
    after.setStart(node, at);
    after.setEnd(block, block.childNodes.length);
    return !after.toString().trim();
  }

  const listening = new AbortController();

  function listen() {
    const { signal } = listening;
    const on = (type, handler) => doc.addEventListener(type, handler, { signal });
    on('click', (event) => {
      event.preventDefault();
      select(event.target);
    });
    // The middle button opens links too.
    on('auxclick', (event) => event.preventDefault());
    on('focusin', (event) => {
      if (!selected || !event.target.contains(selected.el)) select(event.target);
    });
    on('scroll', showBox);
    doc.defaultView.addEventListener('resize', showBox, { signal });
    on('submit', (event) => event.preventDefault());
    on('drop', (event) => event.preventDefault());
    on('dragstart', (event) => event.preventDefault());
    on('input', (event) => {
      const block = event.target.closest?.('[contenteditable]');
      if (block) edited.add(block);
      changed();
    });
    on('beforeinput', (event) => {
      if (event.isComposing) return;
      const text = event.inputType === 'insertText' ? event.data : /^delete/.test(event.inputType) ? '' : null;
      if (text !== null && typeHere(text, event.getTargetRanges()[0])) event.preventDefault();
    });
    on('keydown', (event) => {
      const key = event.key.toLowerCase();
      if ((event.ctrlKey || event.metaKey) && !event.altKey && (key === 'z' || key === 'y')) {
        event.preventDefault();
        onUndo(key === 'y' || event.shiftKey);
      } else if (event.key === 'Enter' && !event.isComposing) {
        event.preventDefault();
        doc.execCommand('insertLineBreak');
      }
    });
    on('paste', (event) => {
      event.preventDefault();
      // Only the text: formats from Word or web pages would break the design.
      event.clipboardData.getData('text/plain').replace(/\r\n?/g, '\n').split('\n').forEach((line, i) => {
        if (i > 0) doc.execCommand('insertLineBreak');
        if (line) doc.execCommand('insertText', false, line);
      });
    });
  }

  mount();
  listen();
  return {
    source,
    here,
    selectAt,
    putCursor,
    /** Stops listening, so that another version can be shown in the same document. */
    stop: () => listening.abort(),
    aim,
    /** The code now, and where that spot is in it. With `moving`, also where the selected block is. */
    spotIn({ el }, moving) {
      const { html: now, at } = locate([el, moving ? unit() : null]);
      return { html: now, at: at[0], from: at[1] };
    },
    /** Makes the selected text a link. Resolves to the new code and its place, or null without a selection. */
    addLink() {
      const selection = doc.getSelection();
      if (selection.isCollapsed || !selection.anchorNode?.parentElement?.isContentEditable) return null;
      doc.execCommand('createLink', false, NEW_LINK);
      const html = source();
      const at = html.indexOf(`<a href="${NEW_LINK}">`);
      return at < 0 ? null : { html: html.replaceAll(NEW_LINK, 'https://'), at };
    },
    setText(property, value) {
      const el = property === 'text-align' ? selected?.block : selected?.text;
      if (!el) return;
      changeTag(el, (tag) => setStyle(tag, property, value));
      el.style.setProperty(property, value);
      changed();
      report();
    },
    format: (command) => doc.execCommand(command),
    setLink(href) {
      if (!selected?.link) return;
      selected.oldHref ??= selected.link.getAttribute('href') ?? '';
      attribute(selected.link, 'href', href);
      changed();
      report();
    },
    /** `src` is the value for the source, and `shown` the one to display. */
    setImage({ src, shown, ...rest }) {
      if (!selected?.image) return;
      for (const [name, value] of Object.entries(rest)) attribute(selected.image, name, value);
      if (src) {
        attribute(selected.image, 'src', src);
        selected.image.setAttribute('src', shown);
        if (selected.image.hasAttribute('srcset')) attribute(selected.image, 'srcset', null);
      }
      changed();
      report();
    },
    /** The src of the selected image in the source. */
    imageSource: () => selected?.image && ((tags.get(indexOf(selected.image)) ?? slice(tokens[indexOf(selected.image)])).match(/\ssrc\s*=\s*["']?([^"'\s>]+)/i)?.[1] ?? ''),
    setColor(property, value) {
      const el = property === 'color' ? selected?.text : selected?.fill;
      if (!el) return;
      changeTag(el, (tag) => setStyle(tag, property, value));
      el.style.setProperty(property, value);
      if (property === 'background-color' && el.hasAttribute('bgcolor')) attribute(el, 'bgcolor', value);
      changed();
      report();
    },
  };
}
