# HTML Composer for Bulwark

Plugin for [Bulwark Webmail](https://github.com/bulwarkmail/webmail) to create, preview and send designed HTML emails without the webmail editor altering them.

**Status:** version 0.1.0 previews designed drafts and sends them as is, or as a test to yourself. It is ready to install, and has only been tested on a local server. The editor is not built yet.

## The problem

Bulwark's editor is a rich text editor (Tiptap). It works for ordinary emails, but when it opens a designed draft it rebuilds the HTML: it centers text, turns buttons into bars, adds borders to tables and shows the embedded logo as an attachment. If the user clicks **Send** from there, the distorted version may go out.

The same message looks fine in reading mode. The problem is in the editor, not in the email.

## The solution

1. **Faithful preview** of the draft, at desktop and mobile widths.
2. **Send as is:** the saved message goes out without passing through the editor.
3. **Editor with two modes** over the same email: **Visual** (WYSIWYG), to write and format without seeing code, and **HTML**, with the code on one side and the result on the other.

## Documentation

| Document | Contents |
|---|---|
| [Requirements](docs/01-requirements.md) | Scope, flows, requirements and acceptance criteria |
| [Technical design](docs/02-technical-design.md) | Bulwark API, permissions, sending, security and risks |
| [Tool analysis](docs/04-tool-analysis.md) | Existing editors, comparative test and selection |
| [Plan and tests](docs/03-plan-and-tests.md) | Phases, tests, installation and pending decisions |
| [Environment and references](docs/05-environment-and-references.md) | How to set up testing, API limits and where to start |
| [Installation guide](docs/06-installation-guide.md) | Installing on a server, for administrators |
