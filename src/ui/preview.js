import api from '@plugin-host';
import { Alert, Button, Chip, DetailList, DetailRow, DialogButtons, EmptyState, ErrorState, Loading, Row, Segmented, Text } from '@plugin-host/ui';
import { createElement as h, useEffect, useMemo, useRef, useState } from 'react';
import { forDisplay, previewDocument } from '../lib/display.js';
import { parseMessage } from '../lib/message.js';
import { confirmNormalEditor, editDraft, openNormally } from '../open.js';
import { sendAsIs, sendTest } from '../send.js';

const t = (key, vars) => api.i18n.t(key, vars);
const MOBILE_WIDTH = 360;

const people = (list) =>
  [list ?? []]
    .flat()
    .flatMap((entry) => entry.group ?? entry)
    .map(({ name, address }) => (name && address ? `${name} <${address}>` : address || name))
    .join(', ');

function useMessage(emailId, accountId) {
  const [state, setState] = useState({});
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let current = true;
    setState({});
    api.email
      .getRaw(emailId, accountId)
      .then(async (raw) => ({ raw, message: await parseMessage(raw) }))
      .then(
        ({ raw, message }) => current && setState({ raw, message, shown: forDisplay(message) }),
        (error) => current && setState({ error }),
      );
    return () => {
      current = false;
    };
  }, [emailId, accountId, attempt]);
  return { ...state, retry: () => setAttempt((n) => n + 1) };
}

export function Warnings({ missingImages, remoteImages, variables }) {
  const warn = (key, vars) => h(Alert, { key, tone: 'warning', icon: 'alert-triangle' }, t(key, vars));
  return [
    missingImages.length > 0 && warn('warn.missingImages', { list: missingImages.join(', ') }),
    remoteImages && warn('warn.remoteImages'),
    variables.length > 0 && warn('warn.variables', { list: variables.join(', ') }),
  ];
}

function Message({ message, shown }) {
  const [width, setWidth] = useState('desktop');
  const srcDoc = useMemo(() => previewDocument(shown.html), [shown.html]);
  const row = (key, value) => h(DetailRow, { label: t(key) }, value);
  return [
    h(DetailList, { key: 'details' },
      row('preview.from', people(message.from) || t('preview.none')),
      row('preview.to', people(message.to) || t('preview.none')),
      message.cc?.length > 0 && row('preview.cc', people(message.cc)),
      message.bcc?.length > 0 && row('preview.bcc', people(message.bcc)),
      row('preview.subject', message.subject || t('preview.noSubject')),
      shown.files.length > 0 &&
        row('preview.attachments', h(Row, null, shown.files.map((file, i) => h(Chip, { key: i, icon: 'paperclip', label: file.filename || file.mimeType }))))),
    h(Warnings, { key: 'warnings', ...shown.warnings }),
    message.html && h(Row, { key: 'width', justify: 'between' },
      h(Segmented, {
        label: t('preview.width'),
        value: width,
        onChange: setWidth,
        options: ['desktop', 'mobile'].map((value) => ({ value, label: t(`preview.${value}`) })),
      }),
      h(Text, { tone: 'muted', size: 'xs' }, t('preview.differs'))),
    message.html
      ? h('iframe', {
          key: 'email',
          title: t('preview.title'),
          sandbox: '',
          srcDoc,
          // The email keeps its own colors in the dark theme.
          style: { flex: '1 0 360px', width: width === 'mobile' ? MOBILE_WIDTH : '100%', maxWidth: '100%', alignSelf: 'center', border: 0, background: '#fff', colorScheme: 'light' },
        })
      : h(Text, { key: 'text', preLine: true }, message.text),
  ];
}

/** The loaded draft and its one send at a time. */
function useDraft(draft, onSent) {
  const loaded = useMessage(draft.emailId, draft.accountId);
  const sending = useRef(false);
  // Bulwark replaces the dialog's callbacks on every click and drops the old ones.
  const latestOnSent = useRef(onSent);
  latestOnSent.current = onSent;
  const [busy, setBusy] = useState(false);
  const run = async (action) => {
    // A second click can arrive before the button is drawn as busy.
    if (sending.current || !loaded.message) return;
    sending.current = true;
    setBusy(true);
    try {
      const outcome = await action(api, draft, loaded);
      if (outcome === 'sent') return latestOnSent.current();
      if (outcome === 'changed') {
        api.toast.warning(t('send.changed'));
        loaded.retry();
      }
    } catch (error) {
      api.toast.error(error.message);
    }
    sending.current = false;
    setBusy(false);
  };
  return { ...loaded, busy, send: () => run(sendAsIs), test: () => run(sendTest) };
}

function Preview({ message, shown, error, retry, children }) {
  let content = h(Loading, { label: t('preview.loading') });
  if (error) content = h(ErrorState, { title: t('preview.failed'), description: error.message, onRetry: retry });
  if (message) content = h(Message, { message, shown });
  return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 12, height: '100%', overflowY: 'auto' } }, content, children);
}

export function PreviewDialog({ emailId, accountId, onResult }) {
  const draft = useDraft({ emailId, accountId }, () => onResult('sent'));
  return h(Preview, draft,
    h(DialogButtons, {
      buttons: [
        { id: 'normal', label: t('button.normal'), variant: 'ghost', disabled: draft.busy },
        { id: 'edit', label: t('button.edit'), icon: 'pencil', variant: 'secondary', disabled: draft.busy || !draft.message },
        { id: 'test', label: t('button.test'), variant: 'secondary', disabled: draft.busy || !draft.message },
        { id: 'send', label: t('button.send'), icon: 'send', busy: draft.busy, disabled: !draft.message },
      ],
      onClick: (id) => (id === 'send' || id === 'test' ? draft[id]() : onResult(id)),
    }));
}

function DraftPage({ emailId, accountId }) {
  const [sent, setSent] = useState(false);
  const draft = useDraft({ emailId, accountId }, () => setSent(true));
  if (sent) return h(EmptyState, { icon: 'circle-check', title: t('send.sent') });
  const normal = async () => {
    if (await confirmNormalEditor(api)) await openNormally(api, { emailId, accountId });
  };
  // Actions on top: at the bottom Bulwark's messages would cover them.
  return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 12, height: '100%', padding: 16, boxSizing: 'border-box' } },
    h(Row, { justify: 'end' },
      h(Button, { variant: 'ghost', disabled: draft.busy, onClick: normal }, t('button.normal')),
      h(Button, { variant: 'secondary', disabled: draft.busy || !draft.message, onClick: () => editDraft(api, { emailId, accountId }) }, t('button.edit')),
      h(Button, { variant: 'secondary', disabled: draft.busy || !draft.message, onClick: draft.test }, t('button.test')),
      h(Button, { icon: 'send', busy: draft.busy, disabled: !draft.message, onClick: draft.send }, t('button.send'))),
    h('div', { style: { flex: 1, minHeight: 0 } }, h(Preview, draft)));
}

export function PreviewPage({ path }) {
  const [emailId, accountId] = (path ?? '').split('/');
  if (!emailId) return h(EmptyState, { icon: 'eye', title: t('preview.empty'), description: t('preview.emptyHelp') });
  return h(DraftPage, { key: path, emailId, accountId });
}
