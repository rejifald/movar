---
summary: What Movar can and can't do on Chrome when the optional `<all_urls>` host grant was never given — measured, not assumed.
---

# Site access without the optional grant (Chrome)

On Chrome, Edge and Firefox, `<all_urls>` is an **optional** host permission
(`optional_host_permissions` in `apps/extension/wxt.config.ts`), requested from the
onboarding "access" step. Safari and the e2e build declare it as required. A user can
skip or decline the prompt, so the extension has to cope with running without it.

Chromium handles this case in a way that's easy to get wrong. It splits host access in two:
the hosts in `content_scripts.matches` are **scriptable**, but tab URLs and network
interception need **explicit** host access (`host_permissions`, or an optional grant).
So without the grant, Movar's content script runs on every page, yet the rest of the
extension can't see those pages.

## Measured (2026-12-03, Chromium 148.0.7778.96, Playwright, headless)

The probe is a three-variant MV3 extension with `declarativeNetRequest` and no `tabs`
permission. The worker installs two dynamic rules shaped like Movar's
(`apps/extension/src/lib/dnr.ts`):

- rule 1: `modifyHeaders` that sets `Accept-Language`, on `main_frame` + `sub_frame`;
- rule 2: a `redirect` that adds `lr=lang_uk` to `/search?q=…`.

A local HTTP server echoes each request's `Accept-Language`.

| Variant                                                                  | `permissions.contains(<all_urls>)` | Content script ran | `tab.url`   | `Accept-Language` main / sub frame | `/search?q=test` landed on     |
| ------------------------------------------------------------------------ | ---------------------------------- | ------------------ | ----------- | ---------------------------------- | ------------------------------ |
| optional, not granted, `<all_urls>` content script (**Movar on Chrome**) | false                              | yes                | `undefined` | `en-US` / `en-US` (rule ignored)   | `/search?q=test` (no redirect) |
| optional, not granted, no content script                                 | false                              | no                 | `undefined` | `en-US` / `en-US`                  | `/search?q=test`               |
| required `host_permissions` (control)                                    | true                               | yes                | readable    | `uk-PROBE` / `uk-PROBE`            | `/search?q=test&lr=lang_uk`    |

Both rules were installed in every variant (`getDynamicRules()` returned ids 1 and 2). The
control shows the rules work once host access is held.

## What that means for Movar on Chrome without the grant

| Mechanism                                                                                             | Works?                 | Why                                                                                                                                                                                                                                                                                         |
| ----------------------------------------------------------------------------------------------------- | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Accept-Language header (DNR rule 1)                                                                   | **No**                 | `modifyHeaders` needs explicit host access to the request URL; a scriptable host doesn't count.                                                                                                                                                                                             |
| Google `/search` pre-request rewrite (DNR rule 2)                                                     | **No**                 | `redirect` needs the same access. The content script's `searchParams` rewrite still runs after the page loads.                                                                                                                                                                              |
| Content script: picker / URL-param / hreflang switching and content filtering                         | Yes                    | Scriptable hosts are enough.                                                                                                                                                                                                                                                                |
| Popup hero + toolbar icon                                                                             | Yes                    | They use the content script's `movar:getHidden` answer, not the URL (#640).                                                                                                                                                                                                                 |
| Popup per-site actions: snooze, always skip, report link; the crash screen's "turn off for this site" | Yes, as of this change | The content script now reports its own `location.href` in `HiddenSummary.url`, and `activeTabUrl()` falls back to it when `tab.url` is unreadable.                                                                                                                                          |
| Toolbar icon for a snoozed or exempt site                                                             | Yes, as of this change | `refreshTabIcon` takes the host from `HiddenSummary.url` when the tab URL is unreadable.                                                                                                                                                                                                    |
| Getting the grant from there                                                                          | Yes, as of this change | On such a page the popup shows a site-access prompt: **All sites** requests `<all_urls>`, **This site** requests the page's origin only, and **Deny** stops the prompt on that host (`movar:accessPromptDeclined` in `storage.local`). A grant reloads the tab so the language rules apply. |
| Icon refresh on an SPA navigation (`tabs.onUpdated` `changeInfo.url`)                                 | No                     | Chrome doesn't send `changeInfo.url` without host access. The `status: complete` refresh and the content script's push still run.                                                                                                                                                           |

Firefox without the grant (measured 2026-12-02, Firefox 160) doesn't inject the content
script, so none of the above runs there. The popup shows the "no site access" hero instead.

## Why not add `activeTab`?

`activeTab` would also make `tab.url` readable when the popup opens. But it's a manifest
permission change: it touches the store listings, the permission justifications and the
README badge, and it only covers the tab the user clicked on. The content script already
knows its page's address, so reporting it costs one field and needs no permission.

## Reproducing

1. Write three unpacked extensions (manifest, `sw.js` with the two rules above, a
   `cs.js` that sets `document.documentElement.dataset.cs`). The variants are those in
   the table.
2. Start a `node:http` server on `127.0.0.1:0`. It answers every path with
   `{url, acceptLanguage}`, and `/frame` with an `<iframe src="/echo">`.
3. For each variant: `chromium.launchPersistentContext('', { headless: true, channel:
'chromium', args: ['--disable-extensions-except=<dir>', '--load-extension=<dir>'] })`.
   Then evaluate `permissions.contains`, `getDynamicRules` and `tabs.query` in the service
   worker, `page.goto` the echo page, the frame page and `/search?q=test`, and read
   the echoed header and the final URL.

`channel: 'chromium'` matters: Playwright's default headless shell doesn't load
extensions (see `apps/e2e/src/fixtures/extension.ts`).
