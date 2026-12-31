# Requirements

Version 0.2 · 2026-12-30

## 1. Goal

The user sees the email they are about to send, and exactly that email is sent.

## 2. User and use cases

The user writes designed business emails: logo, tables, buttons and colors. Drafts may come from an external program over IMAP or be created in the plugin.

| Case | Description |
|---|---|
| UC-1 | Review a designed draft left by another program and send it unchanged |
| UC-2 | Send themselves a test before sending it to the recipient |
| UC-3 | Fix a text or a link in the HTML and see the result instantly |
| UC-4 | Create a new email from an `.html` file |
| UC-5 | Keep writing ordinary emails in Bulwark's editor, without interruptions, unless the user turns on FR-33 |
| UC-6 | Fill in or adapt a designed email in visual mode, without writing code |
| UC-7 | Switch from visual mode to HTML for fine-tuning, and back |
| UC-8 | Click **New message** and write directly in HTML Composer instead of Bulwark's editor |

## 3. Out of scope

- Free-form drag-and-drop canvas. Visual mode changes an existing design; new structure is written or imported as HTML.
- Templates.
- Bulk sending, contact lists and campaigns.
- Open or click statistics.
- Exact simulation of Outlook, Gmail or other programs.
- AI content generation.
- Signing or encrypting messages (S/MIME, PGP).

## 4. Flows

### 4.1 Open a designed draft

1. The user opens a draft.
2. The plugin decides whether it has a design (FR-02). If not, Bulwark's editor opens as usual.
3. If it does, the preview appears instead of the editor.
4. The user chooses an action:
   - **Send as is**
   - **Send me a test**
   - **Edit HTML**
   - **Use the traditional editor**, with a warning that the design may be damaged
   - **Close**, without changing anything

### 4.2 Send as is

1. The user clicks **Send as is**.
2. It shows a confirmation with sender, recipients (To, Cc and Bcc) and subject.
3. The user confirms. The plugin reads the draft again. If it changed since it was shown, the plugin updates the preview and does not send.
4. The message is sent.
5. The message is kept in Sent and the draft moves to the trash.

### 4.3 Create or edit

1. The user opens the **HTML Composer** page, clicks **Edit HTML**, or clicks **New message** with FR-33 turned on.
2. They fill in sender, recipients and subject.
3. They start blank or from an `.html` file.
4. They work in **Visual** or **HTML** mode and switch between them at any time. Both show the same email.
5. They save the draft, send themselves a test or send it.

## 5. Functional requirements

Priority: **P1** first release, **P2** second, **P3** later.

### Preview

| ID | Requirement | Priority |
|---|---|---|
| FR-01 | Show the saved HTML, without passing it through Bulwark's editor | P1 |
| FR-02 | Detect designed drafts: layout tables, a `<style>` block or background colors. Embedded images alone do not count, because a pasted screenshot is an ordinary email. Drafts with Bulwark's signature or quote markers do not count either. The rule must be testable on its own | P1 |
| FR-03 | Show embedded images (`cid:`) in place | P1 |
| FR-04 | Toggle between desktop and mobile width (360 px) | P1 |
| FR-05 | Show sender, recipients, subject and attachments | P1 |
| FR-06 | Also open the preview from the message menu in the list | P1 |
| FR-07 | Warn if there are `cid:` images without their file, remote images the preview cannot load or unreplaced variables, such as `{{name}}` | P1 |
| FR-08 | Show the plain text version of the message | P2 |

### Sending

| ID | Requirement | Priority |
|---|---|---|
| FR-10 | Send the complete original message: HTML, plain text, images, attachments and headers such as `List-Unsubscribe` | P1 |
| FR-11 | Ask for confirmation with sender, recipients and subject before each send | P1 |
| FR-12 | Deliver to Bcc recipients without revealing their addresses in the message | P1 |
| FR-13 | Update the message date at the time of sending | P1 |
| FR-14 | Block double sending: a repeated click does not send two emails | P1 |
| FR-15 | If sending fails, keep the draft and explain the cause. If it is unknown whether it went out, say so and ask the user to check Sent before retrying | P1 |
| FR-16 | Save a copy in Sent and move the draft to the trash, only after a confirmed send | P1 |
| FR-17 | Send a test only to the user's own address, with `[TEST]` in the subject and without Cc or Bcc. The draft does not change | P1 |
| FR-18 | Repeat in the confirmation what looks like a mistake: no subject, unreplaced variables, missing images, images that will not arrive and links without an address. It warns, it does not block | P3 |
| FR-19 | Start a new email from a sent one, with its content and recipients. The original does not change, and its tags and other headers, such as `List-Unsubscribe`, are not carried over | P3 |

### Editor: common to both modes

| ID | Requirement | Priority |
|---|---|---|
| FR-20 | Switch between **Visual** and **HTML** with a button, without losing content, position or undo history | P2 |
| FR-21 | Import an `.html` file or paste the code | P2 |
| FR-22 | Insert images from the computer as `cid:`, with alternative text and width | P2 |
| FR-23 | Save the draft without altering the written HTML | P2 |
| FR-24 | Generate the plain text version and allow correcting it. A later change in the design writes it again, without asking | P2 |
| FR-25 | Keep unsaved changes in the browser and offer them the next time. Bulwark does not let a page warn before it closes | P2 |
| FR-27 | Check compatibility: poorly supported CSS, images without alternative text and messages with more than 100 KB of HTML, which Gmail may clip | P3 |

### Editor: Visual mode (WYSIWYG)

| ID | Requirement | Priority |
|---|---|---|
| FR-40 | Write directly on the email, just as it will look | P2 |
| FR-41 | Format: bold, italic, underline and color. Font, size, alignment, lists and new links are P3 | P2 |
| FR-42 | Insert blocks: heading, paragraph, button, image, table, divider, columns and signature | P3 |
| FR-43 | Select a block to move, duplicate or delete it | P3 |
| FR-44 | Edit buttons and images from a panel: text, link, colors, width and alternative text | P2 |
| FR-45 | Change only what the user edits. The rest keeps its styles, comments and appearance | P2 |
| FR-46 | Paste only the text from Word, Google Docs or web pages | P2 |
| FR-47 | Generate email-safe HTML: tables and inline styles | P2 |
| FR-48 | If a part cannot be edited in visual mode, show it locked and offer HTML mode. Never delete it | P2 |

### Editor: HTML mode

| ID | Requirement | Priority |
|---|---|---|
| FR-50 | Edit the code with syntax highlighting, completion of tags and attributes, errors marked in place, find and replace, and a button that puts the code in order | P2 |
| FR-51 | Show the preview alongside and update it while typing. On mobile, in two tabs | P2 |
| FR-52 | Flag unclosed tags or other errors, without correcting the code on its own | P2 |
| FR-53 | Locate in the code the element selected in the preview | P3 |

### New messages in HTML Composer

They apply when the user turns on FR-33.

| ID | Requirement | Priority |
|---|---|---|
| FR-60 | Open HTML Composer instead of Bulwark's editor when the user starts a blank new message. Replies, forwards, reopened drafts, "Edit as new" and `mailto:` links are not affected | P2 |
| FR-61 | Offer a button to switch to Bulwark's editor while the message is still empty | P2 |
| FR-62 | Suggest contacts while typing recipients | P3 |
| FR-63 | Insert the signature of the chosen sender | P3 |
| FR-64 | Attach files | P2 |
| FR-65 | Keep what is being written automatically (see FR-25). Saving in Drafts takes a click | P2 |
| FR-66 | If the plugin is off or fails to start, open Bulwark's editor as usual | P2 |

### Settings

| ID | Requirement | Priority |
|---|---|---|
| FR-30 | Turn automatic opening of the preview on or off | P1 |
| FR-32 | Choose the mode the editor opens in: Visual (default) or HTML | P2 |
| FR-33 | Use HTML Composer for new messages. Off by default | P2 |
| FR-31 | Interface in Spanish and English, following the webmail language | P1 |

## 6. Non-functional requirements

| ID | Requirement |
|---|---|
| NFR-01 | **Privacy:** no content leaves for external services. No telemetry |
| NFR-02 | **Security:** the email's HTML never runs scripts, submits forms or accesses the webmail |
| NFR-03 | **Permissions:** only the necessary ones, each justified in the technical design |
| NFR-04 | **Fault tolerance:** if the plugin fails, the webmail keeps working. Nothing is ever sent by mistake |
| NFR-05 | **Speed:** the preview of a 1 MB message appears in under 2 seconds on a good connection |
| NFR-06 | **Size:** supports messages up to 25 MB, the API's read limit |
| NFR-07 | **Accessibility:** full keyboard use, visible focus and text for screen readers |
| NFR-08 | **Appearance:** uses Bulwark's controls and respects its light and dark themes. The email is always shown in its own colors |
| NFR-09 | **Compatibility:** Bulwark 1.26.3 or later, on current versions of Chrome, Firefox and Safari |
| NFR-10 | **Licenses:** all components, including their dependencies, are open source, with an OSI-approved license that allows commercial use and modification. No paid components, trial versions or third-party services are used. The build fails if a disallowed license gets in |
| NFR-11 | **Editor:** our own (D-13), with CodeMirror for the code (D-14). It edits the HTML source and never rebuilds it |
| NFR-12 | **Untrusted HTML:** every email, imported file or pasted code is shown only in frames where no script can run and nothing loads from the network. Pasting in Visual mode keeps only the text |

## 7. Acceptance criteria for the first release

1. A draft with a `cid:` logo, tables and buttons opens in the preview and looks the same as in reading mode.
2. **Send as is** delivers the same HTML, the same plain text and the same images: their SHA-256 hashes match those of the draft.
3. `List-Unsubscribe` arrives unchanged and the Bcc addresses do not appear in the received message.
4. Two consecutive clicks on **Send as is** produce a single email.
5. If the connection drops during sending, the draft is kept and the error message does not claim that the email went out.
6. The test reaches only the user and the draft remains identical.
7. A plain text draft opens in Bulwark's editor, with no extra steps.
8. An email with `<script>`, `onerror` and a form does not run or submit anything in the preview.
9. With the plugin disabled, Bulwark behaves as before.

## 8. Acceptance criteria for the editor

1. A user imports a design, changes its texts, a link, an image and a color in visual mode without seeing code, and sends it to themselves as a test.
2. Switching from HTML to Visual and back, without editing anything, leaves the code identical: as long as there are no edits, the original is kept.
3. Changing a word in visual mode modifies only that text.
4. A change made in one mode appears in the other, and undo works after switching modes.
5. The received email matches what visual mode showed, except for differences inherent to the program reading it.
6. An email with scripts opened in visual mode does not run them.
7. When the draft is saved and reopened, the HTML is the same.
8. With FR-33 on, **New message** opens HTML Composer, and replying, forwarding or reopening a plain text draft still opens Bulwark's editor.
9. With FR-33 off, or with the plugin disabled, **New message** opens Bulwark's editor.
