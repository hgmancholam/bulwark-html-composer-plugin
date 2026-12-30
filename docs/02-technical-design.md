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
2. `onBeforeCompose`, if there is a recently recorded `id` and the subject and recipients match, clears the record and opens the preview. It waits for the user's choice: **Open in the normal editor** lets the editor open, and anything else returns `false`. It waits at most 9 minutes, because at 10 Bulwark opens its editor. On a phone it uses `api.ui.openPage` instead of a dialog, because a dialog there needs a click in the plugin first, and returns `false` at once.
3. In any other case, it lets the editor open.

From the phone page or the message list, a plugin cannot open Bulwark's editor on a saved draft. **Open in the normal editor** there shows the draft in the reader and lets its next opening through for 2 minutes. Only the draft's `id` and the time are stored for this.

**Limits**

- **Bulwark's editor can still open right after the page loads.** Until the plugin starts, about half a second after the list appears in the local test, its hooks do not exist. Bulwark's editor then opens the designed draft, and saves its own version over it after the first edit. `onBeforeDraftAutoSave` runs before every save, also the one on closing, so the plugin first stores the original in Drafts with `importRaw`, byte for byte, and tells the user. If the copy fails, it stops the save while typing, but Bulwark does not let a plugin stop the save on closing. A save made before the plugin starts is not covered either.
- Bulwark's Pro message tab (`components/pro/pro-email-view.tsx`) opens drafts without either hook. Only the copy made before saving protects them there.
- Each time the hook returns `false`, Bulwark shows "A plugin stopped this." The plugin cannot hide that message.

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
5. Once sending is confirmed, move the draft to the trash with `api.email.move`.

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

**Editor: Jodit**, which includes both modes (see [tool analysis](04-tool-analysis.md)).

1. The plugin separates the email's header section (`<!doctype>`, `<head>` and the `<body>` tag) and keeps it unchanged.
2. DOMPurify sanitizes the contents of `<body>` before opening it in Visual mode. If it removes anything, the user gets a warning.
3. Jodit edits that content in either mode.
4. When saving or sending, it is rejoined with the header section. If there were no edits, the original is used.
5. Email blocks (button, columns and signature) are added as custom toolbar buttons.

**Visual mode security.** Unlike the preview, this iframe needs to run the plugin's editing code:

- It uses `sandbox="allow-scripts"`, without `allow-same-origin`: it is isolated from the plugin and the webmail.
- The iframe inherits the CSP of the plugin's page, so the editor's script must carry that page's `nonce`. A nonce of our own does not work. The email's scripts do not run.
- It communicates through `postMessage`. The plugin validates each message and its origin.

Tested with a plain editable area, not with Jodit.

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
| `contacts:read` | Suggest recipients (FR-62) | P2 |
| `compose:open` | Switch to Bulwark's editor (FR-61) | P2 |

`http:fetch`, `http:proxy` and `httpOrigins` are not requested: the plugin does not need the network. In the privileged tier this is a rule of our code, not a technical barrier.

## 9. Security

- The email's HTML is treated as untrusted content, even in the user's own drafts.
- It is never inserted into the plugin's document. It is only shown in the inner iframes.
- Links in the preview do not navigate. They aim at a new window, which the sandbox refuses.
- No email content is stored in `api.storage`, which stays unencrypted in the browser. Only preferences, draft `id`s and send times are stored.
- Nothing is sent without a click and a confirmation from the user.
- Minimal dependencies, with versions pinned in the lockfile.

## 10. Initial manifest

```json
{
  "id": "html-composer",
  "name": "HTML Composer",
  "version": "0.1.0",
  "author": "Giovanny Manchola",
  "type": "ui-extension",
  "tier": "privileged",
  "entrypoint": "index.js",
  "minAppVersion": "1.26.3",
  "permissions": [
    "email:read", "email:blob-read", "email:send", "email:write",
    "email:raw-send", "crypto:full", "identity:read", "ui:message-list", "ui:app-page"
  ],
  "settingsSchema": {
    "autoPreview": { "type": "boolean", "label": "settings.autoPreview", "description": "settings.autoPreviewHelp", "default": true }
  },
  "locales": { "en": {}, "es": {} }
}
```

## 11. Risks

| Risk | Response |
|---|---|
| **Open, blocks phase 2.** Bulwark 1.26.3 refuses an admin upload whose code contains an `innerHTML` assignment or `document.write` (`app/api/admin/plugins/route.ts`). Jodit 4.22.5 has both and DOMPurify 3.5.2 has the first. User uploads only get a warning, but can never be privileged | Phase 1 uses neither library. Ask Bulwark's maintainers how to ship an editor library. The check is not bypassed by disguising the code |
| A Bulwark update changes the hooks | End-to-end tests before updating and a manual action in the list |
| The privileged tier gives full access to the webmail | Small codebase, review before installing and no external connections |
| Double sending or loss of the draft. `sendRaw` does not stop a repeat | Our own lock per draft, draft intact until confirmation and a clear message when in doubt |
| Visual mode alters parts of the design | Header section kept separately, original intact if there are no edits and round-trip tests |
| The preview differs from Outlook or Gmail | Test send and a notice in the interface |
