import api from '@plugin-host';
import { Alert, Button, Chip, EmptyState, ErrorState, Field, FileButton, Input, Loading, Menu, Row, Segmented, Select, Text, Textarea, ToolbarButton } from '@plugin-host/ui';
import { createElement as h, useEffect, useMemo, useRef, useState } from 'react';
import { decode, newDoc, newestOf, openDraft, saveDraft } from '../edit.js';
import { forDisplay, previewDocument, toDataUrl } from '../lib/display.js';
import { splitPeople, writePeople } from '../lib/build.js';
import { parseMessage } from '../lib/message.js';
import { BLOCKS, changeBlock, imageBlock, insertBlock } from '../lib/blocks.js';
import { format } from '../lib/format.js';
import { lineOf, scan, toText, unreachableImages } from '../lib/source.js';
import { dropUnsaved, findUnsaved, keepUnsaved } from '../lib/unsaved.js';
import { createVisual, isSafeLink, VISUAL_FRAME } from '../lib/visual.js';
import { accountOf, askPreview, confirmNormalEditor, openInTab, openNormally, showInMail, writeNormally } from '../open.js';
import { moveToTrash, sendAsIs, sendTest, TAG } from '../send.js';
import { Code } from './code.js';
import { Warnings } from './preview.js';

const t = (key, vars) => api.i18n.t(key, vars);
const IMAGES = 'image/png,image/jpeg,image/gif,image/webp';
const SHOWN_PROBLEMS = 5;
const SIZES = [12, 14, 16, 18, 20, 24, 28, 32, 40];
const PALETTE = { title: 'heading', text: 'align-left', button: 'hand-click', list: 'list', columns: 'columns', table: 'table', divider: 'minus', space: 'arrows-vertical' };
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

/** The email where its texts can be typed in. No script can run in this frame. */
function Visual({ html, files, onChange, onUndo, onSelect, visual, goTo }) {
  const shown = useRef(html);
  const frame = useRef(null);
  const scroll = useRef(0);
  const [round, setRound] = useState(0);
  const latest = useRef({});
  latest.current = { onChange, onUndo };
  useEffect(() => {
    // Changed from outside, by undo or by an import: show it again.
    if (shown.current === html) return;
    shown.current = html;
    scroll.current = frame.current?.contentWindow?.scrollY ?? 0;
    onSelect(null);
    setRound((n) => n + 1);
  }, [html]);
  const load = () => {
    const doc = frame.current.contentDocument;
    // Never without the policy that blocks scripts and outside content.
    if (!doc?.querySelector('meta[http-equiv="Content-Security-Policy"]')) return;
    visual.current = createVisual(doc, html, {
      files,
      onSelect,
      onUndo: (redo) => latest.current.onUndo(redo),
      onChange: (next) => {
        shown.current = next;
        latest.current.onChange(next);
      },
    });
    doc.defaultView.scrollTo(0, scroll.current);
    if (goTo.current >= 0) visual.current.selectAt(goTo.current);
    goTo.current = -1;
  };
  return h('iframe', { key: round, ref: frame, title: t('edit.visual'), sandbox: 'allow-same-origin', srcDoc: VISUAL_FRAME, onLoad: load, style: { width: '100%', height: '100%', border: 0, background: '#fff', colorScheme: 'light' } });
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
  return h('div', { style: { flex: '1 1 260px' } },
    h(Field, { label: t('edit.link'), error: invalid ? t('edit.linkInvalid') : undefined },
      h(Input, { value: href, onChange: (event) => setHref(event.target.value), onBlur: apply, onKeyDown: (event) => event.key === 'Enter' && apply() })),
    link.elsewhere && h(Text, { size: 'xs', tone: 'muted' }, t('edit.linkElsewhere')));
}

const colorField = (label, value, onChange) =>
  h('label', { style: { display: 'flex', alignItems: 'center', gap: 6, fontSize: 13 } }, label, h('input', { type: 'color', value: value || '#ffffff', onChange: (event) => onChange(event.target.value), style: { width: 32, height: 28, padding: 2, border: '1px solid #94a3b8', borderRadius: 4, background: 'none' } }));

/** The blocks to add with a click. */
function Palette({ mobile, onAdd, onImage }) {
  const grid = mobile ? { display: 'flex', overflowX: 'auto', gap: 6, flexShrink: 0 } : { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 };
  return h('div', { role: 'group', 'aria-label': t('block.add'), style: grid },
    Object.entries(PALETTE).map(([block, icon]) => h(Button, { key: block, variant: 'secondary', size: 'sm', icon, onClick: () => onAdd(BLOCKS[block](t)) }, t(`block.${block}`))),
    h(FileButton, { accept: IMAGES, size: 'sm', icon: 'photo', onFiles: onImage }, t('block.image')));
}

/** What can be changed in the clicked part of the design. */
function Selection({ selection, visual, addFile, onLink, onBlock }) {
  if (!selection) return h(Text, { size: 'sm', tone: 'muted' }, t('edit.hint'));
  const { image, link, editable } = selection;
  const edit = visual.current;
  const replace = async ([file]) => {
    const added = await readImage(file);
    addFile(added);
    edit.setImage({ src: `cid:${added.contentId}`, shown: toDataUrl(added) });
  };
  return h(Row, { gap: 3 },
    editable && ['bold', 'italic', 'underline'].map((name) =>
      // Keeps the focus, and with it the selected text, in the email.
      h('span', { key: name, onMouseDown: (event) => event.preventDefault() }, h(ToolbarButton, { icon: name, label: t(`edit.${name}`), compact: true, onClick: () => edit.format(name) }))),
    editable && h('span', { onMouseDown: (event) => event.preventDefault() }, h(ToolbarButton, { icon: 'link', label: t('edit.addLink'), compact: true, onClick: onLink })),
    ['left', 'center', 'right'].map((align) =>
      h('span', { key: align, onMouseDown: (event) => event.preventDefault() }, h(ToolbarButton, { icon: `align-${align}`, label: t(`edit.align.${align}`), compact: true, active: selection.align === align, onClick: () => edit.setText('text-align', align) }))),
    !image && h('label', { style: { display: 'flex', alignItems: 'center', gap: 6, fontSize: 13 } }, t('edit.size'),
      h(Select, { value: String(selection.size), onChange: (size) => edit.setText('font-size', `${size}px`), options: [...new Set([...SIZES, selection.size])].sort((a, b) => a - b).map((size) => ({ value: String(size), label: String(size) })) })),
    !image && colorField(t('edit.color'), selection.color, (value) => edit.setColor('color', value)),
    colorField(t('edit.background'), selection.background, (value) => edit.setColor('background-color', value)),
    link && h(LinkField, { link, onChange: edit.setLink }),
    image && h('div', { style: { flex: '1 1 200px' } }, h(Field, { label: t('edit.alt') }, h(Input, { value: image.alt, onChange: (event) => edit.setImage({ alt: event.target.value }) }))),
    image && h('div', { style: { width: 110 } }, h(Field, { label: t('edit.width') }, h(Input, { inputMode: 'numeric', value: image.width, onChange: (event) => edit.setImage({ width: event.target.value.replace(/[^\d%]/g, '') || null }) }))),
    image && h(FileButton, { accept: IMAGES, icon: 'photo', onFiles: replace }, t('edit.replaceImage')),
    !editable && !image && h(Text, { size: 'sm', tone: 'muted' }, t('edit.locked')),
    h('div', { style: { display: 'flex', flexBasis: '100%' } }, Object.entries({ up: 'arrow-up', down: 'arrow-down', copy: 'copy', remove: 'trash' }).map(([action, icon]) => h(ToolbarButton, { key: action, icon, label: t(`block.${action}`), compact: true, onClick: () => onBlock(action) }))));
}

// An address that cannot be used stays as it was typed, so nothing is lost.
const textOf = ({ name, address, valid }) => (valid ? writePeople([{ name, address }]) : [name, address].filter(Boolean).join(' '));

/** A field of recipients: each complete one becomes a chip. `value` is always the whole text. */
function People({ label, value, onChange }) {
  const [people, setPeople] = useState(() => splitPeople(value));
  const [typed, setTyped] = useState('');
  const put = (next, text) => {
    setPeople(next);
    setTyped(text);
    onChange([...next.map(textOf), text.trim()].filter(Boolean).join(', '));
  };
  const add = () => typed.trim() && put([...people, ...splitPeople(typed)], '');
  const type = (text) => {
    const found = /[,;]\s*$/.test(text) ? splitPeople(text.replace(/[,;]\s*$/, '')) : [];
    // "Doe, John" is still a name: only complete addresses are taken.
    if (found.length > 0 && found.every(({ valid }) => valid)) put([...people, ...found], '');
    else put(people, text);
  };
  const keys = (event) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      add();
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
      h('div', { style: { flex: '1 1 140px', minWidth: 0 } }, h(Input, { 'aria-label': label, value: typed, onChange: (event) => type(event.target.value), onKeyDown: keys, onBlur: add }))));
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
    /href="https:\/\/"/.test(html) && h(Alert, { key: 'links', tone: 'warning', icon: 'alert-triangle' }, t('edit.emptyLink')),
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
    if (from.length === 0) return;
    to.push(now.current.html);
    history.current.at = 0;
    change({ html: from.pop() });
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
  const [later, setLater] = useState(null);
  const working = useRef(false);
  const code = useRef(null);
  const visual = useRef(null);
  const goTo = useRef(-1);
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
  const schedule = async () => {
    const at = new Date(later);
    if (!(at > Date.now())) return api.toast.error(t('edit.future'));
    await deliver((...args) => sendAsIs(...args, at), t('send.scheduled', { date: at.toLocaleString(api.i18n.locale) }))();
  };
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
  const add = (block) => {
    const { html, at } = visual.current.here();
    restructure(insertBlock(html, at, block), 'block.unclear');
  };
  const addImage = async ([file]) => {
    const added = await readImage(file);
    const width = await createImageBitmap(file).then((image) => Math.min(image.width, 552), () => undefined);
    addFile(added);
    add(imageBlock(added.contentId, width));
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

  return h('div', { ref: page, style: { ...column, height: '100%', padding: 16, boxSizing: 'border-box', overflowY: 'auto' } },
    h(Row, { justify: 'between' },
      h(Text, { tone: 'muted', size: 'sm' }, dirty ? t('edit.unsaved') : doc.draft ? t('edit.saved') : ''),
      h(Row, { justify: 'end' },
        h(ToolbarButton, { icon: wide ? 'arrows-minimize' : 'arrows-maximize', label: t(wide ? 'edit.narrow' : 'edit.wide'), compact: true, onClick: () => setWide(!wide) }),
        !empty && h(ToolbarButton, { icon: 'external-link', label: t('edit.newTab'), compact: true, disabled: Boolean(busy), onClick: run('newTab', newTab) }),
        !empty && h(ToolbarButton, { icon: 'trash', label: t('edit.discardDraftButton'), compact: true, disabled: Boolean(busy), onClick: run('discard', discard) }),
        h(Button, { variant: 'ghost', busy: busy === 'normal', disabled: Boolean(busy), onClick: run('normal', normal) }, t('edit.normal')),
        !empty && h(Button, { variant: 'secondary', icon: 'eye', busy: busy === 'preview', disabled: Boolean(busy), onClick: run('preview', preview) }, t('edit.preview')),
        h(Button, { variant: 'secondary', busy: busy === 'save', disabled: Boolean(busy) || !dirty, onClick: run('save', save) }, t('edit.save')),
        h(Button, { variant: 'secondary', busy: busy === 'test', disabled: Boolean(busy), onClick: run('test', deliver(sendTest)) }, t('button.test')),
        h(Button, { icon: 'send', busy: busy === 'send', disabled: Boolean(busy), onClick: run('send', deliver(sendAsIs)) }, t('edit.send')),
        h(Menu, { icon: 'chevron-down', label: t('edit.sendMore'), variant: 'button', disabled: Boolean(busy), items: [{ icon: 'clock', label: t('edit.schedule'), onSelect: () => setLater('') }] }),
        !empty && h(ToolbarButton, { icon: 'x', label: t('edit.exit'), compact: true, disabled: Boolean(busy), onClick: run('exit', exit) }))),
    later !== null && h(Row, { justify: 'end' },
      h('label', { style: { display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 } }, t('edit.scheduleAt'), h(Input, { type: 'datetime-local', value: later, onChange: (event) => setLater(event.target.value) })),
      h(Button, { variant: 'ghost', onClick: () => setLater(null) }, t('normal.cancel')),
      h(Button, { icon: 'clock', busy: busy === 'schedule', disabled: Boolean(busy) || !later, onClick: run('schedule', schedule) }, t('send.later'))),
    !wide && h('div', { style: { display: 'grid', gridTemplateColumns: mobile ? 'minmax(0, 1fr)' : 'repeat(2, minmax(0, 1fr))', gap: '6px 16px' } },
      h('label', { style: labelled }, t('preview.from'),
        h(Select, { block: true, value: doc.from.address, onChange: (address) => change({ from: senders.find((each) => each.address === address) }), options: senders.map(({ name, address }) => ({ value: address, label: name ? `${name} <${address}>` : address })) })),
      ['to', 'cc', 'bcc'].map((key) => h(People, { key, label: t(`preview.${key}`), value: doc[key], onChange: (value) => value !== now.current[key] && change({ [key]: value }) })),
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
    doc.ownText && view !== 'text' && doc.html !== doc.textFor && h(Alert, { tone: 'warning', icon: 'alert-triangle' }, t('edit.textStale'), ' ', h(Button, { size: 'sm', variant: 'ghost', onClick: () => change({ ownText: false }) }, t('edit.textReset'))),
    view === 'html' && h(Problems, { html: doc.html }),
    view === 'visual' && h('div', { style: { display: 'flex', flexDirection: mobile ? 'column' : 'row', gap: 12, flex: '1 1 0', minHeight: 320 } },
      // A fixed size: if the email moved on a click, a double click would miss.
      h('div', { style: { ...column, flexShrink: 0, overflowY: 'auto', ...(mobile ? { height: 170 } : { width: 250 }) } },
        h(Palette, { mobile, onAdd: add, onImage: addImage }),
        h(Selection, { selection, visual, addFile, onBlock: changePart, onLink: () => restructure(visual.current.addLink(), 'edit.selectFirst') })),
      box({}, h(Visual, { html: doc.html, files: doc.files, onChange: (next) => setHtml(next), onUndo: step, onSelect: setSelection, visual, goTo }))),
    view === 'html' && h('div', { style: { display: 'flex', gap: 12, flex: '1 1 0', minHeight: 320 } },
      box({}, h(Code, { view: code, label: t('edit.code'), t, value: doc.html, onChange: (next) => setHtml(next), onUndo: step })),
      !mobile && box({}, h(Preview, { html: doc.html, files: doc.files }))),
    view === 'preview' && box({}, h(Preview, { html: doc.html, files: doc.files })),
    view === 'text' && h(Row, { justify: 'between' }, h(Text, { size: 'sm', tone: 'muted' }, t(doc.ownText ? 'edit.textOwn' : 'edit.textAuto')), doc.ownText && h(Button, { size: 'sm', variant: 'secondary', onClick: () => change({ ownText: false }) }, t('edit.textReset'))),
    view === 'text' && box({}, h(Textarea, { 'aria-label': t('edit.text'), value: doc.ownText ? doc.text : toText(doc.html, decode), onChange: (event) => change({ text: event.target.value, textFor: now.current.html, ownText: true }), style: area })));
}

/** `path` is the draft's id and account; empty for a new email. */
export function EditorPage({ path, deviceType }) {
  const [state, setState] = useState({});
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let current = true;
    setState({});
    (async () => {
      const [pathId, pathAccount] = (path ?? '').split('/');
      const accountId = pathId && (pathAccount || (await accountOf(api, pathId)));
      const emailId = pathId && (await newestOf(api, pathId, accountId));
      const [identities, tags] = await Promise.all([api.user.getIdentities(), api.keywords.list().catch(() => [])]);
      const me = identities[0]?.email ?? '';
      const unsaved = await findUnsaved(emailId ? draftKey(me, { emailId, accountId }) : newKey(me)).catch(() => undefined);
      const open = () => (emailId ? openDraft(api, { emailId, accountId }) : newDoc(identities[0]));
      return { identities, tags, me, unsaved, open, doc: unsaved ? null : await open() };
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
  return h(Editor, { first: { doc, dirty: Boolean(unsaved) }, me: state.me, identities: state.identities, tags: state.tags, mobile: deviceType === 'mobile' });
}
