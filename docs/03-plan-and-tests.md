# Plan and tests

Version 0.2 · 2026-12-30

## 1. Phases

### Phase 0. Technical validation

A minimal plugin, in a local environment, answers these questions before building:

- [ ] Does `onBeforeCompose` stop a draft from opening after `onBeforeEditDraft`?
- [ ] Does the inner iframe show the HTML with `data:` images and block scripts?
- [ ] Does `sendRaw` preserve the body byte for byte?
- [ ] Does `sendRaw` respect the administrator's sending controls?
- [ ] Does `drafts.create` alter the HTML? Does `importRaw` preserve it?
- [ ] Does the visual mode iframe allow writing and block the email's scripts?
- [ ] Does Jodit work inside Bulwark and preserve the sample emails?
- [ ] Which is the correct identity for the draft's sender?
- [ ] Can `onBeforeCompose` stop a blank new message and open the plugin's page with `openPage`, also when composing in a separate window?

**Outcome:** technical design corrected with what was observed, and a decision on sending.

### Phase 1. View and send

P1 requirements. It ends when the nine [acceptance criteria](01-requirements.md#7-acceptance-criteria-for-the-first-release) are met.

### Phase 2. Two-mode editor

P2 requirements, in this order:

1. **2a. HTML mode:** code with preview, import, images, save, test and send.
2. **2b. Visual mode:** writing, formatting, blocks and editing panels.
3. **2c. New messages:** open HTML Composer from **New message** (FR-33 and FR-60 to FR-66).

It ends when the nine [acceptance criteria for the editor](01-requirements.md#8-acceptance-criteria-for-the-editor) are met.

### Phase 3. Improvements

P3 requirements: compatibility check and locating the selected element in the code.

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

**End-to-end (Playwright)**, against Bulwark and Stalwart in Docker:

- The nine criteria for the first release and the nine for the editor.
- Hash comparison between the draft and the received message.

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

1. Test the ZIP in a local environment.
2. Back up Bulwark's data.
3. Enable plugins in the administration console, where they are off by default.
4. Upload the ZIP and review the permissions.
5. Enable it for a single user and send a test.

**To roll back:** disable the plugin in the console. Drafts and messages do not depend on it.

**Bulwark updates:** if the server updates automatically, run the end-to-end tests first or pin Bulwark's version.

## 5. Decisions

### Made

| # | Decision | Date |
|---|---|---|
| D-11 | Phase 1 is built without Jodit or DOMPurify, while Bulwark's maintainers are asked about the upload check that blocks them | 2026-12-30 |
| D-2 | The preview opens by itself for designed drafts, with an option to turn it off | 2026-12-30 |
| D-3 | MIT license. No code is copied from `bulwarkmail/plugins`, which is AGPL-3.0 | 2026-12-30 |
| D-4 | Installed manually by the server's administrator. Bulwark's extension directory accepts the privileged tier only for encryption, microphone, camera or screen use | 2026-12-30 |
| D-5 | Author in the manifest: Giovanny Manchola | 2026-12-30 |
| D-10 | A user setting, off by default, makes **New message** open HTML Composer instead of Bulwark's editor | 2026-12-30 |
| D-8 | Editor: Jodit (MIT), with DOMPurify as mandatory sanitization | 2026-12-30 |
| D-9 | Only open source components that can be customized | 2026-12-30 |
| D-7 | No templates: being able to build an HTML email is enough | 2026-12-30 |
| D-6 | The editor has two modes, Visual (WYSIWYG) and HTML, over the same email | 2026-12-30 |
| D-1 | The privileged tier is accepted in order to send the original unchanged, with two conditions: that phase 0 confirms the email goes out identical and that the code is reviewed before installing it | 2026-12-30 |

### Pending

| # | Decision | Proposal |
|---|---|---|
| D-12 | How to ship the editor of phase 2, given the upload check | Depends on the answer from Bulwark's maintainers |
