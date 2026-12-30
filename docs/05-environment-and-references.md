# Test environment and references

2026-12-30. What was learned from reviewing the official repositories. **Phase 0 has not been done:** there is no code and there are no tests of the plugin inside Bulwark.

## Sources

| Source | Purpose |
|---|---|
| [`bulwarkmail/plugins`](https://github.com/bulwarkmail/plugins), `WRITING_PLUGINS.md` | API guide: permissions, hooks, slots and limits |
| `bulwarkmail/plugins`, `plugin-template/` | Starting point for a plugin |
| `bulwarkmail/plugins`, `smime/` | Example of a privileged plugin that requests `email:raw-send` |
| `bulwarkmail/plugins`, `test-utils/fake-api.mjs` | Simulated API for unit tests |
| `bulwarkmail/plugins`, `e2e/helpers.mjs` | Install the plugin, log in and wait for it to load, with Playwright |
| [`bulwarkmail/webmail`](https://github.com/bulwarkmail/webmail), tag `1.26.3` | Webmail code |
| [Jodit](https://github.com/xdan/jodit) and [DOMPurify](https://github.com/cure53/DOMPurify) | Required components (NFR-11 and NFR-12) |

Webmail files worth reading: `components/mail/use-compose-entries.ts`, `hooks/use-saved-draft.ts`, `lib/plugin-sandbox/` and `proxy.ts`, which defines the CSP of the frames.

`bulwarkmail/plugins` uses AGPL-3.0. Copying its code affects this repository's license (decision D-3). Using it as a testing tool, without copying it here, avoids that question.

## Set up the local environment

Requires Docker with Compose v2, Node and Python 3. Copies of those repositories go outside this one, or in a folder ignored by git.

**Mail server.** `bulwarkmail/plugins/test-env` includes Stalwart with the fictitious accounts `alice`, `bob` and `carol`, in the `example.org` domain. Its `README.md` gives the test password.

- The `stalwart` service is enough. `up.sh` also starts Nextcloud, Paperless and others that are not used here.
- It uses Stalwart 1.3.0. To test with 1.4.0, set `STALWART_IMAGE=stalwartlabs/stalwart:v1.4.0` and `STALWART_TAG=1.4.0`.
- It publishes the ports on all interfaces. This file restricts them to the local machine:

```yaml
# local.override.yml
services:
  stalwart:
    ports: !override
      - "127.0.0.1:18025:8080"
      - "127.0.0.1:11587:587"
```

```bash
cd test-env
bash stalwart/prepare-stalwart-cli.sh
STALWART_IMAGE=stalwartlabs/stalwart:v1.4.0 STALWART_TAG=1.4.0 \
  docker compose -f docker-compose.yml -f local.override.yml up -d --build --wait stalwart
```

*Status:* the image with 1.4.0 was built. It was not verified that the server starts or that it creates the accounts.

**Webmail.** Image `ghcr.io/bulwarkmail/webmail:1.26.3`. It is configured with `JMAP_SERVER_URL`, which must work from both the container and the browser. The official tests look for it at `http://localhost:3100` and use `BULWARK_URL` and `BULWARK_ADMIN_PASSWORD`. *Status:* untested.

The administrator login allows 5 attempts every 15 minutes, including successful ones. Tests must reuse the session.

## API limits

| Element | Limit |
|---|---|
| Plugin ZIP | 5 MB and 200 files |
| `api.email.getRaw` | 25 MB |
| `api.drafts.create` | 512 KB of body, with HTML sanitized by Bulwark; 10 per minute |
| `api.ui.setPages` | 3 pages per plugin |
| Privileged tier | Only if installed by an administrator |

- `api.ui.openPage` opens the editor page. Closing it from the plugin is not possible yet: `closePage` is an [open request](https://github.com/bulwarkmail/webmail/issues/2641).
- `sendRaw`, `submitRaw`, `importRaw` and `fetchBlob` work only in the privileged tier.

## Repeat the Jodit test

1. Take a fictitious email with nested tables, inline styles, `@media` and a `cid:` logo.
2. Separate the header section and give Jodit only the contents of `<body>`, with the `cid:` images changed to `data:`.
3. Switch to HTML mode and back to Visual.
4. Rejoin the header section, restore the `cid:` references and compare a screenshot with that of the original. Wait for fonts and images before each screenshot; otherwise, false differences appear.

Options used:

```js
Jodit.make('#editor', {
  iframe: false,
  beautifyHTML: false,
  sourceEditor: 'area',
  enter: 'p',
  disablePlugins: ['clean-html', 'add-new-line', 'wrap-nodes'],
  cleanHTML: false,
});
```

With `clean-html` disabled, Jodit does not sanitize anything: DOMPurify is indispensable. The combination of the two has not been tested yet.

## Where to start

1. Read `CLAUDE.md` and the documents in order.
2. Set up the environment and confirm that it starts.
3. Answer the [phase 0](03-plan-and-tests.md#phase-0-technical-validation) questions with a minimal plugin.
4. Correct the technical design with what was observed, before phase 1.
