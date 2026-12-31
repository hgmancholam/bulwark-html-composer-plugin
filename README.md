# HTML Composer for Bulwark

Plugin for [Bulwark Webmail](https://github.com/bulwarkmail/webmail) to create, preview and send designed HTML emails without the webmail editor altering them.

**Status:** version 1.2.0 previews designed drafts, sends them as is or as a test, and writes and edits HTML emails. It is in use on real servers. Its automated tests run on a local one.

## The problem

Bulwark's editor is a rich text editor (Tiptap). It works for ordinary emails, but when it opens a designed draft it rebuilds the HTML: it centers text, turns buttons into bars, adds borders to tables and shows the embedded logo as an attachment. If the user clicks **Send** from there, the distorted version may go out.

The same message looks fine in reading mode. The problem is in the editor, not in the email.

## The solution

1. **Faithful preview** of the draft, at desktop and mobile widths.
2. **Send as is:** the saved message goes out without passing through the editor.
3. **Editor with two modes** over the same email: **Visual** (WYSIWYG), to write and format without seeing code, and **HTML**, with the code on one side and the result on the other.

## Permissions

The plugin asks only for what it uses. It makes no network requests of its own and has no telemetry.

**Why the privileged tier:** Bulwark cleans the HTML that a normal plugin saves or sends, which removes `<head>`, `<style>` and Outlook comments. The calls that keep every byte (`sendRaw`, `submitRaw` and `importRaw`) work only in the privileged tier, and that tier requires `crypto:full`. The plugin does not read keys or use any encryption function.

| Permission | Used to |
|---|---|
| `email:raw-send` | Save and send the message without changing it |
| `crypto:full` | Required by the privileged tier; not used otherwise |
| `email:read` | Read the draft and find the Drafts and Trash folders |
| `email:blob-read` | Read the draft's original source, with its images |
| `email:send` | Open designed drafts in the preview instead of Bulwark's editor, and protect the original before Bulwark saves over it |
| `email:write` | Move a sent or discarded draft to the trash, and keep its tags |
| `identity:read` | Choose the sender and add their signature |
| `contacts:read` | Suggest recipients while typing. Contacts are not stored |
| `compose:open` | Continue in Bulwark's editor |
| `settings:read` | List the user's tags |
| `ui:message-list` | **Preview design**, **Edit design** and **Use design as new** in the message list |
| `ui:app-page` | The editor and preview pages |
| `ui:composer-toolbar` | The **HTML editor** button in Bulwark's editor |

Sending from the plugin skips some of Bulwark's checks. Read the [installation guide](docs/06-installation-guide.md) before installing.

## Documentation

| Document | Contents |
|---|---|
| [Requirements](docs/01-requirements.md) | Scope, flows, requirements and acceptance criteria |
| [Technical design](docs/02-technical-design.md) | Bulwark API, permissions, sending, security and risks |
| [Tool analysis](docs/04-tool-analysis.md) | Existing editors, comparative test and selection |
| [Plan and tests](docs/03-plan-and-tests.md) | Phases, tests, installation and pending decisions |
| [Environment and references](docs/05-environment-and-references.md) | How to set up testing, API limits and where to start |
| [Installation guide](docs/06-installation-guide.md) | Installing on a server, for administrators |
