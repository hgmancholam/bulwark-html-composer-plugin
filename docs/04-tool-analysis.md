# Tool analysis

2026-12-30

> **Not followed (D-13).** Bulwark's upload check refuses Jodit and DOMPurify, so the plugin has its own editor. This analysis is kept as a record.

## Conclusion

Use **Jodit** as the editor: it already includes the Visual and HTML modes with a button to switch. This avoids building our own editor.

No Bulwark plugin for composing HTML was found in the [extension directory](https://extensions.bulwarkmail.org/plugins) (41 plugins).

## Test

A real email with 8 tables, 73 inline styles, a `cid:` logo and an `@media` rule was passed through each editor, without modifying it. Then the code and the resulting image were compared at 800 px wide, in Chrome.

| Editor | License | Size (gzip) | Resulting image | What happened to the code |
|---|---|---|---|---|
| **Jodit 4.22.5** | MIT | 261 KB | **Identical** (*) | Only added `<tbody>` to the tables |
| GrapesJS 0.23.9 | BSD-3 | 295 KB | Identical | Moved inline styles to a `<style>` block; 56% more code |
| TinyMCE 8.12.0 | Proprietary or GPL | 174 KB | Changes | Removed the header section and the `@media` |
| SunEditor 3.4.3 | MIT | 224 KB | Breaks | Lost the logo, the backgrounds and part of the styles |
| Tiptap | MIT | 144 KB | Breaks | Lost the logo, the backgrounds and 53 of 73 styles |
| Quill | BSD-3 | 59 KB | Breaks | Lost the logo and the backgrounds |

(*) Giving it only the contents of `<body>` and keeping the header section separately. With the full document, Jodit alters it too. TinyMCE was not tested that way.

Other tests with Jodit, inside an iframe with `sandbox="allow-scripts"`:

- Changing a word in visual mode modified only that word.
- Switching modes did not alter the code.
- Writing from scratch produced clean HTML: a single `<p>` with the typed text.
- Its `iframe: true` option fails in the isolated frame. It must be used without it.
- **It executed an `onerror` from the email.** The HTML must be sanitized before opening it in visual mode.

## Block builders, discarded

| Tool | License | Reason |
|---|---|---|
| EmailBuilder.js | MIT | Saves in its own JSON. HTML import is an open request |
| Easy Email | MIT | Based on MJML and requires React 18 and several dependencies |
| Templatical | MIT | Imports HTML, but converts it to its own format. Uses Vue and weighs 15.7 MB uncompressed |
| Mosaico | GPL-3.0 | Works on its own templates |
| Unlayer | MIT component | The editor is loaded from the vendor's servers |

This table comes from their documentation and packages; they were not run.

## Proposed parts

| Part | Function | License |
|---|---|---|
| Jodit | Visual and HTML modes | MIT |
| DOMPurify | Remove scripts before showing the email | Apache-2.0 or MPL-2.0 |
| postal-mime | Read drafts: HTML, text and images | MIT-0 |
| html-to-text | Generate the plain text version | MIT |
| CodeMirror 6 (optional) | Syntax highlighting in HTML mode | MIT |
| Mailpit | Receive test emails locally | MIT |

Jodit and CodeMirror add up to about 540 KB compressed. The limit for a plugin ZIP is 5 MB.

## Licenses

Requirement: open source in all components (NFR-10). The license declared by the 40 packages installed with the proposed ones was checked:

| License | Packages |
|---|---|
| MIT | 32 |
| BSD-2-Clause | 5 |
| BSD-3-Clause | 1 |
| MIT-0 | 1 |
| Apache-2.0 or MPL-2.0, at our choice (DOMPurify) | 1 |

- All allow commercial use and modification. The copyright notices must be kept in the plugin.
- Jodit's source code is fully published in TypeScript, so it can be adapted. There is a commercial edition, Jodit PRO, which is not used.
- To customize, use its options and extensions first. Modifying its code means maintaining our own copy.
- TinyMCE is also discarded because of its license: GPL or commercial.

## To be validated in phase 0

- Jodit inside Bulwark, with its real CSP.
- Buttons and columns: Jodit edits existing ones, but does not include email-safe blocks. They are added as custom buttons on its toolbar.
- Pasting from Word and Google Docs.
- Publishing in the directory requires unminified code.
