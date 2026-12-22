/**
 * Drives the browser toolbar / action button so it reflects Movar's state on the
 * tab in front of you — the visible half of the popup's status, on the button
 * that opens it.
 *
 * The MV3 service worker has no `OffscreenCanvas`, so it can't rasterise at
 * runtime; instead `scripts/generate-icons.mts` pre-renders each state
 * (`@movar/ui`'s `actionIconSvg`) to packaged PNGs under
 * `src/public/icon/state/`, and this module swaps them per tab via
 * `action.setIcon({ tabId, path })`. State is resolved through the shared
 * `resolveActionIconState`, the same logic the popup uses, so the button and the
 * popup can never disagree.
 *
 * The manifest `default_icon` is Movar's neutral resting icon (a stone ring, no
 * state badge): a tab we haven't resolved yet (or a non-web tab) shows Movar's
 * identity *and a border* — without asserting a specific state, and without ever
 * reading as the border-less brand mark.
 */
import { browser } from 'wxt/browser';
import type { ActionIconState } from '@movar/ui/action-icon-svg';

import { webPageUrl } from './active-tab';
import { concealedCount } from './messaging';
import type { HiddenSummary, MovarMessage } from './messaging';
import { getPauseState, isHostDisabledUntilUpdate, isHostSnoozed } from './pause';
import { getSettings } from './settings';
import { readSiteAccess } from './site-access';
import { resolveActionIconState } from './status-resolver';

/** Forest 700 for the count badge: the theme's DARK accent, not its light one
 *  (`#166534`). The badge has one colour for light and dark toolbars, and the
 *  darker green sinks into a dark toolbar. */
const BADGE_BG = '#15803d';

/** Packaged per-state PNG paths (written by scripts/generate-icons.mts into
 *  `src/public/icon/state/`, served at the extension root). Sizes mirror that
 *  script's `stateIconSizes`. */
function iconPaths(state: ActionIconState): Record<string, string> {
  return {
    '16': `icon/state/${state}-16.png`,
    '32': `icon/state/${state}-32.png`,
    '48': `icon/state/${state}-48.png`,
  };
}

/** Ask a tab's content script what it's currently hiding. Null when nothing
 *  answers (non-web tab, no host access, or the content script hasn't run yet)
 *  — which `resolveActionIconState` reads as the `attention` posture on a web
 *  tab or one Movar has no access to. On a tab
 *  that's still loading that null is a transient, not a real reload prompt; see
 *  the `loading` guard in {@link refreshTabIcon}. */
async function queryHidden(tabId: number): Promise<HiddenSummary | null> {
  try {
    return await browser.tabs.sendMessage(tabId, {
      type: 'movar:getHidden',
    } satisfies MovarMessage);
  } catch {
    return null;
  }
}

/** One-time badge colour. The badge TEXT is set per-tab in {@link refreshTabIcon};
 *  the engine auto-picks a contrasting text colour over this fill. */
export async function initBadgeStyle(): Promise<void> {
  try {
    await browser.action.setBadgeBackgroundColor({ color: BADGE_BG });
  } catch {
    // Non-fatal — the badge still shows with engine defaults.
  }
}

/**
 * Resolve and apply the toolbar icon + native count badge for one tab, from the
 * same inputs the popup composes. `hidden` may be supplied by the content-script
 * push (`movar:hiddenChanged`); when omitted it's pulled for an http tab.
 * Swallows the setIcon race a tab closing mid-resolve throws — a stale tab id
 * isn't worth surfacing.
 *
 * `loading` is the tab's in-flight status: while a tab is still loading its
 * content script hasn't answered yet, so the pull returns null and the state
 * resolves to `attention` (the "reload to activate" posture). That's a transient
 * — the page just hasn't settled — not a real reload prompt, and asserting it
 * mid-load is the red→green flash. So while loading we hold the current icon
 * instead of painting `attention`; the `complete` refresh and the content
 * script's push paint the real state once the page settles. A tab that genuinely
 * needs a reload (installed/updated under an already-open tab) is `complete`, so
 * it still gets `attention`.
 */
export async function refreshTabIcon(
  tabId: number,
  url: string | undefined,
  hidden?: HiddenSummary | null,
  loading = false,
): Promise<void> {
  // A push may supply `hidden`; when it didn't (`undefined`), pull it. The pull
  // runs even without a readable URL: Chromium hides the URL of a tab Movar
  // lacks the optional host grant for, yet still injects the content script
  // there. A non-web tab just fails the message and reads as null.
  const summary = hidden === undefined ? await queryHidden(tabId) : hidden;
  // A readable tab URL is authoritative; an unreadable one (that same
  // Chromium case) falls back to the address the content script reports, so
  // a snoozed or exempt site still reads as such on the toolbar.
  const target = url == null ? webPageUrl(summary?.url) : webPageUrl(url);
  const [settings, pause] = await Promise.all([getSettings(), getPauseState()]);
  const host = target == null ? null : new URL(target).hostname;
  const [snoozedUntil, disabledUntilUpdate] = await Promise.all([
    host == null ? null : isHostSnoozed(host),
    host == null ? false : isHostDisabledUntilUpdate(host),
  ]);
  // Host access matters only when nothing answered — it splits "reload" from
  // "Movar can't see this page" (both `attention`), and makes an unreadable tab
  // Movar has no access to read as `attention` rather than a plain non-web tab.
  const siteAccess = summary == null ? await readSiteAccess(target) : 'unknown';
  const state = resolveActionIconState(
    settings,
    pause.paused,
    summary,
    target,
    snoozedUntil,
    disabledUntilUpdate,
    siteAccess,
  );

  // Don't flash the red `attention` icon at a tab that's merely mid-load (its
  // content script simply hasn't reported yet). Hold the current icon; the
  // settled-state refresh follows. Everything else — including off/paused/exempt,
  // resolved without the content script — paints normally while loading.
  if (loading && state === 'attention') return;

  try {
    await browser.action.setIcon({ tabId, path: iconPaths(state) });
    // Native count badge only in the blocking state; cleared in every other.
    const count = state === 'blocking' && summary ? concealedCount(summary) : 0;
    await browser.action.setBadgeText({ tabId, text: count > 0 ? String(count) : '' });
  } catch {
    // Tab closed / navigated between resolve and apply — the id is now stale.
  }
}

/** Refresh one tab by id (looks up its URL) — for `tabs.onActivated`, which
 *  hands over only the id. */
export async function refreshTabById(tabId: number): Promise<void> {
  try {
    const tab = await browser.tabs.get(tabId);
    await refreshTabIcon(tabId, tab.url, undefined, tab.status === 'loading');
  } catch {
    // Tab vanished before we could read it.
  }
}

/** Refresh the active tab in every window — a global change (settings, pause,
 *  snooze) moved, so the currently-visible icons must catch up. Background tabs
 *  refresh lazily when next activated. */
export async function refreshActiveTabs(): Promise<void> {
  const tabs = await browser.tabs.query({ active: true });
  const pending: Promise<void>[] = [];
  for (const tab of tabs) {
    if (tab.id != null)
      pending.push(refreshTabIcon(tab.id, tab.url, undefined, tab.status === 'loading'));
  }
  await Promise.all(pending);
}
