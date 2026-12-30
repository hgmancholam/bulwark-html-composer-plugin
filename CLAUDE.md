# CLAUDE.md

Bulwark Webmail plugin to view, compose and send HTML emails without altering their design. Read `docs/` before writing code: it holds the requirements, the design and the plan. Start with `docs/05-environment-and-references.md` to set up the environment.

**Status:** phase 1 is done (`docs/03-plan-and-tests.md`), without Jodit or DOMPurify (decision D-11): designed drafts open in the preview and can be sent as is or as a test. It is not installed on a real server yet (`docs/06-installation-guide.md`). Phase 2, the editor, waits for decision D-12.

**Commands:** `npm test`, `npm run build` (writes `dist/html-composer.zip`), `npm run seed` (sample emails into the local test server), `npm run test:e2e` (browser tests; the plugin must be installed there).

## Required components

- **Jodit** (`jodit`, MIT) is the editor, for both the Visual and HTML modes. Do not use another editor, do not build one, and do not use Jodit PRO.
  - Do not enable `iframe: true`: it fails in the plugins' isolated frame.
  - Give it only the contents of `<body>`. Keep `<!doctype>`, `<head>` and the `<body>` tag separately, and rejoin them when saving or sending.
  - If there were no edits, save or send the original HTML.
- **DOMPurify** (`dompurify`) sanitizes all HTML before it reaches Jodit in Visual mode: drafts, imported files, pasted content and changes made in HTML mode. No exceptions: in testing, Jodit executed an `onerror` included in an email.
  - If it removes anything, warn the user.
  - It must preserve styles, tables and `cid:` images.

## Rules

- Everything in this repository is written in English: documentation, code, comments, file names, tests, commits and pull requests. The only exception is the Spanish translation of the plugin's interface (FR-31).
- Only open source dependencies with an OSI-approved license that allows commercial use and modification. Check indirect dependencies too.
- Customize Jodit through its options and extensions. Do not modify its code without authorization.
- No templates (decision D-7).
- The repository is public: do not include real data from customers, emails, domains, servers or credentials. Tests use fictitious data.
- Do not install the plugin on a real server without authorization.
- Every change to sanitization, the editor or sending comes with its test.
