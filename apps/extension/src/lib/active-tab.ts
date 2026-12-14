import { browser } from 'wxt/browser';
import type { HiddenSummary, MovarMessage } from './messaging';

/** The active tab's id, or `undefined` when there isn't one. Shared by every
 *  handler that needs to target "the tab the popup was opened over." */
export async function activeTabId(): Promise<number | undefined> {
  const tabs = await browser.tabs.query({ active: true, currentWindow: true });
  return tabs[0]?.id;
}

/** `url` when it's an http(s) page worth acting on, else null: chrome://, the
 *  Web Store, the new-tab page, and PDF/file viewers all read as null. Shared
 *  by the popup and the toolbar icon so both gate a page the same way. */
export function webPageUrl(url: string | null | undefined): string | null {
  return url != null && /^https?:/i.test(url) ? url : null;
}

/** The page URL a tab's content script reports, or null when nothing answers
 *  (non-web tab, a tab Movar can't run on, or a content script from before an
 *  update that doesn't report it). */
async function contentScriptUrl(tabId: number): Promise<string | null> {
  try {
    const summary: HiddenSummary | null | undefined = await browser.tabs.sendMessage(tabId, {
      type: 'movar:getHidden',
    } satisfies MovarMessage);
    return webPageUrl(summary?.url);
  } catch {
    return null;
  }
}

/** The active tab's URL, but only when it's an http(s) page worth acting on
 *  (see {@link webPageUrl}).
 *
 *  Movar holds no `tabs` permission, so `tab.url` is readable only where it
 *  has host access. Chromium without the optional `<all_urls>` grant hides the
 *  URL yet still injects the content script (verified in Chromium 148,
 *  docs/site-access-without-grant.md), so an unreadable URL falls back to the
 *  address the content script reports. Without it the popup's per-site actions
 *  (snooze, always skip, report) had no site to act on and disappeared. A
 *  readable URL is authoritative: a chrome:// tab stays null. */
export async function activeTabUrl(): Promise<string | null> {
  const tabs = await browser.tabs.query({ active: true, currentWindow: true });
  const tab = tabs[0];
  if (tab == null) return null;
  if (tab.url != null) return webPageUrl(tab.url);
  return tab.id == null ? null : contentScriptUrl(tab.id);
}

/** Reload the active tab so the content script runs / re-runs with whatever
 *  setting just changed, then close the popup — the user reopens to see the
 *  refreshed state. Module-scoped: closes over no component state, so it's
 *  safe to call from a crashed component tree (the popup's crash fallback
 *  uses this directly rather than routing through the tree that just threw). */
export async function reloadActiveTab(): Promise<void> {
  const id = await activeTabId();
  if (id !== undefined) {
    try {
      await browser.tabs.reload(id);
    } catch {
      // chrome:// / store tabs can't always be reloaded by the extension; the
      // setting change still persisted, so Movar runs on the next web page.
    }
  }
  window.close();
}
