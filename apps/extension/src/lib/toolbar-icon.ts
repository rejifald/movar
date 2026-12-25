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
 * The manifest `default_icon` is the colour kestrel head with no badge: a tab we
 * haven't resolved yet (or a non-web tab) shows Movar's identity without asserting
 * a specific state. The browser's own badge appears in one state only, `attention`,
 * as a `!`: it covers the bird's beak, so it is kept for the tab that needs a click.
 */
import { browser } from 'wxt/browser';
import type { ActionIconState } from '@movar/ui/action-icon-svg';

import { webPageUrl } from './active-tab';
import { forgetHeard, recallHeard, rememberHeard } from './heard-summary';
import type { HiddenSummary, MovarMessage } from './messaging';
import { getPauseState, isHostDisabledUntilUpdate, isHostSnoozed } from './pause';
import { getSettings } from './settings';
import { readSiteAccess } from './site-access';
import type { SiteAccess } from './site-access';
import { resolveActionIconState } from './status-resolver';

/** Fill of the `!` badge. Copies the theme's `danger`; a literal because one badge has to
 *  read on light and dark toolbars. */
const BADGE_ATTENTION_BG = '#b91c1c';
/** The badge text of the `attention` state: the sign that the tab needs a click. */
const ATTENTION_BADGE_TEXT = '!';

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

/** Set the badge fill once, for every tab: `!` is the only text the badge ever shows.
 *  The engine picks a contrasting text colour over the fill. */
export async function initBadgeStyle(): Promise<void> {
  try {
    await browser.action.setBadgeBackgroundColor({ color: BADGE_ATTENTION_BG });
  } catch {
    // Non-fatal — the badge still shows with engine defaults.
  }
}

/** How long an unanswered pull is held before `attention` is painted. A content script
 *  answered within about 0.2 s of `complete` on a loaded machine (measured: 37, 147 and
 *  196 ms); 1 s covers that with margin and is still short for a tab that really needs
 *  a click. */
const ATTENTION_GRACE_MS = 1000;

/** The pending re-check per tab: at most one, replaced by a newer one and cancelled by
 *  any paint that reaches the tab. Lives only as long as the service worker: if the worker
 *  stops first, the next tab event resolves the tab again. */
const pendingRechecks = new Map<number, ReturnType<typeof setTimeout>>();

function cancelRecheck(tabId: number): void {
  const timer = pendingRechecks.get(tabId);
  if (timer === undefined) return;
  clearTimeout(timer);
  pendingRechecks.delete(tabId);
}

/** Re-read the tab afresh (it may have navigated, be loading, or be gone) and paint
 *  whatever it resolves to. An answer that is still missing is painted as `attention`:
 *  the re-check never schedules another one, or an orphaned tab would never get its sign.
 *  It keeps its entry in `pendingRechecks` while in flight and paints only if the entry is
 *  still its own: any other paint to the tab removes it, so a verdict that was already
 *  stale when the answer came in can't land over a newer state. */
function scheduleRecheck(tabId: number): void {
  cancelRecheck(tabId);
  const timer: ReturnType<typeof setTimeout> = setTimeout(() => {
    void (async () => {
      try {
        const tab = await browser.tabs.get(tabId);
        await resolveAndPaint(tabId, tab.url, undefined, tab.status === 'loading', isCurrent);
      } catch {
        // Tab closed before the re-check — nothing left to paint.
      } finally {
        if (isCurrent()) pendingRechecks.delete(tabId);
      }
    })();
  }, ATTENTION_GRACE_MS);
  const isCurrent = (): boolean => pendingRechecks.get(tabId) === timer;
  pendingRechecks.set(tabId, timer);
}

/**
 * Resolve and apply the toolbar icon + `!` badge for one tab, from the
 * same inputs the popup composes. `hidden` may be supplied by the content-script
 * push (`movar:hiddenChanged`); when omitted it's pulled for an http tab.
 * Swallows the setIcon race a tab closing mid-resolve throws — a stale tab id
 * isn't worth surfacing.
 *
 * `attention` ("this tab needs a click") is only ever the verdict of an unanswered
 * pull, and an unanswered pull is not proof. Two things can stand behind it besides
 * a tab that needs a reload. The page has reported before and this one question
 * went unanswered (seen in Safari, heard-summary.ts): then the tab is read from
 * its last report and never reaches `attention`. Or the content script has not
 * started yet (it answered within ~0.2 s of `complete` when measured). So that
 * verdict is not painted at once. The button keeps what it shows, a `!` already
 * painted included, and one re-check of the tab runs after a grace period; a tab that
 * still doesn't answer then gets its `!`. Any other paint to the tab, the content
 * script's push first of all, cancels the pending re-check so it can't repaint over
 * a newer state. The pending re-check isn't persisted: if the worker stops before it
 * runs, the next tab event resolves the state again.
 *
 * `loading` is the tab's in-flight status: while a tab is still loading its
 * content script hasn't answered either, so `attention` is held without even a
 * re-check; the `complete` refresh and the content script's push paint the real
 * state once the page settles.
 */
export async function refreshTabIcon(
  tabId: number,
  url: string | undefined,
  hidden?: HiddenSummary | null,
  loading = false,
): Promise<void> {
  await resolveAndPaint(tabId, url, hidden, loading, null);
}

/**
 * What a tab's page says about itself, and whether Movar can reach the page.
 *
 * An answer is taken as it is, and remembered. Host access matters only when
 * nothing answered: it splits "reload" from "Movar can't see this page" (both
 * `attention`), and makes an unreadable tab Movar has no access to read as
 * `attention` rather than a plain non-web tab. Silence from a page that has already
 * reported is not a reason to ask for a reload (heard-summary.ts): the tab is read
 * from its last report. Missing access outranks that, because a page Movar can no
 * longer see is not running.
 */
async function summaryAndAccess(
  tabId: number,
  url: string | undefined,
  target: string | null,
  answer: HiddenSummary | null,
): Promise<{ summary: HiddenSummary | null; siteAccess: SiteAccess }> {
  if (answer != null) {
    await rememberHeard(tabId, answer, url);
    return { summary: answer, siteAccess: 'unknown' };
  }
  const siteAccess = await readSiteAccess(target);
  const summary = siteAccess === 'missing' ? null : await recallHeard(tabId, url);
  return { summary, siteAccess };
}

/** The state a tab resolves to, from the same inputs the popup composes. */
async function resolveState(
  tabId: number,
  url: string | undefined,
  hidden: HiddenSummary | null | undefined,
): Promise<{ state: ActionIconState; summary: HiddenSummary | null; isPull: boolean }> {
  // A push may supply `hidden`; when it didn't (`undefined`), pull it. The pull
  // runs even without a readable URL: Chromium hides the URL of a tab Movar
  // lacks the optional host grant for, yet still injects the content script
  // there. A non-web tab just fails the message and reads as null.
  const isPull = hidden === undefined;
  const answer = isPull ? await queryHidden(tabId) : hidden;
  // A readable tab URL is authoritative; an unreadable one (that same
  // Chromium case) falls back to the address the content script reports, so
  // a snoozed or exempt site still reads as such on the toolbar.
  const target = url == null ? webPageUrl(answer?.url) : webPageUrl(url);
  const [settings, pause] = await Promise.all([getSettings(), getPauseState()]);
  const host = target == null ? null : new URL(target).hostname;
  const [snoozedUntil, disabledUntilUpdate] = await Promise.all([
    host == null ? null : isHostSnoozed(host),
    host == null ? false : isHostDisabledUntilUpdate(host),
  ]);
  const { summary, siteAccess } = await summaryAndAccess(tabId, url, target, answer);
  const state = resolveActionIconState(
    settings,
    pause.paused,
    summary,
    target,
    snoozedUntil,
    disabledUntilUpdate,
    siteAccess,
  );
  return { state, summary, isPull };
}

async function paintState(tabId: number, state: ActionIconState): Promise<void> {
  try {
    await browser.action.setIcon({ tabId, path: iconPaths(state) });
    await browser.action.setBadgeText({
      tabId,
      text: state === 'attention' ? ATTENTION_BADGE_TEXT : '',
    });
  } catch {
    // Tab closed / navigated between resolve and apply — the id is now stale.
  }
}

async function resolveAndPaint(
  tabId: number,
  url: string | undefined,
  hidden: HiddenSummary | null | undefined,
  loading: boolean,
  isCurrentRecheck: (() => boolean) | null,
): Promise<void> {
  const { state, summary, isPull } = await resolveState(tabId, url, hidden);

  // Don't flash the red `attention` badge at a tab that's merely mid-load (its
  // content script simply hasn't reported yet). Hold the current icon; the
  // settled-state refresh follows. Everything else — including off/paused/exempt,
  // resolved without the content script — paints normally while loading.
  if (loading && state === 'attention') return;

  // The same transient one step later: the tab is `complete`, but the pull found no
  // content script yet. Hold, and confirm once before asserting a click is needed.
  if (state === 'attention' && isPull && summary == null && isCurrentRecheck == null) {
    scheduleRecheck(tabId);
    return;
  }

  // A re-check superseded while its pull was in flight has nothing to say.
  if (isCurrentRecheck != null && !isCurrentRecheck()) return;

  cancelRecheck(tabId);
  await paintState(tabId, state);
}

/** A tab closed: drop its pending re-check and what its page last reported. */
export async function forgetTab(tabId: number): Promise<void> {
  cancelRecheck(tabId);
  await forgetHeard(tabId);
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
