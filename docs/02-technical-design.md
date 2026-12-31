# Technical design

Version 0.2 · 2026-12-30

Based on the [plugin guide](https://github.com/bulwarkmail/plugins/blob/main/WRITING_PLUGINS.md) and on Bulwark's code (commit `ba85e49`), read on 2026-12-30. The main mechanisms were tested at runtime in [phase 0](03-plan-and-tests.md#phase-0-technical-validation), on Bulwark 1.26.3. Anything still marked *to be validated* was not.

## 1. How a Bulwark plugin works

- It is a ZIP with `manifest.json` and `index.js`.
- It runs in an isolated iframe and communicates with the webmail through `api`. All calls are asynchronous.
- It has no direct network access. Images can only come from `data:` or `blob:`.
- The interface is built with React and the `@plugin-host/ui` controls.
- Three failures in 60 seconds disable the plugin.

## 2. Components

| Component | Place in Bulwark | Function |
|---|---|---|
| Interceptor | `onBeforeEditDraft` and `onBeforeCompose` hooks | Replaces the editor with the preview |
| Preview | `plugin-dialog` | Shows the email and the actions |
| List action | `message-row-actions` | Opens the preview manually |
| Editor | `app-page` | Visual and HTML modes in a full page |
| MIME core | `src/lib/`, no interface | Reads the message, resolves `cid:` and prepares sending |

The dialog is at most 640 px high. That is why the editor goes in its own page.

## 3. Intercepting the opening of a draft

`onBeforeEditDraft` receives the draft, but can only transform it: **it cannot prevent the editor from opening** and has 5 seconds. In Bulwark's code (`components/mail/use-compose-entries.ts`), that hook is followed by `onBeforeCompose`, which can stop the opening if it returns `false`.

1. `onBeforeEditDraft` checks whether the draft has a design, records its `id` and returns `undefined`.
2. `onBeforeCompose`, if there is a recently recorded `id` and the subject and recipients match, clears the record and opens the preview. It waits for the user's choice: **Use the traditional editor** lets the editor open, and anything else returns `false`. It waits at most 9 minutes, because at 10 Bulwark opens its editor. On a phone it uses `api.ui.openPage` instead of a dialog, because a dialog there needs a click in the plugin first, and returns `false` at once.
3. In any other case, it lets the editor open.

From the phone page or the message list, a plugin cannot open Bulwark's editor on a saved draft. **Use the traditional editor** there shows the draft in the reader and lets its next opening through for 2 minutes. Only the draft's `id` and the time are stored for this.

**Limits**

- **Bulwark's editor can still open right after the page loads.** Until the plugin starts, about half a second after the list appears in the local test, its hooks do not exist. Bulwark's editor then opens the designed draft, and saves its own version over it after the first edit. `onBeforeDraftAutoSave` runs before every save, also the one on closing, so the plugin first stores the original in Drafts with `importRaw`, byte for byte, and tells the user. If the copy fails, it stops the save while typing, but Bulwark does not let a plugin stop the save on closing. A save made before the plugin starts is not covered either.
- Bulwark's Pro message tab (`components/pro/pro-email-view.tsx`) opens drafts without either hook. Only the copy made before saving protects them there.
- Each time the hook returns `false`, Bulwark shows "A plugin stopped this." The plugin cannot hide that message.

- Since 1.26.4 `composerId` is optional in `onBeforeDraftAutoSave`. A save without it is checked every time. That version also adds `onPrepareDraftSave`, which can stop a save on closing; the plugin does not use it yet.
- The order of the two hooks comes from the code, not from a documented contract. An update could change it.
- `hooks/use-saved-draft.ts`, which restores a draft after a reload, runs the first hook, but the second does not appear in that file. The normal editor would open there.
- **Fallback if it stops working:** the **Preview** action in the message list (FR-06), which does not depend on these hooks.

### New messages (FR-60)

With FR-33 on, the same `onBeforeCompose` hook replaces Bulwark's editor for blank new messages:

1. The hook receives `mode: 'new'`. Reopened drafts, "Edit as new" and `mailto:` links also arrive with that mode, so the plugin acts only if recipients, subject and body are all empty and `onBeforeEditDraft` has not just recorded a draft.
2. It calls `api.ui.openPage` to open the editor page and returns `false`. If the page does not open, it lets Bulwark's editor open.
3. To switch to Bulwark's editor (FR-61), the plugin calls `api.compose.open` and lets that one opening through.

The editor opens as a full page; it cannot be placed inside Bulwark's composer window.

Tested: `openPage` works from this hook. *To be validated:* the same when Bulwark composes in a separate window, and that `api.compose.open` can open an empty message.

## 4. Reading and showing the message

1. `api.email.getRaw(emailId)` returns the complete original message.
2. A MIME parser separates HTML, plain text, images and attachments. A proven library is used; we do not write our own.
3. `cid:` references are changed to `data:` **only in the copy that is shown**.
4. The copy is shown in an inner iframe with `sandbox=""` and `srcdoc`, without `allow-scripts` or `allow-same-origin`, and with its own CSP:
   `default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:`

Remote images do not load in the preview. FR-07 requires a warning about it, so that nobody thinks the email is broken.

Tested: the image shows and no script runs.

## 5. Sending without altering

| | A. `api.jmap.sendRaw` | B. `onTransformOutgoingEmail` |
|---|---|---|
| How it works | Sends the bytes of the original message | Bulwark sends from its editor and the plugin puts the original HTML back |
| Fidelity | High: preserves structure and headers | Uncertain: Bulwark rebuilds the message |
| Tier | **Privileged:** full access to the webmail | Normal, isolated |
| Installation | Administrator only | Administrator or user |
| Opens Bulwark's editor | No | Yes |

**Decision: option A.** It is the one that meets acceptance criteria 2 and 3. In exchange, the plugin runs in the webmail's own origin. Bulwark's guide asks that only audited code be installed this way and reserves that tier for encryption plugins. It was accepted with two conditions (see [decision D-1](03-plan-and-tests.md#5-decisions)).

**Steps for option A**

1. Take the recipients from To, Cc and Bcc for `envelopeRecipients`, and ask for confirmation. An invalid address, no recipients or a sender that is not one of the user's identities stops the send.
2. Once confirmed, read the original again and compare its bytes with those shown.
3. Change only the headers: remove `Bcc`, update `Date` and assign `Message-ID` if missing. The body is not touched, byte for byte.
4. Note the attempt in `api.storage`, then call `sendRaw`, which also saves the copy in Sent.
5. Once sending is confirmed, move the draft to the trash with `api.email.move`. Bulwark refuses to move until it has loaded its folders, which a page opened on its own (a new tab or a reload) never does. The draft is then noted in `api.storage` and moved once the user is back in the mail, or at once by another tab that is there. Discarding and saving over a draft work the same way.

**Double sending:** the button works once at a time. The noted attempt (draft `id`, state and time, no content) outlives a closed tab: if the send was not certainly refused, the next one warns that the draft was or may have been sent. If the draft has no `Message-ID`, the plugin derives it from its bytes, so Bulwark can recognize a repeated send.

**Test send (FR-17):** it is the same process with the subject, recipients and `Message-ID` changed in the copy that is sent. It goes to the draft's sender, which must be one of the user's identities; the confirmation shows the address. `envelopeRecipients` contains only that address. It uses `submitRaw`, which leaves no copy in Sent.

**Observed in phase 0**
- `sendRaw` does not modify the body, and it keeps our headers.
- It skips the administrator's send checks, the external recipient question, the disclaimer and the undo delay. It applies classification labels, and refuses the send if one is required. The installation guide must say so.
- When it is unknown whether the message went out, it throws an error with `code: 'send_unconfirmed'`. The plugin does not retry.
- It does not stop a second identical send, so the plugin needs its own lock.
- The identity is the one in `api.user.getIdentities()` whose `email` matches the sender. If none matches, sending is blocked with an explanation.

## 6. Saving drafts

`api.drafts.create` accepts HTML, but the guide states that Bulwark sanitizes the HTML that plugins supply. Tested: it drops `<head>`, `<style>`, the `<body>` tag and Outlook comments. Drafts are saved with `api.jmap.importRaw`, also in the privileged tier, which keeps every byte of the body and marks the draft as imported.

When saving changes, the new draft is created first and only then is the previous one removed.

## 7. Two-mode editor

**The HTML code is the single source.** Both modes read and modify the same text; there is no second copy to synchronize. This avoids the problem that gave rise to this project: an editor that converts the email to its own format and returns it different. That is why an editor like Tiptap, which discards what it does not recognize, is unsuitable.

**Our own editor (D-13).** Bulwark's upload check refuses Jodit and DOMPurify, so neither is used.

1. `scan` (`src/lib/source.js`) splits the source into tags, text and comments, and pairs each start tag with its end tag. It also finds the errors HTML mode shows.
2. Visual mode (`src/lib/visual.js`) shows a copy where each element carries the index of its tag. An element can be edited only if the browser read it exactly as the source says. The rest is locked, and is edited in HTML mode.
3. Each edit is written back over its own piece of the source: the text of a block, or one attribute of a tag. Text the user did not touch keeps its exact code, entities included.
4. HTML mode is a CodeMirror editor (`src/ui/code.js`) over the same source; the errors come from `scan`. **Format code** (`src/lib/format.js`) indents only where a space cannot show, and does nothing when the code has errors. Undo keeps versions of the source, so it works across modes. In Visual mode the older version is shown at once in the same document, with the cursor where the change was, so what is typed next is not lost.

**Visual mode security.** The frame uses `sandbox="allow-same-origin"` without `allow-scripts`: the plugin can reach into it, but nothing in it can run, in any browser. Its policy also blocks scripts and every outside resource, and it is set before the email is put in. Scripts, frames, forms' submissions, `<base>`, `<meta http-equiv>` and `on…` attributes are removed from the copy as a second lock; the source keeps them. Clicks never follow links. Tested in Chromium, Firefox and WebKit with hostile emails.

**Leaving the page.** Plugins cannot close their page. **Exit** saves and shows the draft in the mail, **Preview** saves and opens the preview dialog over the editor, and **Use the traditional editor** saves and shows the draft, whose next opening goes to Bulwark's editor. **Open in a new tab** saves, opens the editor there and leaves this one, so only one tab holds the draft. **Discard draft** asks first and moves it to the trash. **Expand** only hides the fields: in a real full screen, Bulwark's confirmations would stay behind. After a save the page's address still has the first id, so `savedAs` in `api.storage` leads a reload to the newest version.

**From Bulwark's editor.** The **HTML editor** button waits for Bulwark's own save (2 seconds after the last change) and opens that draft. If the save fails, the message stays where it is. An untouched reply has no draft yet, so the user is asked to change something first. In Bulwark's Pro layout the old tab may stay open and should be closed.

**Blocks (`src/lib/blocks.js`).** Visual mode has the format of the selected part in one row above the email, and a palette beside it: title, text, button, image, list, columns, table, line and space. A block goes below the selected part, or at the end, as a piece of source with inline styles. A block can also be dragged to its place: the plugin follows the pointer itself, because the email's frame runs no scripts, and draws the landing line over the frame, never in the email. The selected block has its own bar over it. Blocks can be moved, copied and deleted; a table row or list item only moves among its own; nothing else in the source changes. Code with unclosed tags is refused, and a block does not cross an Outlook comment. These are single elements, not templates (D-7).

**Contacts (`src/lib/contacts.js`).** The address book is read once, when a recipient field is first used, and stays in memory. Nothing is chosen by itself: Enter takes what was typed unless the arrows or a click picked a contact, so a similar name never replaces an address. Groups are not suggested.

**Signature (`src/lib/signature.js`).** It is a block like the others, added with a click, and it does not change by itself with the sender. Images stored as `data:` become `cid:` files; linked ones stay linked. A signature with unclosed tags is refused.

**Use design as new.** The page's path is `copy/<id>/<account>`. The copy has no draft until it is saved, so nothing can touch the sent email. If the sender is not one of the user's identities, the recipients are left out.

**Limits**

- **Schedule send** hands the time to `sendRaw` (`delayedUntil`). The mail server must allow it; if not, nothing is sent and the user is told.
- **Options** has the read receipt and the priority. Delivery notification and required TLS are not possible: `sendRaw` does not take them.
- A button's copy for Outlook, inside a conditional comment, is not shown. The editor warns when a changed link also appears there.
- Text directly beside a table in the same cell is locked.

**Saving** (`src/edit.js`, `src/lib/build.js`). The message is written again: the new HTML and plain text, the same files, and the original's other headers, such as `List-Unsubscribe`. An AMP version is left out, because it would still show the old design. Signed or encrypted messages, and those with another email inside, cannot be edited. Sending saves first and then follows section 5 with the bytes the server kept.

## 8. Permissions

| Permission | Purpose | Release |
|---|---|---|
| `email:read` | Read the draft | P1 |
| `email:blob-read` | Read the original message and its images | P1 |
| `email:send` | Use the opening hooks | P1 |
| `email:write` | Move the sent draft to the trash | P1 |
| `email:raw-send` | Send the original unchanged | P1, option A |
| `crypto:full` | Required by the privileged tier. The plugin does not use its encryption functions | P1, option A |
| `identity:read` | Choose the sender | P1 |
| `ui:message-list` | **Preview** action in the list | P1 |
| `ui:app-page` | Preview on phones (P1) and editor page (P2) | P1 |
| `contacts:read` | Suggest recipients (FR-62) | P3 |
| `compose:open` | Switch to Bulwark's editor (FR-61) | P2 |
| `settings:read` | List the user's tags for the **Tags** menu | P2 |
| `ui:composer-toolbar` | **HTML editor** button in Bulwark's editor | P2 |

`http:fetch`, `http:proxy` and `httpOrigins` are not requested: the plugin does not need the network. In the privileged tier this is a rule of our code, not a technical barrier.

## 9. Security

- The email's HTML is treated as untrusted content, even in the user's own drafts.
- It is never inserted into the plugin's document. It is only shown in the inner iframes.
- Links in the preview do not navigate. They aim at a new window, which the sandbox refuses.
- `api.storage` holds only preferences, draft `id`s and send times.
- **Unsaved changes are kept unencrypted in the browser** (IndexedDB), with recipients and attachments, until the draft is saved, sent or discarded, or for 30 days. Signing out does not delete them. They are offered only to the same sender.
- Nothing is sent without a click and a confirmation from the user.
- Minimal dependencies, with versions pinned in the lockfile.

## 10. Initial manifest

```json
{
  "id": "html-composer",
  "name": "HTML Composer",
  "version": "1.3.0",
  "author": "Giovanny Manchola",
  "type": "ui-extension",
  "tier": "privileged",
  "entrypoint": "index.js",
  "minAppVersion": "1.26.3",
  "permissions": [
    "email:read", "email:blob-read", "email:send", "email:write",
    "email:raw-send", "crypto:full", "identity:read", "contacts:read", "ui:message-list", "ui:app-page", "ui:composer-toolbar",
    "compose:open", "settings:read"
  ],
  "settingsSchema": {
    "autoPreview": { "type": "boolean", "label": "settings.autoPreview", "description": "settings.autoPreviewHelp", "default": true },
    "newMessages": { "type": "boolean", "label": "settings.newMessages", "description": "settings.newMessagesHelp", "default": false }
  },
  "locales": { "en": {}, "es": {} }
}
```

## 11. Risks

| Risk | Response |
|---|---|
| Bulwark refuses an admin upload whose code contains `eval`, `document.write` or an `innerHTML` assignment | The build fails on the same patterns, and no library with them is used |
| A Bulwark update changes the hooks | End-to-end tests before updating and a manual action in the list |
| The privileged tier gives full access to the webmail | Small codebase, review before installing and no external connections |
| Double sending or loss of the draft. `sendRaw` does not stop a repeat | Our own lock per draft, draft intact until confirmation and a clear message when in doubt |
| Visual mode alters parts of the design | Only the edited pieces are replaced, unclear code is locked, and round-trip tests |
| The preview differs from Outlook or Gmail | Test send and a notice in the interface |
