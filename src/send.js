import { recipientsOf } from './lib/message.js';
import { prepareSend, prepareTest } from './lib/outgoing.js';

// What is known about a draft's sending, kept in the browser: only the state
// and the time. It outlives a closed tab, so a second send always asks first.
// shortcut: one small record per sent draft is never deleted; prune by date if storage ever fills up.
const keyOf = ({ emailId, accountId }) => `send:${accountId ?? ''}:${emailId}`;

const sameBytes = (a, b) => {
  const [x, y] = [new Uint8Array(a), new Uint8Array(b)];
  return x.length === y.length && x.every((byte, i) => byte === y[i]);
};

/** The same for the same draft, so Bulwark can recognize a repeated send. */
async function messageIdFor(raw, sender) {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', raw));
  const hex = Array.from(hash.subarray(0, 16), (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex}@${sender.split('@')[1]}`;
}

/** Resolves to whether the draft left its folder. */
async function moveToTrash(api, { emailId }, accountId) {
  try {
    const before = await api.email.get(emailId, accountId);
    for (const { id, role } of await api.mailboxes.list()) {
      if (role !== 'trash') continue;
      try {
        await api.email.move([emailId], id, accountId);
        break;
      } catch {
        // The trash of another account; the check below tells if none worked.
      }
    }
    const after = await api.email.get(emailId, accountId);
    return !after || String(after.mailboxIds) !== String(before.mailboxIds);
  } catch {
    return false;
  }
}

/** Tells the user why nothing was sent. */
async function stop(api, text) {
  await api.ui.alert({ title: api.i18n.t('send.notSent'), message: text });
  return 'stopped';
}

const identityOf = async (api, sender) => (await api.user.getIdentities()).find(({ email }) => email.toLowerCase() === sender.toLowerCase());

const noIdentity = (api, sender) => stop(api, api.i18n.t('send.noIdentity', { sender: sender || api.i18n.t('preview.none') }));

/**
 * Sends a copy marked [TEST] only to the draft's sender, after the user
 * confirms the address. The draft stays as it is, and Sent gets no copy.
 */
export async function sendTest(api, draft, { raw, message }) {
  const t = api.i18n.t;
  const sender = message.from?.address ?? '';
  try {
    const identity = await identityOf(api, sender);
    if (!identity) return noIdentity(api, sender);
    const to = identity.email;
    if (!(await api.ui.confirm({ title: t('test.title'), message: t('test.message', { to }), confirmLabel: t('test.confirm'), cancelLabel: t('normal.cancel') }))) return 'stopped';
    const current = await api.email.getRaw(draft.emailId, draft.accountId);
    if (!sameBytes(current, raw)) return 'changed';
    const bytes = prepareTest(current, { now: new Date(), messageId: `${crypto.randomUUID()}@${to.split('@')[1]}`, to });
    await api.jmap.submitRaw(bytes, identity.id, { envelopeRecipients: [to] });
    api.toast.success(t('test.sent', { to }));
    return 'tested';
  } catch (error) {
    if (error.code !== 'send_unconfirmed') return stop(api, error.message);
    await api.ui.alert({ title: t('test.unknownTitle'), message: t('test.unknown') });
    return 'stopped';
  }
}

/**
 * Sends the draft exactly as saved, after the user confirms. `raw` and
 * `message` are what the preview shows. Resolves to 'sent', 'changed' (the
 * draft is not the one shown), or 'stopped', once the user knows why.
 */
export async function sendAsIs(api, draft, { raw, message }) {
  const t = api.i18n.t;
  const { addresses, invalid } = recipientsOf(message);
  if (invalid.length > 0) return stop(api, t('send.invalid', { list: invalid.join(', ') }));
  if (addresses.length === 0) return stop(api, t('send.noRecipients'));

  const sender = message.from?.address ?? '';
  let identity;
  let earlier;
  try {
    identity = await identityOf(api, sender);
    earlier = await api.storage.get(keyOf(draft));
  } catch (error) {
    return stop(api, error.message);
  }
  if (!identity) return noIdentity(api, sender);

  const line = (key) => {
    const list = recipientsOf(message, [key]).addresses;
    return list.length > 0 && `${t(`preview.${key}`)} (${list.length}): ${list.join(', ')}`;
  };
  const confirmed = await api.ui.confirm({
    title: t(earlier ? 'send.againTitle' : 'send.title'),
    message: earlier ? t(earlier.state === 'sent' ? 'send.alreadySent' : 'send.maybeSent', { date: new Date(earlier.at).toLocaleString(api.i18n.locale) }) : undefined,
    items: [`${t('preview.from')}: ${sender}`, line('to'), line('cc'), line('bcc'), `${t('preview.subject')}: ${message.subject || t('preview.noSubject')}`].filter(Boolean),
    detail: t('send.noUndo'),
    confirmLabel: t(earlier ? 'send.again' : 'send.confirm'),
    cancelLabel: t('normal.cancel'),
  });
  if (!confirmed) return 'stopped';

  let bytes;
  try {
    // Read last, so nothing can change between the check and the send.
    const current = await api.email.getRaw(draft.emailId, draft.accountId);
    if (!sameBytes(current, raw)) return 'changed';
    bytes = prepareSend(current, { now: new Date(), messageId: await messageIdFor(current, sender) });
    await api.storage.set(keyOf(draft), { state: 'sending', at: Date.now() });
  } catch (error) {
    return stop(api, `${t('send.unreadable')} ${error.message}`);
  }

  let result;
  try {
    result = await api.jmap.sendRaw(bytes, identity.id, { envelopeRecipients: addresses });
  } catch (error) {
    if (error.code === 'send_unconfirmed') {
      await api.ui.alert({ title: t('send.unknownTitle'), message: t('send.unknown') });
      return 'stopped';
    }
    // Put back what was known before this attempt, which certainly failed.
    await (earlier ? api.storage.set(keyOf(draft), earlier) : api.storage.remove(keyOf(draft))).catch(() => {});
    return stop(api, error.message);
  }

  // From here the email is out: nothing below may say otherwise.
  await api.storage.set(keyOf(draft), { state: 'sent', at: Date.now() }).catch(() => {});
  if (await moveToTrash(api, draft, draft.accountId ?? result?.emailAccountId)) api.toast.success(t('send.sent'));
  else await api.ui.alert({ title: t('send.sent'), message: t('send.draftKept') });
  return 'sent';
}
