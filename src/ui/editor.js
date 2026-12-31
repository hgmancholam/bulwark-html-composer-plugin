import api from '@plugin-host';
import { Alert, Button, Chip, DateField, EmptyState, ErrorState, Field, FileButton, Icon, Input, Loading, Menu, Row, Segmented, Select, Text, Textarea, TimeField, ToolbarButton } from '@plugin-host/ui';
import { createElement as h, Fragment, useEffect, useId, useMemo, useRef, useState } from 'react';
import { copyId, decode, newDoc, newestOf, openCopy, openDraft, ownText, saveDraft } from '../edit.js';
import { forDisplay, previewDocument, toDataUrl } from '../lib/display.js';
import { splitPeople, writePeople } from '../lib/build.js';
import { parseMessage } from '../lib/message.js';
import { BLOCKS, changeBlock, dropBlock, imageBlock, insertBlock, moveBlock } from '../lib/blocks.js';
import { peopleOf, suggest } from '../lib/contacts.js';
import { format } from '../lib/format.js';
import { scheduleTimes } from '../lib/schedule.js';
import { hasSignature, signatureBlock } from '../lib/signature.js';
import { lineOf, scan, toText, unreachableImages } from '../lib/source.js';
import { dropUnsaved, findUnsaved, keepUnsaved } from '../lib/unsaved.js';
import { createVisual, isSafeLink, VISUAL_FRAME } from '../lib/visual.js';
import { hasEmptyLink } from '../lib/warnings.js';
import { accountOf, askPreview, confirmNormalEditor, COPY, openInTab, openNormally, showInMail, writeNormally } from '../open.js';
import { moveToTrash, sendAsIs, sendTest, TAG } from '../send.js';
import { Code } from './code.js';
import { Warnings } from './preview.js';

const t = (key, vars) => api.i18n.t(key, vars);
const IMAGES = 'image/png,image/jpeg,image/gif,image/webp';
const SHOWN_PROBLEMS = 5;
const SIZES = [12, 14, 16, 18, 20, 24, 28, 32, 40];
// Those that mail programs have.
const FONTS = ['Arial', 'Helvetica', 'Verdana', 'Tahoma', 'Trebuchet MS', 'Georgia', 'Times New Roman', 'Courier New'];
const labelled = { display: 'grid', gridTemplateColumns: '60px minmax(0, 1fr)', alignItems: 'center', gap: 8, fontSize: 13 };
const column = { display: 'flex', flexDirection: 'column', gap: 12 };

/** The value, once it stops changing. */
function useSettled(value, wait) {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), wait);
    return () => clearTimeout(timer);
  }, [value]);
  return settled;
}

/** The text of an HTML file, in the encoding it declares. */
function readHtml(bytes) {
  const declared = new TextDecoder('latin1').decode(bytes.slice(0, 2048)).match(/<meta[^>]+charset\s*=\s*["']?([\w-]+)/i)?.[1];
  for (const label of [declared, 'utf-8']) {
    try {
      if (label) return new TextDecoder(label, { fatal: true }).decode(bytes);
    } catch {
      // Not in that encoding.
    }
  }
  return new TextDecoder('windows-1252').decode(bytes);
}

const readFile = async (file) => ({ filename: file.name, mimeType: file.type || 'application/octet-stream', content: await file.arrayBuffer() });

/** The file of an image as part of the design, with the `src` for it. */
async function readImage(file) {
  const contentId = `${crypto.randomUUID()}@html-composer`;
  return { ...(await readFile(file)), contentId, embedded: true };
}

function Preview({ html, files }) {
  const settled = useSettled(html, 300);
  const srcDoc = useMemo(() => previewDocument(forDisplay({ html: settled, attachments: files }).html), [settled, files]);
  return h('iframe', { title: t('edit.preview'), sandbox: '', srcDoc, style: { width: '100%', height: '100%', border: 0, background: '#fff', colorScheme: 'light' } });
}

/** Where the part that differs ends in `after`. */
function endOfChange(before, after) {
  let same = 0;
  const most = Math.min(before.length, after.length);
  while (same < most && before[before.length - 1 - same] === after[after.length - 1 - same]) same++;
  return after.length - same;
}

/** The email where its texts can be typed in. No script can run in this frame. */
function Visual({ html, files, onChange, onUndo, onSelect, visual, goTo, drag, onBlock, onDrag }) {
  const [box, setBox] = useState(null);
  const shown = useRef(html);
  const frame = useRef(null);
  const own = useRef(null);
  const latest = useRef({});
  latest.current = { files, onChange, onUndo };
  /** Shows the email in the frame's document, which keeps the focus and its policy. */
  const show = (next) => {
    const doc = frame.current.contentDocument;
    own.current?.stop();
    shown.current = next;
    onSelect(null);
    setBox(null);
    own.current = visual.current = createVisual(doc, next, {
      files: latest.current.files,
      onSelect,
      onBox: setBox,
      // At once: a letter typed before the older version shows would bring the newer one back.
      onUndo: (redo) => {
        const before = shown.current;
        const after = latest.current.onUndo(redo);
        if (after === undefined) return;
        const top = doc.defaultView.scrollY;
        show(after);
        doc.defaultView.scrollTo(0, top);
        own.current.putCursor(endOfChange(before, after));
      },
      onChange: (changed) => {
        shown.current = changed;
        latest.current.onChange(changed);
      },
    });
  };
  const finish = (top) => {
    frame.current.contentWindow.scrollTo(0, top);
    if (goTo.current >= 0) own.current.selectAt(goTo.current);
    goTo.current = -1;
  };
  useEffect(() => {
    // Changed from outside, by a block or by an import: show it again.
    if (!own.current || shown.current === html) return;
    const top = frame.current.contentWindow.scrollY;
    show(html);
    finish(top);
  }, [html]);
  const load = () => {
    // Never without the policy that blocks scripts and outside content.
    if (!frame.current.contentDocument?.querySelector('meta[http-equiv="Content-Security-Policy"]')) return;
    show(html);
    finish(0);
  };
  return h('div', { style: { position: 'relative', width: '100%', height: '100%' } }, h('iframe', { ref: frame, title: t('edit.visual'), sandbox: 'allow-same-origin', srcDoc: VISUAL_FRAME, onLoad: load, style: { width: '100%', height: '100%', border: 0, background: '#fff', colorScheme: 'light' } }),
    h(Overlay, { box, line: drag?.spot?.line, dragging: Boolean(drag), onBlock, onDrag }));
}

function LinkField({ link, onChange }) {
  const [href, setHref] = useState(link.href);
  const [invalid, setInvalid] = useState(false);
  useEffect(() => setHref(link.href), [link.href]);
  const apply = () => {
    const typed = href.trim();
    if (typed === link.href) return setInvalid(false);
    const full = /^[\w-]+(\.[\w-]+)+([/?#:].*)?$/.test(typed) ? `https://${typed}` : typed;
    setInvalid(!isSafeLink(full));
    if (isSafeLink(full)) onChange(full);
  };
  return h(Fragment, null,
    h(Item, { label: t('edit.link'), width: 260 }, h(Input, { value: href, 'aria-invalid': invalid, onChange: (event) => setHref(event.target.value), onBlur: apply, onKeyDown: (event) => event.key === 'Enter' && apply() })),
    invalid && h(Note, { role: 'alert' }, t('edit.linkInvalid')),
    link.elsewhere && h(Note, null, t('edit.linkElsewhere')));
}

const LINES = 'var(--color-muted-foreground, #64748b)';
const ACCENT = 'var(--color-primary, #2563eb)';
const bar = (x, y, width, height = 3, fill = LINES) => h('rect', { key: `${x} ${y}`, x, y, width, height, rx: Math.min(1.5, height / 2), fill });
const frameOf = (x, y, width, height) => h('rect', { key: `${x} ${y}`, x, y, width, height, rx: 2, fill: 'none', stroke: LINES, strokeWidth: 1.5 });
/** A small drawing of each block, 48 by 28. */
const DRAWINGS = {
  title: [bar(6, 7, 30, 7, ACCENT), bar(6, 19, 20)],
  text: [bar(6, 5, 36), bar(6, 11, 36), bar(6, 17, 36), bar(6, 23, 22)],
  button: [h('rect', { key: 'b', x: 8, y: 7, width: 32, height: 14, rx: 4, fill: ACCENT }), bar(16, 12.5, 16, 3, 'var(--color-primary-foreground, #fff)')],
  image: [frameOf(8, 3, 32, 22), h('circle', { key: 'c', cx: 16, cy: 10, r: 2.5, fill: ACCENT }), h('path', { key: 'p', d: 'M11 22l8-8 5 5 5-6 8 9z', fill: LINES })],
  list: [4, 12.5, 21].flatMap((y) => [h('circle', { key: y, cx: 9, cy: y + 1.5, r: 2, fill: ACCENT }), bar(15, y, 26)]),
  columns: [frameOf(5, 4, 17, 20), frameOf(26, 4, 17, 20), bar(9, 9, 9), bar(9, 15, 6), bar(30, 9, 9), bar(30, 15, 6)],
  table: [frameOf(6, 4, 36, 20), bar(6, 10, 36, 1.5), bar(6, 16.5, 36, 1.5), bar(23.5, 4, 1.5, 20)],
  divider: [bar(6, 6, 24, 2.5), bar(4, 13, 40, 2, ACCENT), bar(6, 20, 24, 2.5)],
  signature: [h('path', { key: 'p', d: 'M7 17c4-12 9-14 8-7s-5 10-2 9 5-8 7-7-1 6 2 5 3-4 6-4 3 3 7 1', fill: 'none', stroke: ACCENT, strokeWidth: 2, strokeLinecap: 'round' }), bar(6, 23, 36, 1.5)],
  space: [bar(6, 3, 36, 2.5), bar(6, 22.5, 36, 2.5), h('path', { key: 'p', d: 'M24 8v12M21 11l3-3 3 3M21 17l3 3 3-3', fill: 'none', stroke: ACCENT, strokeWidth: 1.5 })],
};
// The trash buttons look like the one in Bulwark's editor.
const STYLES = `.hc-danger{display:flex}
.hc-danger button:not(:disabled):hover{color:var(--color-destructive,#dc2626)!important;background:color-mix(in srgb,var(--color-destructive,#dc2626) 10%,transparent)!important}
.hc-send{position:relative;display:inline-flex;flex-shrink:0}
.hc-send>button:first-of-type{border-start-end-radius:0!important;border-end-end-radius:0!important;border-inline-end:1px solid color-mix(in srgb,var(--color-primary-foreground,#fff) 20%,transparent)!important}
.hc-send>button:last-of-type{border-start-start-radius:0!important;border-end-start-radius:0!important;padding-inline:8px!important}
.hc-times{position:absolute;z-index:20;top:calc(100% + 8px);inset-inline-end:0;width:344px;box-sizing:border-box;border:1px solid var(--color-border,#cbd5e1);border-radius:12px;background:var(--color-popover,#fff);color:var(--color-popover-foreground,inherit);box-shadow:0 20px 25px -5px rgb(0 0 0/.1),0 8px 10px -6px rgb(0 0 0/.1)}
.hc-send:has(.hc-narrow){position:static}
.hc-times.hc-narrow{top:auto;inset-inline:16px;width:auto;margin-top:48px}
.hc-times h2{margin:0;padding:10px 12px 4px;font-size:11px;line-height:16px;font-weight:600;letter-spacing:.05em;text-transform:uppercase;color:${LINES}}
.hc-time{display:flex;align-items:center;gap:8px;width:100%;padding:8px 10px;border:0;border-radius:8px;background:none;color:inherit;font:inherit;font-size:14px;line-height:20px;text-align:start;cursor:pointer}
.hc-time:hover{background:var(--color-muted,#f1f5f9)}
.hc-time:focus-visible{outline:2px solid ${ACCENT};outline-offset:-2px}
.hc-time svg,.hc-time span:last-child{flex-shrink:0;color:${LINES}}
.hc-time span:last-child{margin-inline-start:auto;font-size:12px}
.hc-tile{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;height:60px;min-width:78px;padding:6px 2px;border:1px solid var(--color-border,#cbd5e1);border-radius:8px;background:var(--color-card,transparent);color:inherit;font:500 12px/1.2 inherit;font-family:inherit;cursor:grab;user-select:none;transition:border-color .12s,background-color .12s,transform .12s}
.hc-tile:hover{border-color:${ACCENT};background:var(--color-muted,#f1f5f9);transform:translateY(-1px)}
.hc-tile:focus-visible{outline:2px solid ${ACCENT};outline-offset:2px}
.hc-people{position:absolute;z-index:20;top:calc(100% + 4px);inset-inline-start:0;min-width:100%;max-width:min(420px,80vw);box-sizing:border-box;margin:0;padding:4px;list-style:none;border:1px solid var(--color-border,#cbd5e1);border-radius:8px;background:var(--color-popover,#fff);color:var(--color-popover-foreground,inherit);box-shadow:0 8px 16px -4px rgb(0 0 0/.2)}
.hc-people li{padding:6px 10px;border-radius:6px;font-size:13px;line-height:18px;cursor:pointer;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.hc-people li:hover,.hc-people li[aria-selected=true]{background:var(--color-muted,#f1f5f9)}
.hc-people small{margin-inline-start:6px;font-size:12px;color:${LINES}}
@media (prefers-reduced-motion:reduce){.hc-tile{transition:none}.hc-tile:hover{transform:none}}`;

const pad = (n) => String(n).padStart(2, '0');
const dayOf = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

/** Send, and the times to send later, as in Bulwark's editor. */
function SendButtons({ busy, mobile, onSend, onSchedule }) {
  const [open, setOpen] = useState(false);
  const [day, setDay] = useState('');
  const [time, setTime] = useState('');
  const [error, setError] = useState('');
  const arrow = useRef(null);
  const panel = useRef(null);
  useEffect(() => void (open && panel.current.querySelector('button').focus()), [open]);
  const toggle = () => {
    const now = new Date();
    setDay(dayOf(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)));
    setTime('08:00');
    setError('');
    setOpen(!open);
  };
  const close = () => {
    setOpen(false);
    arrow.current?.focus();
  };
  const pick = (at) => {
    if (!(at > Date.now())) return setError(t('edit.future'));
    close();
    onSchedule(at);
  };
  return h('div', { className: 'hc-send', onKeyDown: (event) => open && event.key === 'Escape' && close() },
    h(Button, { icon: 'send', busy: busy === 'send' || busy === 'schedule', disabled: Boolean(busy), onClick: onSend }, t('edit.send')),
    h(Button, { ref: arrow, icon: 'chevron-down', title: t('edit.schedule'), 'aria-label': t('edit.schedule'), 'aria-haspopup': 'dialog', 'aria-expanded': open, disabled: Boolean(busy), onClick: toggle }),
    // Over the whole page: a click on the email's frame would not reach this document.
    open && h('div', { onClick: close, style: { position: 'fixed', inset: 0, zIndex: 19 } }),
    open && h('div', { ref: panel, role: 'dialog', 'aria-label': t('edit.schedule'), className: mobile ? 'hc-times hc-narrow' : 'hc-times' },
      h('h2', null, t('edit.schedule')),
      h('div', { style: { padding: 4 } }, scheduleTimes().map(({ key, date }) => h('button', { key, type: 'button', className: 'hc-time', onClick: () => pick(date) },
        h(Icon, { name: 'clock', size: 'sm' }),
        h('span', null, t(`edit.${key}`)),
        h('span', null, api.i18n.formatDate(date, { weekday: 'short', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: api.i18n.hour12 }))))),
      h('div', { style: { display: 'flex', flexDirection: 'column', gap: 8, padding: 10, borderTop: '1px solid var(--color-border, #cbd5e1)' } },
        h('div', { style: { display: 'flex', alignItems: 'flex-start', gap: 8 } },
          h('div', { style: { flex: 1, minWidth: 0 } }, h(DateField, { ariaLabel: t('edit.scheduleDate'), value: day, min: dayOf(new Date()), onChange: setDay })),
          h('div', { style: { width: 104 } }, h(TimeField, { ariaLabel: t('edit.scheduleTime'), value: time, onChange: setTime }))),
        h(Button, { size: 'sm', style: { width: '100%', height: 32, fontSize: 12 }, onClick: () => pick(new Date(`${day}T${time}`)) }, t('edit.schedule')),
        error && h('div', { role: 'alert', style: { fontSize: 12, color: 'var(--color-destructive, #dc2626)' } }, error))));
}

/** The blocks to add with a click, or to drag to their place. */
function Palette({ mobile, onAdd, onImage, onSignature, onDrag }) {
  const picker = useRef(null);
  const dragged = useRef(false);
  const spot = useRef(null);
  const use = (block, where) => {
    if (block === 'signature') return onSignature(where);
    if (block !== 'image') return onAdd(BLOCKS[block](t), where);
    spot.current = where;
    picker.current.click();
  };
  const grid = mobile ? { display: 'flex', overflowX: 'auto', gap: 6, flexShrink: 0 } : { display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 6 };
  return h('div', { style: { ...column, flexShrink: 0 } },
    h('div', { role: 'group', 'aria-label': t('block.add'), style: grid },
      // Without a signature there is nothing to add.
      Object.entries(DRAWINGS).filter(([block]) => block !== 'signature' || onSignature).map(([block, drawing]) => h('button', {
        key: block,
        type: 'button',
        className: 'hc-tile',
        onPointerDown: (event) => {
          dragged.current = false;
          onDrag(event, { label: t(`block.${block}`), onStart: () => { dragged.current = true; }, onDrop: (where) => use(block, where) });
        },
        // A drag also ends in a click.
        onClick: () => !dragged.current && use(block),
      }, h('svg', { viewBox: '0 0 48 28', width: 48, height: 28, 'aria-hidden': true }, drawing), t(`block.${block}`))),
      h('input', { ref: picker, type: 'file', accept: IMAGES, hidden: true, onChange: (event) => {
      const files = [...event.target.files];
      event.target.value = '';
      if (files.length > 0) onImage(files, spot.current);
      } })));
}

/** A labelled control of the format bar. */
const Item = ({ label, width, children }) => h('label', { style: { display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, whiteSpace: 'nowrap' } }, label, h('span', { style: { width } }, children));
const Note = ({ children, ...props }) => h('span', { ...props, style: { fontSize: 12, whiteSpace: 'nowrap', color: LINES } }, children);

/** Buttons that act on the selected text. They keep the focus, and with it the selection, in the email. */
const Group = ({ children }) => h('div', { onMouseDown: (event) => event.preventDefault(), style: { display: 'flex', gap: 2, paddingRight: 10, borderRight: '1px solid var(--color-border, #cbd5e1)' } }, children);

const colorItem = (label, value, onChange) =>
  h(Item, { label }, h('input', { type: 'color', value: value || '#ffffff', onChange: (event) => onChange(event.target.value), style: { display: 'block', width: 32, height: 28, padding: 3, border: '1px solid var(--color-border, #94a3b8)', borderRadius: 6, background: 'none', cursor: 'pointer' } }));

/** The format of the clicked part, in one row over the email. */
function FormatBar({ selection, visual, addFile, onLink }) {
  // Always there and of one height: if the email moved on a click, a double click would miss.
  const bar = (...children) => h('div', { role: 'toolbar', 'aria-label': t('edit.formatBar'), style: { display: 'flex', alignItems: 'center', gap: 10, height: 48, padding: '0 10px', flexShrink: 0, overflowX: 'auto', overflowY: 'hidden', border: '1px solid var(--color-border, #cbd5e1)', borderRadius: 8 } }, ...children);
  if (!selection) return bar(h(Note, null, t('edit.hint')));
  const { image, link, editable } = selection;
  const edit = visual.current;
  const replace = async ([file]) => {
    const added = await readImage(file);
    addFile(added);
    edit.setImage({ src: `cid:${added.contentId}`, shown: toDataUrl(added) });
  };
  const fonts = [...new Set([selection.font, ...FONTS])].filter(Boolean);
  const sizes = [...new Set([...SIZES, selection.size])].sort((a, b) => a - b);
  const family = (font) => `${/\s/.test(font) ? `'${font}'` : font}, ${/^(?:Georgia|Times New Roman)$/.test(font) ? 'serif' : font === 'Courier New' ? 'monospace' : 'sans-serif'}`;
  return bar(
    !image && h('div', { style: { width: 150, flexShrink: 0 } }, h(Select, { 'aria-label': t('edit.font'), value: selection.font, onChange: (font) => edit.setText('font-family', family(font)), options: fonts.map((font) => ({ value: font, label: font })) })),
    !image && h('div', { style: { width: 76, flexShrink: 0 } }, h(Select, { 'aria-label': t('edit.size'), value: String(selection.size), onChange: (size) => edit.setText('font-size', `${size}px`), options: sizes.map((size) => ({ value: String(size), label: String(size) })) })),
    editable && h(Group, null,
      ['bold', 'italic', 'underline'].map((name) => h(ToolbarButton, { key: name, icon: name, label: t(`edit.${name}`), compact: true, onClick: () => edit.format(name) })),
      h(ToolbarButton, { icon: 'link', label: t('edit.addLink'), compact: true, onClick: onLink })),
    h(Group, null, ['left', 'center', 'right'].map((align) => h(ToolbarButton, { key: align, icon: `align-${align}`, label: t(`edit.align.${align}`), compact: true, active: selection.align === align, onClick: () => edit.setText('text-align', align) }))),
    !image && colorItem(t('edit.color'), selection.color, (value) => edit.setColor('color', value)),
    colorItem(t('edit.background'), selection.background, (value) => edit.setColor('background-color', value)),
    image && h(Item, { label: t('edit.alt'), width: 220 }, h(Input, { value: image.alt, onChange: (event) => edit.setImage({ alt: event.target.value }) })),
    image && h(Item, { label: t('edit.width'), width: 80 }, h(Input, { inputMode: 'numeric', value: image.width, onChange: (event) => edit.setImage({ width: event.target.value.replace(/[^\d%]/g, '') || null }) })),
    image && h('div', { style: { flexShrink: 0 } }, h(FileButton, { accept: IMAGES, size: 'sm', icon: 'photo', onFiles: replace }, t('edit.replaceImage'))),
    link && h(LinkField, { link, onChange: edit.setLink }),
    !editable && !image && h(Note, null, t('edit.locked')));
}

const BAR = 36;

/** What is drawn over the email: the selected block with its buttons, and where a dragged one lands. */
function Overlay({ box, line, dragging, onBlock, onDrag }) {
  const above = box && box.top >= BAR + 4;
  return h('div', { style: { position: 'absolute', inset: 0, overflow: 'hidden', pointerEvents: 'none' } },
    box && h('div', { style: { position: 'absolute', left: box.left - 4, top: box.top - 4, width: box.width + 8, height: box.height + 8, border: '2px solid #2563eb', borderRadius: 4, opacity: dragging ? 0.4 : 1 } }),
    // Removing it during a drag would end the drag that started in it.
    box && h('div', {
      role: 'toolbar',
      'aria-label': t('block.tools'),
      onMouseDown: (event) => event.preventDefault(),
      style: { opacity: dragging ? 0 : 1, position: 'absolute', right: `max(4px, calc(100% - ${box.left + box.width + 4}px))`, top: above ? box.top - BAR - 4 : box.top + box.height + 6, display: 'flex', padding: 2, borderRadius: 8, background: 'var(--color-background, #fff)', border: '1px solid var(--color-border, #cbd5e1)', boxShadow: '0 2px 8px rgba(0,0,0,.2)', pointerEvents: 'auto' },
    },
      h('span', { onPointerDown: (event) => onDrag(event, { label: t('block.moving'), moving: true }), title: t('block.move'), style: { display: 'grid', placeItems: 'center', width: 24, cursor: 'grab', touchAction: 'none', color: LINES } },
        h('svg', { viewBox: '0 0 10 16', width: 10, height: 16, 'aria-hidden': true, fill: 'currentColor' }, [3, 8, 13].flatMap((y) => [2.5, 7.5].map((x) => h('circle', { key: `${x} ${y}`, cx: x, cy: y, r: 1.3 }))))),
      Object.entries({ up: 'arrow-up', down: 'arrow-down', copy: 'copy', remove: 'trash' }).map(([action, icon]) => h('span', { key: action, className: action === 'remove' ? 'hc-danger' : undefined }, h(ToolbarButton, { icon, label: t(`block.${action}`), compact: true, onClick: () => onBlock(action) })))),
    line && h('div', { 'data-drop-line': '', style: { position: 'absolute', left: line.left, top: line.top - 2, width: line.width, height: 4, borderRadius: 2, background: '#2563eb', boxShadow: '0 0 0 2px #fff' } }));
}

// An address that cannot be used stays as it was typed, so nothing is lost.
const textOf = ({ name, address, valid }) => (valid ? writePeople([{ name, address }]) : [name, address].filter(Boolean).join(' '));

/**
 * A field of recipients: each complete one becomes a chip. `value` is always
 * the whole text. `contacts` resolves to the people to suggest.
 */
function People({ label, value, onChange, contacts }) {
  const [known, setKnown] = useState([]);
  // The suggestion the arrows are on. None at first: Enter must take what was typed.
  const [active, setActive] = useState(-1);
  const [open, setOpen] = useState(false);
  const list = useId();
  const [people, setPeople] = useState(() => splitPeople(value));
  const [typed, setTyped] = useState('');
  const put = (next, text) => {
    setPeople(next);
    setTyped(text);
    onChange([...next.map(textOf), text.trim()].filter(Boolean).join(', '));
  };
  const matches = suggest(known, typed, people);
  const found = open ? matches : [];
  const close = () => {
    setOpen(false);
    setActive(-1);
  };
  const add = () => {
    close();
    if (typed.trim()) put([...people, ...splitPeople(typed)], '');
  };
  const pick = (person) => {
    close();
    put([...people, { ...person, valid: true }], '');
  };
  const type = (text) => {
    setOpen(true);
    setActive(-1);
    const complete = /[,;]\s*$/.test(text) ? splitPeople(text.replace(/[,;]\s*$/, '')) : [];
    // "Doe, John" is still a name: only complete addresses are taken.
    if (complete.length > 0 && complete.every(({ valid }) => valid)) put([...people, ...complete], '');
    else put(people, text);
  };
  const keys = (event) => {
    if (event.nativeEvent.isComposing) return;
    if (matches.length > 0 && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      event.preventDefault();
      setOpen(true);
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setActive(active < 0 && step < 0 ? matches.length - 1 : (active + step + matches.length) % matches.length);
    } else if (event.key === 'Escape' && found.length > 0) {
      event.preventDefault();
      close();
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (found[active]) pick(found[active]);
      else add();
    } else if (event.key === 'Backspace' && !typed && people.length > 0) {
      event.preventDefault();
      put(people.slice(0, -1), textOf(people.at(-1)));
    }
  };
  return h('div', { style: labelled }, label,
    h('div', { style: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 4, minWidth: 0 } },
      people.map((person, i) => {
        const name = person.name || person.address;
        return h(Chip, {
          key: i,
          label: person.valid ? name : textOf(person),
          icon: person.valid ? undefined : 'alert-triangle',
          title: person.valid ? textOf(person) : t('edit.badAddress'),
          removeLabel: t('edit.remove', { name }),
          onRemove: () => put(people.filter((each) => each !== person), typed),
        });
      }),
      h('div', { style: { position: 'relative', flex: '1 1 140px', minWidth: 0 } },
        h(Input, { 'aria-label': label, role: 'combobox', autoComplete: 'off', 'aria-autocomplete': 'list', 'aria-expanded': found.length > 0, 'aria-controls': list, 'aria-activedescendant': found[active] ? `${list}-${active}` : undefined, value: typed, onFocus: () => contacts().then(setKnown), onChange: (event) => type(event.target.value), onKeyDown: keys, onBlur: add }),
        // Kept focus: leaving the field would first add what is typed.
        found.length > 0 && h('ul', { id: list, role: 'listbox', 'aria-label': t('edit.contacts'), className: 'hc-people', onMouseDown: (event) => event.preventDefault() },
          found.map((person, i) => h('li', { key: person.address, id: `${list}-${i}`, role: 'option', 'aria-selected': i === active, onClick: () => pick(person) }, person.name || person.address, person.name && h('small', null, person.address)))))));
}

const counted = (label, n) => (n > 0 ? `${label} (${n})` : label);

/** The read receipt and priority of Bulwark's editor. A plugin's send cannot ask for the others. */
function Options({ doc, change }) {
  const on = (doc.receipt ? 1 : 0) + (doc.priority === 'normal' ? 0 : 1);
  return h(Menu, {
    icon: 'adjustments-horizontal',
    label: t('edit.options'),
    text: counted(t('edit.options'), on),
    align: 'start',
    items: [
      { id: 'receipt', kind: 'check', label: t('edit.receipt'), hint: t('edit.receiptHint'), checked: Boolean(doc.receipt), onSelect: () => change({ receipt: !doc.receipt }) },
      { kind: 'separator' },
      { kind: 'header', label: t('edit.priority') },
      ...['high', 'normal', 'low'].map((priority) => ({ id: priority, kind: 'radio', label: t(`edit.priority.${priority}`), checked: doc.priority === priority, onSelect: () => change({ priority }) })),
    ],
  });
}

function Tags({ doc, change, tags }) {
  const chosen = (id) => doc.keywords.includes(TAG + id);
  const toggle = (id) => change({ keywords: chosen(id) ? doc.keywords.filter((each) => each !== TAG + id) : [...doc.keywords, TAG + id] });
  return h(Menu, {
    icon: 'tag',
    label: t('edit.tags'),
    text: counted(t('edit.tags'), doc.keywords.filter((each) => each.startsWith(TAG)).length),
    align: 'start',
    items: tags.length > 0 ? tags.map(({ id, label }) => ({ kind: 'check', label, checked: chosen(id), onSelect: () => toggle(id) })) : [{ label: t('edit.noTags'), disabled: true }],
  });
}

function Problems({ html }) {
  const settled = useSettled(html, 400);
  const problems = useMemo(() => scan(settled).problems, [settled]);
  if (problems.length === 0) return null;
  const more = problems.length - SHOWN_PROBLEMS;
  return h(Alert, { tone: 'warning', icon: 'alert-triangle' },
    problems.slice(0, SHOWN_PROBLEMS).map(({ at, code, name }, i) => h('div', { key: i }, t(`edit.problem.${code}`, { line: lineOf(settled, at), name }))),
    more > 0 && h('div', null, t('edit.problem.more', { n: more })));
}

function DesignWarnings({ doc }) {
  const html = useSettled(doc.html, 400);
  const { missingImages, variables } = useMemo(() => forDisplay({ html, subject: doc.subject, attachments: doc.files }).warnings, [html, doc.subject, doc.files]);
  const unreachable = useMemo(() => unreachableImages(html), [html]);
  return [
    h(Warnings, { key: 'design', missingImages, variables, remoteImages: false }),
    hasEmptyLink(html) && h(Alert, { key: 'links', tone: 'warning', icon: 'alert-triangle' }, t('edit.emptyLink')),
    unreachable.length > 0 && h(Alert, { key: 'unreachable', tone: 'warning', icon: 'alert-triangle' }, t('edit.unreachable', { list: unreachable.slice(0, 5).join(', ') })),
  ];
}

const newKey = (me) => `${me}|new|`;
const draftKey = (me, { emailId, accountId }) => `${me}|draft|${accountId ?? ''}|${emailId}|`;

/** The email being edited, its undo history, and whether it is saved. */
function useDoc(first, me) {
  const [doc, setDoc] = useState(first.doc);
  const [dirty, setDirty] = useState(first.dirty);
  const now = useRef(doc);
  const saved = useRef(first.dirty ? null : doc);
  const history = useRef({ past: [], future: [], at: 0 });
  const keyFor = ({ draft, id }) => (draft ? draftKey(me, draft) : `${newKey(me)}${id}`);

  const put = (next) => {
    now.current = next;
    setDoc(next);
    setDirty(next !== saved.current);
  };
  const change = (patch) => put({ ...now.current, ...patch });
  const setHtml = (html, ownStep = false) => {
    const { past, at } = history.current;
    if (html === now.current.html) return;
    // Typing in one go is one step.
    if (ownStep || Date.now() - at > 800) {
      past.push(now.current.html);
      const most = Math.max(5, Math.min(200, Math.floor(20_000_000 / (html.length + 1))));
      if (past.length > most) past.shift();
    }
    history.current.at = ownStep ? 0 : Date.now();
    history.current.future = [];
    change({ html });
  };
  const step = (redo) => {
    const { past, future } = history.current;
    const [from, to] = redo ? [future, past] : [past, future];
    if (from.length === 0) return undefined;
    to.push(now.current.html);
    history.current.at = 0;
    const html = from.pop();
    change({ html });
    return html;
  };
  const markSaved = (before, draft) => {
    dropUnsaved(keyFor(before)).catch(() => {});
    const next = { ...now.current, draft };
    // Something may have been typed while it was being saved.
    if (now.current === before) saved.current = next;
    put(next);
  };

  // Closing the page gives no warning, so what is not saved is kept here.
  const keep = () => {
    if (!finished.current && now.current !== saved.current && now.current !== first.doc) keepUnsaved(keyFor(now.current), now.current).catch((error) => api.log.warn(`Could not keep unsaved changes: ${error?.message}`));
  };
  useEffect(() => {
    if (!dirty) return undefined;
    const timer = setTimeout(keep, 800);
    return () => clearTimeout(timer);
  }, [doc]);
  const finished = useRef(false);
  useEffect(() => () => keep(), []);
  const finish = () => {
    finished.current = true;
    dropUnsaved(keyFor(now.current)).catch(() => {});
  };
  return { doc, now, dirty, isSaved: () => now.current === saved.current && Boolean(now.current.draft), change, setHtml, step, markSaved, finish, canUndo: history.current.past.length > 0, canRedo: history.current.future.length > 0 };
}

function Editor({ first, me, identities, tags, mobile }) {
  const { doc, now, dirty, isSaved, change, setHtml, step, markSaved, finish, canUndo, canRedo } = useDoc(first, me);
  const [view, setView] = useState('visual');
  const [selection, setSelection] = useState(null);
  const [busy, setBusy] = useState('');
  const [ended, setEnded] = useState('');
  const [wide, setWide] = useState(false);
  const working = useRef(false);
  const code = useRef(null);
  const visual = useRef(null);
  const goTo = useRef(-1);
  const [drag, setDrag] = useState(null);
  const loading = useRef(null);
  // Read once, when a field of recipients is first used. Without them one can still type.
  const contacts = () => (loading.current ??= api.contacts.list().then(peopleOf).catch((error) => {
    api.log.warn(`Could not read the contacts: ${error?.message}`);
    loading.current = null;
    return [];
  }));
  const page = useRef(null);
  // What is typed after Send would not be in what is sent.
  useEffect(() => void page.current?.toggleAttribute('inert', Boolean(busy) && busy !== 'save'), [busy]);
  const empty = !doc.draft && !dirty;
  if (ended) return h(EmptyState, { icon: 'circle-check', title: ended });

  const save = async () => {
    const before = now.current;
    const draft = await saveDraft(api, before);
    if (draft) markSaved(before, draft);
    return draft;
  };
  const run = (name, action) => async () => {
    // A second click can arrive before the button is drawn as busy.
    if (working.current) return;
    working.current = true;
    setBusy(name);
    try {
      await action();
    } catch (error) {
      await api.toast.error(error.message);
    }
    working.current = false;
    setBusy('');
  };
  const saved = () => (isSaved() ? now.current.draft : save());
  const end = (title) => {
    finish();
    setEnded(title);
  };
  // Sends what the server saved, through the same steps as any other draft.
  const deliver = (send, done = t('send.sent')) => async () => {
    const draft = await saved();
    if (!draft) return;
    const raw = await api.email.getRaw(draft.emailId, draft.accountId);
    const outcome = await send(api, draft, { raw, message: await parseMessage(raw) });
    if (outcome === 'changed') await api.toast.warning(t('send.changed'));
    if (outcome === 'sent') end(done);
  };

  const preview = async () => {
    const draft = await saved();
    if (!draft) return;
    const choice = await askPreview(api, draft);
    if (choice === 'normal' && (await confirmNormalEditor(api))) await openNormally(api, draft);
    if (choice === 'sent') end(t('send.sent'));
  };
  const normal = async () => {
    if (empty) return writeNormally(api);
    if (!(await confirmNormalEditor(api))) return;
    const draft = await saved();
    if (draft) await openNormally(api, draft);
  };
  const schedule = (at) => run('schedule', deliver((...args) => sendAsIs(...args, at), t('send.scheduled', { date: at.toLocaleString(api.i18n.locale) })))();
  const discard = async () => {
    const { draft } = now.current;
    if (!(await api.ui.confirm({ title: t('edit.discardTitle'), message: t(draft ? 'edit.discardDraft' : 'edit.discardNew'), confirmLabel: t('edit.discardConfirm'), cancelLabel: t('normal.cancel') }))) return;
    if (draft && !(await moveToTrash(api, draft, draft.accountId))) await api.ui.alert({ title: t('edit.notDiscarded') });
    else end(t('edit.discarded'));
  };
  // Only one tab may keep the draft, or each would save its own version.
  const newTab = async () => {
    const draft = await saved();
    if (!draft) return;
    await openInTab(api, draft);
    await showInMail(api, draft);
  };
  const exit = async () => {
    const draft = await saved();
    if (draft) await showInMail(api, draft);
  };

  const addFile = (file) => change({ files: [...now.current.files, file] });
  const insertImage = async ([file]) => {
    const added = await readImage(file);
    addFile(added);
    const at = code.current?.state.selection.main.from ?? now.current.html.length;
    setHtml(`${now.current.html.slice(0, at)}<img src="cid:${added.contentId}" alt="" style="max-width:100%">${now.current.html.slice(at)}`);
  };
  // The frame is drawn again with the new code, and then shows the part at that place.
  const restructure = (result, problem) => {
    if (!result) return void api.toast.info(t(problem));
    goTo.current = result.at;
    setSelection(null);
    setHtml(result.html, true);
  };
  const add = (block, spot) => {
    if (spot) {
      const { html, at } = visual.current.spotIn(spot);
      return restructure(dropBlock(html, at, spot.where, block), 'block.unclear');
    }
    const { html, at } = visual.current.here();
    restructure(insertBlock(html, at, block), 'block.unclear');
  };
  /** Follows the pointer from a tile or a block to where it is dropped. Touch scrolls instead, and taps. */
  const startDrag = (event, { label, moving, onStart, onDrop }) => {
    if (event.button !== 0 || (event.pointerType === 'touch' && !moving)) return;
    const { currentTarget: from, pointerId, clientX, clientY } = event;
    let spot;
    // Keeps the moves coming while the pointer is over the email's frame.
    from.setPointerCapture(pointerId);
    const stop = new AbortController();
    const end = () => {
      stop.abort();
      setDrag(null);
    };
    const on = (target, type, handler) => target.addEventListener(type, handler, { signal: stop.signal });
    on(from, 'pointermove', ({ clientX: x, clientY: y }) => {
      if (spot === undefined) {
        if (Math.hypot(x - clientX, y - clientY) < 5) return;
        onStart?.();
      }
      spot = visual.current?.aim(x, y, moving) ?? null;
      setDrag({ x, y, label, spot });
    });
    on(from, 'pointerup', () => {
      end();
      if (!spot) return;
      if (!moving) return onDrop(spot);
      const { html, at, from: start } = visual.current.spotIn(spot, true);
      restructure(moveBlock(html, start, at, spot.where), 'block.cannot');
    });
    on(from, 'pointercancel', end);
    on(window, 'keydown', ({ key }) => key === 'Escape' && end());
  };
  const addImage = async ([file], spot) => {
    const added = await readImage(file);
    const width = await createImageBitmap(file).then((image) => Math.min(image.width, 552), () => undefined);
    addFile(added);
    add(imageBlock(added.contentId, width), spot);
  };
  const sender = identities.find(({ email }) => email.toLowerCase() === doc.from.address.toLowerCase());
  const addSignature = (spot) => {
    const signature = signatureBlock(sender);
    if (!signature) return void api.toast.warning(t('block.badSignature'));
    signature.files.forEach(addFile);
    add(signature.block, spot);
  };
  const changePart = (action) => {
    const { html, at } = visual.current.here();
    restructure(changeBlock(html, at, action), 'block.cannot');
  };
  const tidy = () => {
    const next = format(now.current.html);
    if (next === null) api.toast.warning(t('edit.formatErrors'));
    else if (next === now.current.html) api.toast.info(t('edit.formatNothing'));
    else setHtml(next, true);
  };
  const attach = async (files) => {
    const added = await Promise.all(files.map(readFile));
    change({ files: [...now.current.files, ...added] });
  };

  const field = (key, label, style) => h('label', { style: { ...labelled, ...style } }, label, h(Input, { value: doc[key], onChange: (event) => change({ [key]: event.target.value }) }));
  const senders = identities.map(({ email, name }) => ({ address: email, name: name ?? '' }));
  if (doc.from.address && !senders.some(({ address }) => address.toLowerCase() === doc.from.address.toLowerCase())) senders.unshift(doc.from);
  const views = ['visual', 'html', ...(mobile ? ['preview'] : []), 'text'];
  const box = (style, ...children) => h('div', { style: { flex: '1 1 0', minWidth: 0, minHeight: 320, border: '1px solid var(--color-border, #cbd5e1)', borderRadius: 6, overflow: 'hidden', ...style } }, ...children);
  const area = { width: '100%', height: '100%', resize: 'none', border: 0, borderRadius: 0, fontFamily: 'inherit', fontSize: 13 };

  return h('div', { ref: page, style: { ...column, position: 'relative', height: '100%', padding: 16, boxSizing: 'border-box', overflowY: 'auto' } },
    h('style', null, STYLES),
    h(Row, { justify: 'between' },
      h(Text, { tone: 'muted', size: 'sm' }, dirty ? t('edit.unsaved') : doc.draft ? t('edit.saved') : ''),
      h(Row, { justify: 'end' },
        h(ToolbarButton, { icon: wide ? 'arrows-minimize' : 'arrows-maximize', label: t(wide ? 'edit.narrow' : 'edit.wide'), compact: true, onClick: () => setWide(!wide) }),
        !empty && h(ToolbarButton, { icon: 'external-link', label: t('edit.newTab'), compact: true, disabled: Boolean(busy), onClick: run('newTab', newTab) }),
        !empty && h('span', { className: 'hc-danger' }, h(ToolbarButton, { icon: 'trash', label: t('edit.discardDraftButton'), compact: true, disabled: Boolean(busy), onClick: run('discard', discard) })),
        h(Button, { variant: 'ghost', busy: busy === 'normal', disabled: Boolean(busy), onClick: run('normal', normal) }, t('edit.normal')),
        !empty && h(Button, { variant: 'secondary', icon: 'eye', busy: busy === 'preview', disabled: Boolean(busy), onClick: run('preview', preview) }, t('edit.preview')),
        h(Button, { variant: 'secondary', busy: busy === 'save', disabled: Boolean(busy) || !dirty, onClick: run('save', save) }, t('edit.save')),
        h(Button, { variant: 'secondary', busy: busy === 'test', disabled: Boolean(busy), onClick: run('test', deliver(sendTest)) }, t('button.test')),
        h(SendButtons, { busy, mobile, onSend: run('send', deliver(sendAsIs)), onSchedule: schedule }),
        !empty && h(ToolbarButton, { icon: 'x', label: t('edit.exit'), compact: true, disabled: Boolean(busy), onClick: run('exit', exit) }))),
    !wide && h('div', { style: { display: 'grid', gridTemplateColumns: mobile ? 'minmax(0, 1fr)' : 'repeat(2, minmax(0, 1fr))', gap: '6px 16px' } },
      h('label', { style: labelled }, t('preview.from'),
        h(Select, { block: true, value: doc.from.address, onChange: (address) => change({ from: senders.find((each) => each.address === address) }), options: senders.map(({ name, address }) => ({ value: address, label: name ? `${name} <${address}>` : address })) })),
      ['to', 'cc', 'bcc'].map((key) => h(People, { key, contacts, label: t(`preview.${key}`), value: doc[key], onChange: (value) => value !== now.current[key] && change({ [key]: value }) })),
      field('subject', t('preview.subject'), { gridColumn: '1 / -1' })),
    !wide && h(Row, null,
      h(FileButton, { multiple: true, size: 'sm', icon: 'paperclip', onFiles: attach }, t('edit.attach')),
      h(Options, { doc, change }),
      h(Tags, { doc, change, tags }),
      doc.files.map((file, i) => !file.embedded && h(Chip, { key: i, icon: 'paperclip', label: file.filename || file.mimeType, removeLabel: t('edit.remove', { name: file.filename || file.mimeType }), onRemove: () => change({ files: doc.files.filter((each) => each !== file) }) }))),
    h(Row, { justify: 'between' },
      h(Segmented, { label: t('edit.view'), value: view, onChange: (next) => { setSelection(null); setView(next); }, options: views.map((value) => ({ value, label: t(`edit.${value}`) })) }),
      h(Row, null,
        view === 'html' && h(Button, { variant: 'secondary', size: 'sm', icon: 'indent-increase', onClick: tidy }, t('edit.format')),
        view === 'html' && h(FileButton, { accept: IMAGES, size: 'sm', icon: 'photo', onFiles: insertImage }, t('edit.insertImage')),
        h(FileButton, { accept: '.html,.htm,text/html', size: 'sm', icon: 'file-import', onFiles: async ([file]) => setHtml(readHtml(await file.arrayBuffer()).replace(/\r\n?/g, '\n'), true) }, t('edit.import')),
        h(ToolbarButton, { icon: 'arrow-back-up', label: t('edit.undo'), compact: true, disabled: !canUndo, onClick: () => step(false) }),
        h(ToolbarButton, { icon: 'arrow-forward-up', label: t('edit.redo'), compact: true, disabled: !canRedo, onClick: () => step(true) }))),
    h(DesignWarnings, { doc }),
    view === 'html' && h(Problems, { html: doc.html }),
    view === 'visual' && h(FormatBar, { selection, visual, addFile, onLink: () => restructure(visual.current.addLink(), 'edit.selectFirst') }),
    view === 'visual' && h('div', { style: { display: 'flex', flexDirection: mobile ? 'column' : 'row', gap: 12, flex: '1 1 0', minHeight: 320 } },
      h('div', { style: { flexShrink: 0, ...(mobile ? {} : { width: 184, overflowY: 'auto' }) } }, h(Palette, { mobile, onAdd: add, onImage: addImage, onSignature: hasSignature(sender) && addSignature, onDrag: startDrag })),
      box({}, h(Visual, { html: doc.html, files: doc.files, onChange: (next) => setHtml(next), onUndo: step, onSelect: setSelection, visual, goTo, drag, onBlock: changePart, onDrag: startDrag })),
      drag && h('div', { style: { position: 'fixed', left: drag.x + 12, top: drag.y + 12, zIndex: 50, padding: '6px 10px', borderRadius: 8, background: '#2563eb', color: '#fff', fontSize: 12, fontWeight: 500, pointerEvents: 'none', opacity: drag.spot ? 1 : 0.6 } }, drag.label)),
    view === 'html' && h('div', { style: { display: 'flex', gap: 12, flex: '1 1 0', minHeight: 320 } },
      box({}, h(Code, { view: code, label: t('edit.code'), t, value: doc.html, onChange: (next) => setHtml(next), onUndo: step })),
      !mobile && box({}, h(Preview, { html: doc.html, files: doc.files }))),
    view === 'preview' && box({}, h(Preview, { html: doc.html, files: doc.files })),
    view === 'text' && h(Row, { justify: 'between' }, h(Text, { size: 'sm', tone: 'muted' }, t(ownText(doc) ? 'edit.textOwn' : 'edit.textAuto')), ownText(doc) && h(Button, { size: 'sm', variant: 'secondary', onClick: () => change({ ownText: false }) }, t('edit.textReset'))),
    view === 'text' && box({}, h(Textarea, { 'aria-label': t('edit.text'), value: ownText(doc) ? doc.text : toText(doc.html, decode), onChange: (event) => change({ text: event.target.value, textFor: now.current.html, ownText: true }), style: area })));
}

/** `path` is the draft's id and account, after `copy` to make a new email from that message; empty for a blank one. */
export function EditorPage({ path, deviceType }) {
  const [state, setState] = useState({});
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let current = true;
    setState({});
    (async () => {
      const parts = (path ?? '').split('/');
      const copy = parts[0] === COPY && parts.length > 1;
      const [pathId, pathAccount] = copy ? parts.slice(1) : parts;
      const accountId = pathId && (pathAccount || (await accountOf(api, pathId)));
      const emailId = copy ? pathId : pathId && (await newestOf(api, pathId, accountId));
      const [identities, tags] = await Promise.all([api.user.getIdentities(), api.keywords.list().catch(() => [])]);
      const me = identities[0]?.email ?? '';
      const unsaved = await findUnsaved(copy ? newKey(me) + copyId(emailId) : emailId ? draftKey(me, { emailId, accountId }) : newKey(me)).catch(() => undefined);
      const open = () => (copy ? openCopy(api, { emailId, accountId }, identities) : emailId ? openDraft(api, { emailId, accountId }) : newDoc(identities[0]));
      return { identities, tags, me, copy, unsaved, open, doc: unsaved ? null : await open() };
    })().then((next) => current && setState(next), (error) => current && setState({ error }));
    return () => {
      current = false;
    };
  }, [path, attempt]);

  const { error, unsaved, doc, open } = state;
  if (error) return h(ErrorState, { title: t('edit.failed'), description: error.message, onRetry: () => setAttempt((n) => n + 1) });
  if (unsaved && !doc) {
    const discard = async () => {
      try {
        await dropUnsaved(unsaved.key);
        const fresh = await open();
        setState({ ...state, unsaved: null, doc: fresh });
      } catch (problem) {
        setState({ error: problem });
      }
    };
    return h(EmptyState, {
      icon: 'history',
      title: t('edit.restoreTitle', { date: new Date(unsaved.at).toLocaleString(api.i18n.locale) }),
      description: t('edit.restoreHelp'),
      actions: [h(Button, { key: 'discard', variant: 'secondary', onClick: discard }, t('edit.discard')), h(Button, { key: 'restore', onClick: () => setState({ ...state, doc: unsaved.doc }) }, t('edit.restore'))],
    });
  }
  if (!doc) return h(Loading, { label: t('preview.loading') });
  return h(Editor, { first: { doc, dirty: Boolean(unsaved) || state.copy }, me: state.me, identities: state.identities, tags: state.tags, mobile: deviceType === 'mobile' });
}
