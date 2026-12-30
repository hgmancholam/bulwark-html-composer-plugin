import { recipientsOf } from './lib/message.js';
import { checkHeaders, prepareSend, prepareTest } from './lib/outgoing.js';

// What is known about a draft's sending, kept in the browser: only the state
// and the time. It outlives a closed tab, so a second send always asks first.
// shortcut: one small record per sent draft is never deleted; prune by date if storage ever fills up.
const keyOf = ({ emailId, accountId }) => `send:${accountId ?? ''}:${emailId}`;

/** Keeps the warning about an earlier send when editing makes a new draft. */
export async function carryRecord(api, from, to) {
  try {
    const record = await api.storage.get(keyOf(from));
    if (record) await api.storage.set(keyOf(to), record);
  } catch {
    // Only a warning is lost; the draft is already saved.
  }
}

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

export const TAG = '$label:';

/** Puts the draft's tags on the copy in Sent. Resolves to false when it could not. */
async function copyTags(api, { emailId, accountId }, sent) {
  try {
    const tags = ((await api.email.get(emailId, accountId))?.keywords ?? []).filter((each) => each.startsWith(TAG));
    if (tags.length > 0) await api.email.updateKeywords(sent.emailId, Object.fromEntries(tags.map((each) => [each, true])), sent.emailAccountId);
    return true;
  } catch {
    return false;
  }
}

/** Resolves to whether the draft left its folder. */
export async function moveToTrash(api, draft, accountId) {
  if (await tryTrash(api, draft, accountId)) return true;
  // A tab just opened may not know its folders yet.
  await new Promise((resolve) => setTimeout(resolve, 1000));
  return tryTrash(api, draft, accountId);
}

async function tryTrash(api, { emailId }, accountId) {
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

/** The only address in From; several, or none, give undefined. */
function senderOf(message) {
  const { addresses, invalid } = recipientsOf(message, ['from']);
  return addresses.length === 1 && invalid.length === 0 ? addresses[0] : undefined;
}

// Bulwark cuts longer lines, and lines after the 100th, without saying so.
const MAX_LINE = 480;
const MAX_LINES = 100;

/** `Label (n): a, b, c` in as many lines as it takes to show every address. */
function addressLines(label, addresses) {
  if (addresses.length === 0) return [];
  const lines = [`${label} (${addresses.length}): ${addresses[0]}`];
  for (const address of addresses.slice(1)) {
    const last = lines.length - 1;
    if (lines[last].length + address.length + 2 > MAX_LINE) lines.push(address);
    else lines[last] += `, ${address}`;
  }
  return lines;
}

const noIdentity = (api, sender) => stop(api, api.i18n.t('send.noIdentity', { sender: sender || api.i18n.t('preview.none') }));

/**
 * Sends a copy marked [TEST] only to the draft's sender, after the user
 * confirms the address. The draft stays as it is, and Sent gets no copy.
 */
export async function sendTest(api, draft, { raw, message }) {
  const t = api.i18n.t;
  const sender = senderOf(message);
  if (!sender) return stop(api, t('send.oneSender'));
  try {
    checkHeaders(raw);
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
 * draft is not the one shown), or 'stopped', once the user knows why. `at` is
 * a later Date to send it.
 */
export async function sendAsIs(api, draft, { raw, message }, at) {
  const t = api.i18n.t;
  const { addresses, invalid } = recipientsOf(message);
  if (invalid.length > 0) return stop(api, t('send.invalid', { list: invalid.join(', ') }));
  if (addresses.length === 0) return stop(api, t('send.noRecipients'));

  const sender = senderOf(message);
  if (!sender) return stop(api, t('send.oneSender'));
  let identity;
  let earlier;
  try {
    checkHeaders(raw);
    identity = await identityOf(api, sender);
    earlier = await api.storage.get(keyOf(draft));
  } catch (error) {
    return stop(api, error.message);
  }
  if (!identity) return noIdentity(api, sender);

  const when = at?.toLocaleString(api.i18n.locale);
  const items = [
    ...(at ? [t('send.at', { date: when })] : []),
    `${t('preview.from')}: ${sender}`,
    ...['to', 'cc', 'bcc'].flatMap((key) => addressLines(t(`preview.${key}`), recipientsOf(message, [key]).addresses)),
    `${t('preview.subject')}: ${message.subject || t('preview.noSubject')}`,
  ];
  if (items.length > MAX_LINES || items.some((item, i) => item.length > 500 && i < items.length - 1)) return stop(api, t('send.tooMany'));

  let bytes;
  for (;;) {
    const confirmed = await api.ui.confirm({
      title: t(earlier ? 'send.againTitle' : at ? 'send.laterTitle' : 'send.title'),
      message: earlier ? t(earlier.state === 'sent' ? 'send.alreadySent' : 'send.maybeSent', { date: new Date(earlier.at).toLocaleString(api.i18n.locale) }) : undefined,
      items,
      detail: t(at ? 'send.undoLater' : 'send.noUndo'),
      confirmLabel: t(earlier ? 'send.again' : at ? 'send.later' : 'send.confirm'),
      cancelLabel: t('normal.cancel'),
    });
    if (!confirmed) return 'stopped';
    try {
      // Read last, so nothing can change between the check and the send.
      const current = await api.email.getRaw(draft.emailId, draft.accountId);
      if (!sameBytes(current, raw)) return 'changed';
      bytes = prepareSend(current, { now: at ?? new Date(), messageId: await messageIdFor(current, sender) });
      const latest = await api.storage.get(keyOf(draft));
      if (latest?.at !== earlier?.at || latest?.state !== earlier?.state) {
        // Another tab sent it while this confirmation was open: ask again.
        earlier = latest;
        continue;
      }
      await api.storage.set(keyOf(draft), { state: 'sending', at: Date.now() });
      break;
    } catch (error) {
      return stop(api, `${t('send.unreadable')} ${error.message}`);
    }
  }

  let result;
  try {
    result = await api.jmap.sendRaw(bytes, identity.id, { envelopeRecipients: addresses, ...(at && { delayedUntil: at.toISOString() }) });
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
  const tagged = await copyTags(api, draft, result);
  const moved = await moveToTrash(api, draft, draft.accountId ?? result?.emailAccountId);
  const refused = (result?.rejectedRecipients ?? []).map(({ email, smtpReply }) => (smtpReply ? `${email}: ${smtpReply}` : email));
  if (refused.length > 0) await api.ui.alert({ title: t('send.partly'), message: [t('send.refused'), ...refused].join('\n') });
  if (!moved) await api.ui.alert({ title: t('send.sent'), message: t('send.draftKept') });
  if (!tagged) api.toast.warning(t('send.tagsLost'));
  if (moved && refused.length === 0) api.toast.success(at ? t('send.scheduled', { date: when }) : t('send.sent'));
  return 'sent';
}
