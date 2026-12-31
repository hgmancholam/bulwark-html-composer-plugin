# Plan and tests

Version 0.2 · 2026-12-30

## 1. Phases

### Phase 0. Technical validation

Done on 2026-12-30 with a probe plugin on Bulwark 1.26.3 and Stalwart 1.4.0, local, in Chromium.

| Question | Result |
|---|---|
| Can an admin install a privileged plugin from a ZIP? | Yes. With an `innerHTML` assignment in the code, it is refused |
| Does `onBeforeCompose` stop a draft from opening after `onBeforeEditDraft`? | Yes, in that order |
| Does the preview open from that hook? | On desktop, `openDialog` works. On a phone it is refused (`user_action_required`); `openPage` worked from the hook on desktop and has no such rule in the code |
| Does the inner iframe show `data:` images and block scripts? | Yes |
| Does `sendRaw` preserve the body byte for byte? | Yes, in both recipients' inboxes and in Sent. Our headers are kept, and no `Bcc` appears |
| Does `sendRaw` stop a repeated send? | No. The same bytes and `Message-ID` went out twice |
| Does `sendRaw` respect the administrator's sending controls? | Only classification labels. From the code, it skips send checks, the external recipient question, the disclaimer and the undo delay |
| Does `drafts.create` alter the HTML? | Yes: it drops `<head>`, `<style>`, the `<body>` tag and Outlook comments |
| Does `importRaw` preserve it? | Yes, but the draft is marked `$imported` |
| Does the visual mode iframe allow writing and block the email's scripts? | Yes, if the editor's script uses the nonce of the plugin's own page |
| Which identity goes with the draft's sender? | `api.user.getIdentities()` returns `id` and `email`: match by address |
| Can **New message** open the plugin's page? | Yes. Composing in a separate window was not tested |
| Does Jodit work inside Bulwark? | Not tested: it cannot be installed (D-11) |

### Phase 1. View and send

P1 requirements, except that nothing uses Jodit or DOMPurify. Each step ends with its tests passing.

| Step | Work | Done when |
|---|---|---|
| 1.1 Project base | `manifest.json`, `package.json`, esbuild, Vitest, MIT `LICENSE`, ZIP script. The build fails on a disallowed license or on code that Bulwark's upload check refuses | The ZIP installs on the local Bulwark |
| 1.2 Sample emails | The eight `.eml` files in `test/fixtures/` | They import into the local mailbox |
| 1.3 Message core | `src/lib/`: design detection, `cid:` to `data:` for display, warnings (FR-07), and header changes on the original bytes | Unit tests pass, including that the body never changes |
| 1.4 Preview | The email in a sandboxed iframe, desktop and mobile widths, sender, recipients, subject, attachments, warnings, English and Spanish | `hostile.eml` runs nothing, and `design-cid.eml` looks right |
| 1.5 Opening it | Draft hooks, the action in the message list and the automatic opening setting. Dialog on desktop, page on phones | Designed drafts open the preview, and plain ones open Bulwark's editor |
| 1.6 Send as is | Read again and compare, confirm, lock, `sendRaw`, then move the draft to the trash. `send_unconfirmed` keeps the draft and never retries | Hashes match, a double click sends one email, and a dropped connection keeps the draft |
| 1.7 Send me a test | The same path, to the user's own address, with `[TEST]` | It reaches only the user, and the draft is identical |
| 1.8 Release | End-to-end tests for the nine criteria, code review (condition of D-1), installation guide | All nine pass, and the ZIP is ready for the server |

Steps 1.1 to 1.8 are done, and the nine criteria pass in the local environment. The code review was done by an independent AI agent, not by a person. The plugin has not been installed on a real server, nor its emails viewed in Gmail or Outlook.

It ends when the nine [acceptance criteria](01-requirements.md#7-acceptance-criteria-for-the-first-release) are met. Before installing on the real server: back up, enable it for one user and send a test to yourself.

### Phase 2. Two-mode editor

Done, with our own editor instead of Jodit (D-13):

1. **2a. HTML mode:** code with preview, import, images, attachments, plain text, save, test and send.
2. **2b. Visual mode:** click a text to write; change links, images and colors.
3. **2c. New messages:** the **New HTML email** page, and **New message** when the setting is on.

It ends when the nine [acceptance criteria for the editor](01-requirements.md#8-acceptance-criteria-for-the-editor) are met.

### Phase 3. Improvements

P3 requirements. Done: blocks (insert, move, duplicate and delete), more formats, contact suggestions, signatures, warnings in the confirmation and new emails from sent ones. Pending: compatibility check and locating the selected element in the code.

## 2. Repository structure

```
manifest.json
package.json
src/
  index.js        hooks, actions and activation
  lib/            detection, MIME and sending; no interface
  ui/             preview and editor
test/
  fixtures/       sample emails, with fictitious data
e2e/
docs/
```

The build uses esbuild, like Bulwark's `plugin-template`.

## 3. Tests

**Unit (Vitest)**

- Design detection, with positive and negative examples.
- `cid:` resolution, including those without a file.
- Header changes: the body does not vary, `Bcc` disappears and the other headers are preserved.
- Double click and sending failures.
- Which openings go to HTML Composer: blank new message, reply, forward, reopened draft, "Edit as new" and `mailto:`.
- Round trip between modes: without edits, the code stays identical with all the sample emails.
- Visual editing: only the edited text changes and the resulting image matches.

**End-to-end (Playwright)**, `npm run test:e2e`, against Bulwark and Stalwart in Docker with the plugin installed and the sample emails loaded:

- The nine criteria for the first release and the nine for the editor.
- Hash comparison between the draft and the received message.
- All of it in Chromium, Firefox and WebKit. `E2E_LARGE=1` adds the 15 MB email, which uses most of Stalwart's upload quota.
- By hand, because it affects every other test: Bulwark with the plugin off, and a shared Drafts folder.

**Sample emails**

| File | Contents |
|---|---|
| `design-cid.eml` | Tables, buttons, `cid:` logo and plain text |
| `plain-text.eml` | Text only |
| `simple-html.eml` | Bold text and links, no design |
| `missing-cid.eml` | A `cid:` image without a file |
| `bcc-unsubscribe.eml` | Bcc and `List-Unsubscribe` |
| `nested-tables.eml` | Nested tables, Outlook conditional comments and `<style>` |
| `hostile.eml` | Scripts, `onerror`, form and iframe |
| `utf8.eml` | Accented letters, `ñ` and emojis in subject and body |

Tests use only local accounts and `example.com` addresses. They never send to real addresses.

**Manual review:** send the test to our own accounts and view it in Gmail, Outlook and on a phone.

## 4. Installation

Follow the [installation guide](06-installation-guide.md). An uploaded plugin is on for everyone until its availability is changed, so the order of the steps matters.

**To roll back:** disable the plugin in the console. Drafts and messages do not depend on it.

**Bulwark updates:** if the server updates automatically, run the end-to-end tests first or pin Bulwark's version.

## 5. Decisions

### Made

| # | Decision | Date |
|---|---|---|
| D-15 | The plugin is also submitted to Bulwark's extension directory, with its permissions explained in the README. A reviewer decides whether the privileged tier is accepted; if not, D-4 stands. The build is not minified and leaves the ZIP out of `dist/`. Versions are submitted by hand from the directory's page | 2026-12-30 |
| D-14 | The HTML view uses CodeMirror 6 (MIT) for colors, completion, errors and find and replace. It passes Bulwark's upload check | 2026-12-30 |
| D-13 | The editor is our own, without Jodit or DOMPurify. It replaces D-8 and closes D-12. It edits the source as text, in frames where scripts are off | 2026-12-30 |
| D-11 | Phase 1 is built without Jodit or DOMPurify, while Bulwark's maintainers are asked about the upload check that blocks them | 2026-12-30 |
| D-2 | The preview opens by itself for designed drafts, with an option to turn it off | 2026-12-30 |
| D-3 | MIT license. No code is copied from `bulwarkmail/plugins`, which is AGPL-3.0 | 2026-12-30 |
| D-4 | Installed manually by the server's administrator. Bulwark's extension directory accepts the privileged tier only for encryption, microphone, camera or screen use | 2026-12-30 |
| D-5 | Author in the manifest: Giovanny Manchola | 2026-12-30 |
| D-10 | A user setting, off by default, makes **New message** open HTML Composer instead of Bulwark's editor | 2026-12-30 |
| D-8 | Replaced by D-13. Editor: Jodit (MIT), with DOMPurify as mandatory sanitization | 2026-12-30 |
| D-9 | Only open source components that can be customized | 2026-12-30 |
| D-7 | No templates: being able to build an HTML email is enough | 2026-12-30 |
| D-6 | The editor has two modes, Visual (WYSIWYG) and HTML, over the same email | 2026-12-30 |
| D-1 | The privileged tier is accepted in order to send the original unchanged, with two conditions: that phase 0 confirms the email goes out identical and that the code is reviewed before installing it | 2026-12-30 |

### Pending

None.
