# Installation guide

For the administrator of a Bulwark Webmail server. It needs Bulwark 1.26.3, the version it was tested with, or later.

## 1. Before you install

**The plugin runs with full access to Bulwark.** It needs that to send an email without changing it. Review the code first: an independent AI review was done and its findings were fixed, but no person outside the project has audited it.

**"Send as is" and "Send me a test" skip some of Bulwark's checks.** If your organization depends on any of these, do not install the plugin:

- the administrator's checks before sending
- the question about recipients outside the organization
- the automatic disclaimer
- the delay that lets the user undo a send

Classification labels still apply. The plugin always shows every recipient and asks for confirmation before it sends.

## 2. Build the ZIP

```sh
npm ci
npm test
npm run build
```

The result is `dist/html-composer.zip`.

## 3. Install for one user first

An uploaded plugin is on for everyone until you change it. Follow this order.

1. **Back up everything under `/app/data`** in Bulwark's container. With Docker Compose it can be several volumes: include them all.
2. In the administration console, open **Plugins** and look at the **Plugins** switch.
   - If it is off, leave it off for now.
   - If it is already on, install outside working hours: the plugin runs for everyone until step 5.
3. Choose **Upload plugin**, select the ZIP, review the permissions and install it.
4. If Bulwark asks **Turn on plugins for users too?**, choose **Leave off**.
5. Open **HTML Composer** and, under **Availability**, choose **Off until users turn it on**.
6. Turn on the **Plugins** switch. Leave **Users may upload plugins** off unless you need it.
7. As the test user, open **Settings > Add-ons**, turn on HTML Composer and reload the page.

## 4. Check it

Use the test user, and only your own addresses as recipients.

1. Open a designed draft. The preview must appear instead of Bulwark's editor.
2. Choose **Send me a test**. The email arrives with `[TEST]` in the subject, and the draft stays.
3. Choose **Send as is** on a draft addressed to yourself. One copy arrives, one is in Sent, and the draft is in the trash.
4. Look at the received email in Gmail, Outlook and on a phone.
5. Open a plain text draft. It must open in Bulwark's editor.

To offer it to everyone, change **Availability** to **On for everyone, users can turn it off**.

## 5. What users should know

- **Wait a second after the page loads before opening a designed draft.** Until the plugin starts, Bulwark's own editor opens. If the user then edits, the plugin keeps a copy of the original in Drafts and says so. A save made before the plugin starts is not covered.
- When the preview replaces the editor, Bulwark shows "A plugin stopped this." That is expected.
- The preview does not load images from the internet. The recipient can still see them.
- If the plugin says the email **may have been sent**, check Sent before sending again.
- In a shared folder, the draft may stay after sending if the user cannot use that account's trash. The plugin says so.
- Mail servers limit uploads. Stalwart's default is 50 MB per user in a period, and each send uploads the whole email.

## 6. Turn off, update and remove

- **Turn off:** use the plugin's switch in **Plugins**. Users get the change when they reload, and drafts and emails are not affected.
- **Update:** upload the new ZIP. Before updating Bulwark itself, run the end-to-end tests against the new version, because the plugin relies on the order in which Bulwark opens drafts.
- **Remove:** choose **Remove**. This also deletes the plugin's settings and its record of what was sent.
