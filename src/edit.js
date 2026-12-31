import { buildMessage, isUsed, readOptions, readPeople, uneditable, writePeople } from './lib/build.js';
import { isAddress, parseMessage } from './lib/message.js';
import { escapeText, toText } from './lib/source.js';
import { accountOf } from './open.js';
import { carryRecord, moveToTrash } from './send.js';

export const BLANK = '<!DOCTYPE html>\n<html>\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width">\n</head>\n<body style="margin:0">\n<table role="presentation" width="600" align="center" cellpadding="0" cellspacing="0" style="max-width:100%">\n<tr>\n<td style="padding:24px;font-family:Arial,sans-serif;font-size:16px;line-height:1.5;color:#1f2937">\n<p style="margin:0 0 16px"><br></p>\n</td>\n</tr>\n</table>\n</body>\n</html>\n';
const MAX_BYTES = 25 * 1024 * 1024;

const lines = (text = '') => text.replace(/\r\n?/g, '\n');

/** Turns HTML entities into characters. */
export function decode(text) {
  if (!text.includes('&')) return text;
  // The "x" keeps the spaces at the start.
  return new DOMParser().parseFromString(`x${text.replace(/</g, '&lt;')}`, 'text/html').body.textContent.slice(1);
}

export const newDoc = (identity) => ({ from: { name: identity?.name ?? '', address: identity?.email ?? '' }, to: '', cc: '', bcc: '', subject: '', html: BLANK, text: '', textFor: '', ownText: false, files: [], receipt: false, priority: 'normal', keywords: [], draft: null, id: crypto.randomUUID() });

/** A plain text of the user's own serves only the design it was written for; any other gets a new one. */
export const ownText = (doc) => doc.ownText && doc.html === doc.textFor;

/** A saved draft, ready to edit. Throws when editing would break it. */
export async function openDraft(api, { emailId, accountId }, toCharacters = decode) {
  const [raw, email] = await Promise.all([api.email.getRaw(emailId, accountId), api.email.get(emailId, accountId)]);
  const problem = uneditable(raw);
  if (problem) throw new Error(api.i18n.t(problem));
  const message = await parseMessage(raw);
  const text = lines(message.text).trimEnd();
  // A plain text draft becomes its own design.
  const html = lines(message.html).trimEnd() ? lines(message.html) : text ? BLANK.replace('<br>', () => escapeText(text).replace(/\n/g, '<br>\n')) : BLANK;
  const [from] = [message.from ?? []].flat();
  return {
    from: { name: from?.name ?? '', address: from?.address ?? '' },
    to: writePeople(message.to),
    cc: writePeople(message.cc),
    bcc: writePeople(message.bcc),
    subject: message.subject ?? '',
    html,
    text,
    textFor: html,
    ownText: Boolean(text) && text !== toText(html, toCharacters),
    // An AMP version would still show the old design. Without it, mail programs show the HTML.
    files: message.attachments.filter(({ mimeType, disposition }) => mimeType !== 'text/x-amp-html' || disposition === 'attachment').map((file) => ({ filename: file.filename ?? '', mimeType: file.mimeType, method: file.method, charset: file.charset, contentId: file.contentId, content: file.content, embedded: isUsed(html, file) })),
    ...readOptions(message),
    // Tags, the star and the like.
    keywords: email?.keywords ?? [],
    draft: { emailId, accountId, raw },
  };
}

/** What unsaved changes to a copy are kept under, so a reload finds them. */
export const copyId = (emailId) => `copy-${emailId}|`;

/**
 * A new email with the content of another, which stays as it is. Its tags and
 * other headers belong to the original. Unless the user sent it, so do its
 * recipients.
 */
export async function openCopy(api, source, identities, toCharacters = decode) {
  const doc = await openDraft(api, source, toCharacters);
  const own = identities.some(({ email }) => email.toLowerCase() === doc.from.address.toLowerCase());
  const { from, to, cc, bcc } = own ? doc : newDoc(identities[0]);
  return { ...doc, from, to, cc, bcc, keywords: [], draft: null, id: copyId(source.emailId) };
}

const SAVED_AS = 'savedAs';

/** The page's address keeps the first id after a save, so a reload must find the newest. */
async function noteSaved(api, from, to) {
  try {
    await api.storage.set(SAVED_AS, [...((await api.storage.get(SAVED_AS)) ?? []), [from, to]].slice(-100));
  } catch {
    // Only a reload would show the older version.
  }
}

/** The id of the newest version of a draft that this editor replaced. */
export async function newestOf(api, emailId, accountId) {
  const saved = new Map((await api.storage.get(SAVED_AS)) ?? []);
  if (!saved.has(emailId)) return emailId;
  // The user may have taken the old version back out of the trash.
  const drafts = (await api.mailboxes.list()).filter(({ role }) => role === 'drafts').map(({ id }) => id);
  const inDrafts = async (id) => (await api.email.get(id, accountId).catch(() => null))?.mailboxIds?.some((each) => drafts.includes(each));
  for (let id = emailId, left = saved.size; id && left >= 0; id = saved.get(id), left -= 1) if (await inDrafts(id)) return id;
  return emailId;
}

/**
 * Saves as a new draft and only then moves the old one to the trash.
 * Resolves to the saved draft, or undefined once the user knows why not.
 */
export async function saveDraft(api, doc, toCharacters = decode) {
  const t = api.i18n.t;
  const stop = (message) => api.ui.alert({ title: t('edit.notSaved'), message }).then(() => undefined);
  const { address } = doc.from;
  if (!isAddress(address) || !/^[\x21-\x7e]+$/.test(address)) return stop(t('send.invalid', { list: address || t('preview.from') }));
  const people = {};
  for (const key of ['to', 'cc', 'bcc']) {
    const { people: list, invalid } = readPeople(doc[key]);
    if (invalid.length > 0) return stop(t('send.invalid', { list: invalid.join(', ') }));
    people[key] = list;
  }
  let raw;
  let emailId;
  try {
    // Images the design no longer uses stay out, but every attachment goes.
    const files = doc.files.filter((file) => !file.embedded || isUsed(doc.html, file));
    raw = buildMessage({ ...doc, ...people, files, original: doc.draft?.raw, text: ownText(doc) ? doc.text : toText(doc.html, toCharacters) });
    if (raw.length > MAX_BYTES) return stop(t('edit.tooLarge'));
    emailId = await api.jmap.importRaw(raw, ['drafts'], { keywords: { ...Object.fromEntries(doc.keywords.map((each) => [each, true])), $draft: true, $seen: true }, accountId: doc.draft?.accountId });
  } catch (error) {
    return stop(error.message);
  }
  // Moving it later needs the account.
  const saved = { emailId, accountId: doc.draft?.accountId ?? (await accountOf(api, emailId)), raw: raw.buffer };
  if (doc.draft && doc.draft.emailId !== emailId) {
    await carryRecord(api, doc.draft, saved);
    await noteSaved(api, doc.draft.emailId, emailId);
    if (!(await moveToTrash(api, doc.draft, doc.draft.accountId))) await api.toast.warning(t('edit.oldKept'));
  }
  return saved;
}
