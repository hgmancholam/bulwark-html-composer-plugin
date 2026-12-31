import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { createOpener, openNormally, writeNormally } from '../src/open.js';

const draft = (html, extra) => ({
  id: 'd1', subject: 'Offer', to: [{ name: 'Bob', email: 'bob@example.org' }],
  htmlBody: [{ partId: '1', type: 'text/html' }], bodyValues: { 1: { value: html } }, ...extra,
});
const DESIGN = '<table><tr><td>x</td></tr></table>';
const source = (html) => new TextEncoder().encode(`Subject: x\r\nContent-Type: text/html\r\n\r\n${html}`).buffer;
const compose = { mode: 'new', to: ['bob@example.org'], cc: [], subject: 'Offer', body: 'x' };

let api, stored, answer, opener;
beforeEach(() => {
  vi.useFakeTimers();
  stored = new Map();
  answer = async () => null;
  api = {
    i18n: { t: (key) => key },
    plugin: { settings: { autoPreview: true } },
    storage: { get: async (key) => stored.get(key) ?? null, set: async (key, value) => void stored.set(key, value), remove: async (key) => void stored.delete(key) },
    toast: { info: vi.fn(), error: vi.fn() },
    log: { warn: vi.fn() },
    email: { get: vi.fn(async () => ({ accountId: 'own' })), getRaw: vi.fn(async () => source(DESIGN)) },
    jmap: { importRaw: vi.fn(async () => 'copy') },
    ui: { openDialog: vi.fn((options) => answer(options)), confirm: vi.fn(async () => true), alert: vi.fn(async () => {}), setPages: vi.fn(), openPage: vi.fn(async () => true), openEmail: vi.fn() },
  };
  opener = createOpener(api);
});
afterEach(() => vi.useRealTimers());
const open = async (email = draft(DESIGN), options = compose) => {
  expect(await opener.onBeforeEditDraft(email)).toBeUndefined();
  return opener.onBeforeCompose(options);
};

test('a designed draft opens the preview and not the editor', async () => {
  expect(await open(draft(DESIGN, { sourceAccountId: 'a1' }))).toBe(false);
  expect(api.ui.openDialog.mock.calls[0][0].extraProps).toEqual({ emailId: 'd1', accountId: 'a1' });
});

test.each([
  ['a plain draft', draft('<p>Hello</p>'), compose],
  ['a text part', draft(DESIGN, { htmlBody: [{ partId: '1', type: 'text/plain' }] }), compose],
  ['a reply', draft(DESIGN), { ...compose, mode: 'reply' }],
  ['another subject', draft(DESIGN), { ...compose, subject: 'Other' }],
  ['other recipients', draft(DESIGN), { ...compose, to: [] }],
])('%s opens the editor', async (_, email, options) => {
  expect(await open(email, options)).toBeUndefined();
  expect(api.ui.openDialog).not.toHaveBeenCalled();
});

test('a new message after a draft opens the editor', async () => {
  await open();
  expect(await opener.onBeforeCompose(compose)).toBeUndefined();
  await opener.onBeforeEditDraft(draft(DESIGN));
  vi.advanceTimersByTime(11_000);
  expect(await opener.onBeforeCompose(compose)).toBeUndefined();
});

test('the setting turns it off', async () => {
  api.plugin.settings.autoPreview = false;
  expect(await open()).toBeUndefined();
});

test('the normal editor opens only after the warning is accepted', async () => {
  answer = async () => 'normal';
  expect(await open()).toBeUndefined();
  api.ui.confirm.mockResolvedValueOnce(false);
  expect(await open()).toBe(false);
});

test('stops holding the editor before Bulwark opens it by itself', async () => {
  let choose;
  answer = () => new Promise((resolve) => { choose = resolve; });
  const held = open();
  await vi.advanceTimersByTimeAsync(9 * 60_000);
  expect(await held).toBe(false);
  choose('normal');
  await vi.advanceTimersByTimeAsync(0);
  expect(api.ui.openEmail).toHaveBeenCalledWith({ id: 'd1', accountId: 'own' });
});

test('a phone gets a page', async () => {
  answer = async () => { throw Object.assign(new Error('tap first'), { code: 'user_action_required' }); };
  expect(await open(draft(DESIGN, { sourceAccountId: 'a1' }))).toBe(false);
  expect(api.ui.openPage).toHaveBeenCalledWith('preview', 'd1/a1');
});

test('any other failure reaches Bulwark, which opens its editor', async () => {
  answer = async () => { throw new Error('no dialog'); };
  await expect(open()).rejects.toThrow('no dialog');
});

test('openNormally lets one opening of that draft through', async () => {
  await openNormally(api, { emailId: 'd1' });
  expect(await open(draft(DESIGN, { id: 'd2' }))).toBe(false);
  expect(await open()).toBeUndefined();
  expect(await open()).toBe(false);
  await openNormally(api, { emailId: 'd1' });
  vi.advanceTimersByTime(3 * 60_000);
  expect(await open()).toBe(false);
});

test('the list action previews the message', async () => {
  answer = async () => 'normal';
  await opener.onAction({ surface: 'message-row-actions', actionId: 'preview', context: { emailId: 'd9' } });
  expect(api.ui.openEmail).toHaveBeenCalledWith({ id: 'd9', accountId: 'own' });
});

const save = (composerId = 'c1', draftId = 'd1') => opener.onBeforeDraftAutoSave({ composerId, draftId, htmlBody: 'changed' });

test('keeps the original once before an unchosen editor replaces it', async () => {
  expect(await save()).toBeUndefined();
  expect(await save('c1', 'd2')).toBeUndefined();
  expect(api.jmap.importRaw).toHaveBeenCalledTimes(1);
  const [raw, folders] = api.jmap.importRaw.mock.calls[0];
  expect(Buffer.from(raw)).toEqual(Buffer.from(source(DESIGN)));
  expect(folders).toEqual(['drafts']);
  expect(api.ui.alert).toHaveBeenCalledTimes(1);
});

test('does not replace the original when it cannot be copied, and tries again', async () => {
  api.jmap.importRaw.mockRejectedValueOnce(new Error('quota'));
  expect(await save()).toBe(false);
  expect(await save()).toBeUndefined();
  expect(api.jmap.importRaw).toHaveBeenCalledTimes(2);
});

test('makes no copy of new messages or ordinary drafts', async () => {
  await opener.onBeforeDraftAutoSave({ composerId: 'new' });
  await save('new', 'd1');
  api.email.getRaw.mockResolvedValueOnce(source('<p>Hello</p>'));
  await save('plain');
  api.plugin.settings.autoPreview = false;
  await save('off');
  expect(api.jmap.importRaw).not.toHaveBeenCalled();
});

test('makes no copy when the user chose the normal editor', async () => {
  answer = async () => 'normal';
  await open();
  await save('c1');
  answer = async () => null;
  await openNormally(api, { emailId: 'd2' });
  await open(draft(DESIGN, { id: 'd2' }));
  await save('c2', 'd2');
  expect(api.jmap.importRaw).not.toHaveBeenCalled();
});

test('a failed check does not block the save, and is repeated', async () => {
  api.email.getRaw.mockRejectedValueOnce(new Error('offline'));
  expect(await save()).toBeUndefined();
  expect(await save()).toBeUndefined();
  expect(api.jmap.importRaw).toHaveBeenCalledTimes(1);
});

test('a version saved by the editor is not copied when it is continued', async () => {
  await save('c1', 'd1');
  opener.onDraftAutoSave({ draftId: 'd2' });
  await save('c2', 'd2');
  expect(api.jmap.importRaw).toHaveBeenCalledTimes(1);
});

test('a shared draft without its account is looked up', async () => {
  api.email.get.mockResolvedValue({ accountId: 's1' });
  await open();
  expect(api.ui.openDialog.mock.calls[0][0].extraProps).toEqual({ emailId: 'd1', accountId: 's1' });
  await save();
  expect(api.email.getRaw).toHaveBeenCalledWith('d1', 's1');
  expect(api.jmap.importRaw.mock.calls[0][2].accountId).toBe('s1');
});

describe('new messages', () => {
  const blank = { mode: 'new', to: [], cc: [], subject: '', body: '' };
  beforeEach(() => {
    api.plugin.settings.newMessages = true;
    api.compose = { open: vi.fn(async () => {}) };
  });

  test('a blank one opens HTML Composer', async () => {
    expect(await opener.onBeforeCompose(blank)).toBe(false);
    expect(api.ui.openPage).toHaveBeenCalledWith('editor');
  });

  test.each([['a reply', { mode: 'reply' }], ['a recipient', { to: ['a@example.org'] }], ['a copy', { cc: ['a@example.org'] }], ['a subject', { subject: 'x' }], ['a body', { body: 'x' }]])('%s opens Bulwark\'s editor', async (_, more) => {
    expect(await opener.onBeforeCompose({ ...blank, ...more })).toBeUndefined();
    expect(api.ui.openPage).not.toHaveBeenCalled();
  });

  test('so do an empty reopened draft, the setting off, and a page that does not open', async () => {
    expect(await open(draft('', { to: [], subject: '' }), blank)).toBeUndefined();
    api.plugin.settings.newMessages = false;
    expect(await opener.onBeforeCompose(blank)).toBeUndefined();
    api.plugin.settings.newMessages = true;
    api.ui.openPage.mockResolvedValue(false);
    expect(await opener.onBeforeCompose(blank)).toBeUndefined();
  });

  test('the user can go to Bulwark\'s editor once', async () => {
    await writeNormally(api);
    expect(api.compose.open).toHaveBeenCalled();
    expect(await opener.onBeforeCompose(blank)).toBeUndefined();
    expect(await opener.onBeforeCompose(blank)).toBe(false);
  });
});

test('Edit in the preview and in the list opens the editor', async () => {
  answer = async () => 'edit';
  expect(await open()).toBe(false);
  await opener.onAction({ surface: 'message-row-actions', actionId: 'edit', context: { emailId: 'd2', accountId: 'a2' } });
  expect(api.ui.openPage.mock.calls).toEqual([['editor', 'd1/own'], ['editor', 'd2/a2']]);
  expect(api.ui.confirm).not.toHaveBeenCalled();
});

describe('from the traditional editor to the HTML editor', () => {
  const press = async () => {
    const done = opener.onAction({ surface: 'composer-toolbar-actions', actionId: 'html', context: { composerId: 'c1' } });
    await vi.advanceTimersByTimeAsync(20_000);
    await done;
  };
  const blank = { mode: 'new', to: [], cc: [], subject: '', body: '' };

  test('opens the draft of the save that was still running', async () => {
    await opener.onBeforeCompose(blank);
    const done = opener.onAction({ surface: 'composer-toolbar-actions', actionId: 'html', context: { composerId: 'c1' } });
    await vi.advanceTimersByTimeAsync(2000);
    await opener.onBeforeDraftAutoSave({ composerId: 'c1' });
    await vi.advanceTimersByTimeAsync(3000);
    expect(api.ui.openPage).not.toHaveBeenCalled();
    opener.onDraftAutoSave({ draftId: 'd5' });
    await vi.advanceTimersByTimeAsync(300);
    await done;
    expect(api.ui.openPage).toHaveBeenCalledExactlyOnceWith('editor', 'd5/own');
  });

  test('stays when the save fails', async () => {
    await opener.onBeforeCompose(blank);
    await opener.onBeforeDraftAutoSave({ composerId: 'c1' });
    await press();
    expect(api.ui.openPage).not.toHaveBeenCalled();
    expect(api.toast.error).toHaveBeenCalledWith('compose.notSaved');
  });

  test('a blank message opens a blank design, and an untouched reply stays', async () => {
    await opener.onBeforeCompose(blank);
    await press();
    expect(api.ui.openPage).toHaveBeenCalledExactlyOnceWith('editor');
    await opener.onBeforeCompose({ ...compose, mode: 'reply' });
    await press();
    expect(api.ui.openPage).toHaveBeenCalledTimes(1);
    expect(api.toast.info).toHaveBeenLastCalledWith('compose.writeFirst');
  });

  test('a reopened draft without changes opens itself', async () => {
    await open(draft('<p>Hello</p>'));
    await press();
    expect(api.ui.openPage).toHaveBeenCalledExactlyOnceWith('editor', 'd1/own');
  });
});

test('a sent design opens as a new email', async () => {
  await opener.onAction({ surface: 'message-row-actions', actionId: 'reuse', context: { emailId: 's1' } });
  expect(api.ui.openPage).toHaveBeenCalledWith('editor', 'copy/s1/own');
});

test('saves that do not name their composer are each checked', async () => {
  await opener.onBeforeDraftAutoSave({ draftId: 'd1' });
  await opener.onBeforeDraftAutoSave({ draftId: 'd2' });
  expect(api.jmap.importRaw).toHaveBeenCalledTimes(2);
});
