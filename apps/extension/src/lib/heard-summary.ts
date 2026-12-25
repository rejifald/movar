/**
 * What a tab's page last told the background about itself, kept for the moment a
 * later question to that page goes unanswered.
 *
 * The toolbar reads a tab by asking its content script (`movar:getHidden`). An
 * unanswered question used to mean "no content script here: the tab needs a
 * reload". That holds on a tab Movar has never heard from. It does not hold on a
 * tab whose page has already reported: a question can go unanswered on a page
 * that is alive and still sending its own messages. It was seen in Safari on
 * 2026-12-25 on GitHub, which changes pages without loading a new document: a
 * reload cleared the `!`, and browsing brought it back. Why that question went
 * unanswered is not settled (docs/pitfalls.md, "silent peer"). Whatever the cause,
 * a page that has reported is running, so the last report is remembered here and a
 * silent tab is read from it.
 *
 * A record is used only for the tab it came from, only while that tab is still on
 * the origin that reported it, and only by the Movar version that stored it. It
 * lives in `storage.session`, which outlives a stopped service worker and is
 * emptied when the extension is updated or reloaded. That is the moment a page's
 * content script is orphaned and the tab really does need a reload, so a tab
 * that needs one never has a record to hide behind.
 */
import { browser } from 'wxt/browser';

import { webPageUrl } from './active-tab';
import type { HiddenSummary } from './messaging';

const KEY_PREFIX = 'movar:heard:';

interface HeardRecord {
  summary: HiddenSummary;
  /** Origin of the page that reported `summary`. */
  origin: string;
  /** Movar's version when the report came in. */
  version: string;
}

function keyFor(tabId: number): string {
  return `${KEY_PREFIX}${tabId}`;
}

function originOf(url: string | null | undefined): string | null {
  const page = webPageUrl(url);
  return page == null ? null : new URL(page).origin;
}

/** Movar's own version, or `''` where the manifest can't be read (the static
 *  preview). Two unreadable versions compare equal, which is the old behaviour. */
function movarVersion(): string {
  try {
    return browser.runtime.getManifest().version;
  } catch {
    return '';
  }
}

/** A stored value is only a claim about its shape. */
function isHeardRecord(value: unknown): value is HeardRecord {
  if (typeof value !== 'object' || value === null) return false;
  const { origin, version, summary } = value as Record<string, unknown>;
  return (
    typeof origin === 'string' &&
    typeof version === 'string' &&
    typeof summary === 'object' &&
    summary !== null
  );
}

/**
 * Remember what the page in `tabId` just reported. The origin is the page's own
 * address when it sent one, else the tab's. With neither there is nothing to
 * check a later read against, so nothing is kept. Never throws: a browser without
 * `storage.session` simply remembers nothing, and the toolbar behaves as before.
 */
export async function rememberHeard(
  tabId: number,
  summary: HiddenSummary,
  tabUrl: string | null | undefined,
): Promise<void> {
  const origin = originOf(summary.url) ?? originOf(tabUrl);
  if (origin == null) {
    await forgetHeard(tabId);
    return;
  }
  const record: HeardRecord = { summary, origin, version: movarVersion() };
  const key = keyFor(tabId);
  try {
    // Every tab switch re-reads the same page: an unchanged report is not written
    // again, so it raises no `storage.onChanged` in the extension's other pages.
    const stored = (await browser.storage.session.get(key))[key];
    if (JSON.stringify(stored) === JSON.stringify(record)) return;
    await browser.storage.session.set({ [key]: record });
  } catch {
    // No session storage: nothing is remembered.
  }
}

/**
 * The last report from the page in `tabId`, or null when there is none that still
 * applies: the tab's address is unreadable or on another origin now, or another
 * Movar version stored it. A record that no longer applies is removed.
 */
export async function recallHeard(
  tabId: number,
  tabUrl: string | null | undefined,
): Promise<HiddenSummary | null> {
  const origin = originOf(tabUrl);
  if (origin == null) return null;
  const key = keyFor(tabId);
  let stored: unknown;
  try {
    stored = (await browser.storage.session.get(key))[key];
  } catch {
    return null;
  }
  if (stored === undefined) return null;
  if (!isHeardRecord(stored) || stored.origin !== origin || stored.version !== movarVersion()) {
    await forgetHeard(tabId);
    return null;
  }
  return stored.summary;
}

/** Drop the record of `tabId`: the tab closed, or its report no longer applies. */
export async function forgetHeard(tabId: number): Promise<void> {
  try {
    await browser.storage.session.remove(keyFor(tabId));
  } catch {
    // No session storage: there was nothing to drop.
  }
}
