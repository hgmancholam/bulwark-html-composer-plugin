import { hasDesign } from './lib/detect.js';
import { parseMessage } from './lib/message.js';
import { finishTrash } from './send.js';

export const PAGE = 'preview';
export const EDITOR = 'editor';
export const NORMAL_KEY = 'newNormally';
const ALLOWED_KEY = 'openNormally';
const ALLOWED_FOR = 2 * 60_000;
// Bulwark runs the two hooks one right after the other.
const DRAFT_FOR = 10_000;
// After 10 minutes Bulwark stops waiting and opens its editor under the preview.
const HOLD_FOR = 9 * 60_000;
// Bulwark's editor saves 2 seconds after the last change.
const SAVES_AFTER = 2500;
const SAVE_LIMIT = 15_000;
const wait = (time) => new Promise((resolve) => setTimeout(resolve, time));

const htmlOf = (email) =>
  (email.htmlBody ?? [])
    .filter((part) => part.type === 'text/html')
    .map((part) => email.bodyValues?.[part.partId]?.value ?? '')
    .join('');
const emailsOf = (list) => (list ?? []).map((entry) => entry.email).filter(Boolean).join();

/**
 * The account a draft is in. Ids repeat across accounts, and drafts from a
 * shared folder arrive without theirs.
 */
export async function accountOf(api, emailId) {
  try {
    return (await api.email.get(emailId))?.accountId;
  } catch {
    return undefined;
  }
}

export const pages = (t) => [{ id: EDITOR, title: t('edit.page'), icon: 'file-code' }];

export const editDraft = (api, { emailId, accountId }) => api.ui.openPage(EDITOR, [emailId, accountId].filter(Boolean).join('/'));

/** The start of the editor's path for a new email made from another. */
export const COPY = 'copy';

export const reuse = (api, { emailId, accountId }) => api.ui.openPage(EDITOR, [COPY, emailId, accountId].filter(Boolean).join('/'));

/** Opens Bulwark's editor for a new message, past `newMessages`. */
export async function writeNormally(api) {
  await api.storage.set(NORMAL_KEY, Date.now());
  await api.compose.open({});
}

/** Shows a saved draft's preview over the page. Resolves to the button chosen, or null. */
export const askPreview = (api, draft) => api.ui.openDialog({ title: api.i18n.t('preview.title'), slot: 'plugin-dialog', width: 960, fill: true, extraProps: { emailId: draft.emailId, accountId: draft.accountId } });

/** Plugins cannot close their page; showing the draft in the mail leaves it. */
export const showInMail = (api, { emailId, accountId }) => api.ui.openEmail({ id: emailId, ...(accountId && { accountId }) });

/** Opens the draft's editor in a new tab. Bulwark lets a plugin open tabs, not windows. */
export const openInTab = (api, { emailId, accountId }) => {
  const [base] = window.parent.location.pathname.split('/apps/');
  return api.ui.openExternalUrl(`${window.parent.location.origin}${base}/apps/html-composer/${EDITOR}/${[emailId, accountId].filter(Boolean).join('/')}`);
};

/** Asks before Bulwark's editor opens a designed draft. */
export function confirmNormalEditor(api) {
  const t = api.i18n.t;
  return api.ui.confirm({ title: t('normal.title'), message: t('normal.message'), confirmLabel: t('normal.confirm'), cancelLabel: t('normal.cancel') });
}

/**
 * Lets the draft's next opening through and shows the draft. Plugins cannot
 * open Bulwark's editor on a saved draft themselves.
 */
export async function openNormally(api, { emailId, accountId }) {
  await api.storage.set(ALLOWED_KEY, { emailId, at: Date.now() });
  await showInMail(api, { emailId, accountId });
  await api.toast.info(api.i18n.t('normal.again'));
}

export function createOpener(api) {
  let opened = null;
  let editedAt = 0;
  // Drafts the user chose to edit in Bulwark's editor or that it already saved,
  // and composers already checked.
  const accepted = new Set();
  const checked = new Set();
  // For moving a message to the HTML editor: what the last composer opened
  // with, the save now running, and the draft each composer saved last.
  let start = {};
  let saving = null;
  const saved = new Map();

  /** Continues in the HTML editor with what is in Bulwark's editor. */
  async function moveToHtml(composerId) {
    const t = api.i18n.t;
    api.toast.info(t('compose.moving'));
    await wait(SAVES_AFTER);
    for (let waited = 0; saving === composerId; waited += 250) {
      if (waited >= SAVE_LIMIT) return api.toast.error(t('compose.notSaved'));
      await wait(250);
    }
    const emailId = saved.get(composerId) ?? start.emailId;
    if (emailId) await editDraft(api, { emailId, accountId: await accountOf(api, emailId) });
    else if (start.blank) await api.ui.openPage(EDITOR);
    // An untouched reply or mail link has no draft, and would arrive empty.
    else await api.toast.info(t('compose.writeFirst'));
  }

  /** Resolves to true when the user chose Bulwark's editor. */
  async function showPreview(draft) {
    const { emailId, accountId } = draft;
    try {
      const choice = await askPreview(api, draft);
      if (choice === 'edit') await editDraft(api, draft);
      return choice === 'normal' && (await confirmNormalEditor(api));
    } catch (error) {
      if (error.code !== 'user_action_required') throw error;
      // On a phone a dialog needs a tap in the plugin first; a page does not.
      await api.ui.setPages([...pages(api.i18n.t), { id: PAGE, title: api.i18n.t('preview.title'), icon: 'eye' }]);
      if (!(await api.ui.openPage(PAGE, [emailId, accountId].filter(Boolean).join('/')))) throw new Error('The preview page did not open');
      return false;
    }
  }

  async function wasAllowed(emailId) {
    const allowed = await api.storage.get(ALLOWED_KEY);
    if (allowed?.emailId !== emailId) return false;
    await api.storage.remove(ALLOWED_KEY);
    return Date.now() - allowed.at < ALLOWED_FOR;
  }

  return {
    /** Not awaited: Bulwark waits for this hook before it keeps the folders. */
    onMailboxesRefresh() {
      finishTrash(api);
    },

    /** Notes a designed draft; this hook cannot stop the editor. */
    async onBeforeEditDraft(email) {
      opened = null;
      editedAt = Date.now();
      start = { emailId: email.id };
      if (!api.plugin.settings.autoPreview || !hasDesign(htmlOf(email))) return;
      if (await wasAllowed(email.id)) {
        accepted.add(email.id);
        return;
      }
      opened = { emailId: email.id, accountId: email.sourceAccountId ?? (await accountOf(api, email.id)), to: emailsOf(email.to), subject: email.subject ?? '', at: Date.now() };
    },

    /** Shows the preview instead of the editor for the draft just noted. */
    async onBeforeCompose({ mode, to, cc, subject, body }) {
      const draft = opened;
      const reopened = Date.now() - editedAt < DRAFT_FOR;
      opened = null;
      editedAt = 0;
      // Only a blank new message: reopened drafts and mailto: links also arrive as new.
      const blank = mode === 'new' && !reopened && !to?.length && !cc?.length && !subject && !body;
      if (!reopened || mode !== 'new') start = { blank };
      // Bulwark leaves the subject empty when the draft has its "no subject" text.
      const same = draft && mode === 'new' && Date.now() - draft.at < DRAFT_FOR && (to ?? []).join() === draft.to && (!subject || subject === draft.subject);
      if (!same) {
        if (!blank || !api.plugin.settings.newMessages) return;
        const normal = await api.storage.get(NORMAL_KEY);
        await api.storage.remove(NORMAL_KEY);
        if (Date.now() - normal < DRAFT_FOR || !(await api.ui.openPage(EDITOR))) return;
        return false;
      }
      const { emailId, accountId } = draft;
      let late = false;
      let timer;
      const choice = showPreview({ emailId, accountId }).then(async (normal) => {
        if (normal && late) await openNormally(api, { emailId, accountId });
        return normal;
      });
      const limit = new Promise((resolve) => {
        timer = setTimeout(() => {
          late = true;
          resolve(false);
        }, HOLD_FOR);
      });
      try {
        // If the preview fails, the error reaches Bulwark and its editor opens.
        if (!(await Promise.race([choice, limit]))) return false;
        accepted.add(emailId);
      } finally {
        clearTimeout(timer);
      }
    },

    /**
     * Keeps a copy of a designed draft that Bulwark's editor is about to
     * replace without the user having chosen that editor: it opened before
     * the plugin started, or came back after a reload.
     */
    async onBeforeDraftAutoSave({ composerId, draftId }) {
      saving = composerId;
      // Since Bulwark 1.26.4 a save may not say which composer it comes from.
      if (composerId && checked.has(composerId)) return;
      checked.add(composerId);
      if (!draftId || accepted.has(draftId) || !api.plugin.settings.autoPreview) return;
      let accountId;
      let raw;
      try {
        accountId = await accountOf(api, draftId);
        raw = await api.email.getRaw(draftId, accountId);
        if (!hasDesign((await parseMessage(raw)).html)) return;
      } catch (error) {
        // It may be an ordinary draft: skipping its saves could lose text.
        checked.delete(composerId);
        api.log.warn(`Could not check draft ${draftId}: ${error.message}`);
        return;
      }
      try {
        await api.jmap.importRaw(raw, ['drafts'], { keywords: { $draft: true, $seen: true }, accountId });
      } catch (error) {
        checked.delete(composerId);
        api.toast.error(api.i18n.t('copy.failed', { reason: error.message }));
        // Still "saving": a skipped save has not kept the text.
        return false;
      }
      // Not awaited: the save waits for this hook.
      api.ui.alert({ title: api.i18n.t('copy.title'), message: api.i18n.t('copy.message') }).catch(() => {});
    },

    /** What Bulwark's editor saved is not an original to keep. */
    onDraftAutoSave({ draftId }) {
      accepted.add(draftId);
      if (saving) saved.set(saving, draftId);
      saving = null;
    },

    async onAction({ surface, actionId, context }) {
      if (surface === 'composer-toolbar-actions') return moveToHtml(context.composerId);
      if (surface !== 'message-row-actions') return;
      const draft = { emailId: context.emailId, accountId: context.accountId ?? (await accountOf(api, context.emailId)) };
      if (actionId === 'edit') await editDraft(api, draft);
      else if (actionId === 'reuse') await reuse(api, draft);
      else if (await showPreview(draft)) await openNormally(api, draft);
    },
  };
}
