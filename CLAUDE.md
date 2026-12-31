# CLAUDE.md

Bulwark Webmail plugin to view, compose and send HTML emails without altering their design. Read `docs/` before writing code: it holds the requirements, the design and the plan. Start with `docs/05-environment-and-references.md` to set up the environment.

**Status:** version 1.2.0 (`docs/03-plan-and-tests.md`). It previews designed drafts, sends them as is or as a test, and writes and edits HTML emails in Visual, HTML and plain text views. It is in use on real servers, so an update must not break saved drafts, unsaved changes or settings (`docs/06-installation-guide.md`).

**Commands:** `npm test`, `npm run build` (writes `dist/`, which Bulwark's extension directory also runs), `npm run zip` (builds and writes `html-composer.zip`), `npm run seed` (sample emails into the local test server), `npm run test:e2e` (browser tests; the plugin must be installed there).

**Releasing:** set the version in `manifest.json` and `package.json`, add its section to `CHANGELOG.md`, and push a `v*` tag. Then submit the tag for review with "Submit a version" on the extension's page in Bulwark's directory, after a dry run; each version is published only once.

## Editor

Our own (decision D-13): Bulwark's upload check refuses Jodit and DOMPurify. Do not add either, and do not disguise code to get past the check. The HTML view uses CodeMirror (MIT), which passes the check; it only edits the source as text (D-14).

- **The HTML source is the only truth.** Visual mode never rebuilds it from the DOM: it replaces only the pieces the user changed (`src/lib/visual.js`, `src/lib/source.js`).
- **The email is only shown in frames where no script can run:** `sandbox=""` in the preview and `sandbox="allow-same-origin"` in Visual mode, always with the policy in `src/lib/display.js`. Never add `allow-scripts`, and never put an email's HTML in the plugin's own document.
- What the browser reads differently from the source stays locked in Visual mode. Never guess.
- If there were no edits, save or send the original.

## Rules

- Everything in this repository is written in English: documentation, code, comments, file names, tests, commits and pull requests. The only exception is the Spanish translation of the plugin's interface (FR-31).
- Only open source dependencies with an OSI-approved license that allows commercial use and modification. Check indirect dependencies too.
- No templates (decision D-7).
- The repository is public: do not include real data from customers, emails, domains, servers or credentials. Tests use fictitious data.
- Do not install the plugin on a real server without authorization.
- Every change to how an email is shown, edited, saved or sent comes with its test.
