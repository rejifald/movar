/** Content-script messaging protocols: popup/options ↔ content, and
 *  content → background (the background hosts franc — see lang-detect-bridge). */

import { browser } from 'wxt/browser';
import type { LanguageCode, SnippetItem } from '@movar/lang-detect';
import type { MovarSettings } from '@movar/settings';
import type { ResolvedLocale } from '@movar/i18n/resolve';
import type { CorrectionEvent } from '@movar/events';

/** Summary of what the content script has currently hidden on a tab. */
export interface HiddenSummary {
  /** Unique languages whose picker links/items are currently hidden. */
  languages: LanguageCode[];
  /** Picker containers collapsed because ≤1 language remained. */
  containers: number;
  /** Content cards (feed items, e.g. YouTube) behind a reversible blur curtain. */
  feedCurtained: number;
  /** Content cards fully hidden (display:none) — the harder concealment the
   *  user opted into via 'hide' mode or a curtain's "Hide all". Split from
   *  {@link feedCurtained} so the popup can show what's recoverable in place
   *  versus removed from the page. */
  feedHidden: number;
  /** Detected language of the current page as of the last apply pass, or
   *  null when detection found nothing. Drives the popup hero's "this page
   *  is in X" / "couldn't switch" status — a live read of the tab, not a
   *  cross-site aggregate. */
  pageLang: LanguageCode | null;
  /** True after the user pressed "Show all" — we stop re-hiding until reload. */
  userOverride: boolean;
  /** True when a session-scoped guard is currently suppressing a language switch
   *  on this tab — either the loop guard holds attempt history (a prior redirect
   *  "hiccup") or a live picker choice for this host matches the page language.
   *  Lets the popup offer "Try switching again" only when a retry can actually do
   *  something, vs a site that genuinely serves only a blocked language. */
  switchSuppressed: boolean;
  /** The page's own address (the top frame's `location.href`). The tab's URL
   *  is the first source, but Chromium hides it from an extension that lacks
   *  explicit host access while still injecting the `<all_urls>` content
   *  script, so without the optional grant this is the only way the popup and
   *  toolbar learn which site they act on. Optional: older content scripts
   *  (a tab not reloaded since an update) don't send it. */
  url?: string;
}

/** The shape of a language code: a bare two- or three-letter primary subtag. */
const LANGUAGE_CODE_SHAPE = /^[a-z]{2,3}$/;

function isLanguageCode(value: unknown): value is LanguageCode {
  return typeof value === 'string' && LANGUAGE_CODE_SHAPE.test(value);
}

/** A content script's reply with only well-formed language codes in it. The
 *  popup renders these, and the values started out as text on the page. */
export function checkedHiddenSummary(reply: HiddenSummary | null): HiddenSummary | null {
  if (reply == null) return null;
  return {
    ...reply,
    languages: reply.languages.filter((code) => isLanguageCode(code)),
    pageLang: isLanguageCode(reply.pageLang) ? reply.pageLang : null,
  };
}

/** True when the content script has concealed anything on the tab — blocked
 *  picker languages, collapsed containers, or blurred feed cards. Shared by the
 *  popup hero (`resolveHero`) and the hidden-content panel so the "is anything
 *  hidden?" test stays a single expression in one place. */
export function hasConcealment(hidden: HiddenSummary): boolean {
  return (
    hidden.languages.length > 0 ||
    hidden.containers > 0 ||
    hidden.feedCurtained > 0 ||
    hidden.feedHidden > 0
  );
}

/** Tier-7 whole-page language detection, served by the background-worker franc.
 *  Response: `DetectedLanguage | null` (from @movar/lang-detect). */
export interface DetectTextMessage {
  type: 'movar:detectText';
  text: string;
  maxChars?: number;
}

/** Batched per-snippet classification for the content filter — the worker runs
 *  the full classifier (rungs 1–3, franc + the language profiles) over each
 *  card against the candidate languages, so neither the profiles nor franc ship
 *  in the content bundle. Each item is a card's text plus, for a page-declared
 *  node, its declared language: declared items are fused (declaration + text),
 *  the rest run the text-only rung classifier. One verdict (or null) per item,
 *  in order.
 *  Response: `(SnippetVerdict | FusedVerdict | null)[]` (from @movar/lang-detect). */
export interface ClassifySnippetsMessage {
  type: 'movar:classifySnippets';
  items: SnippetItem[];
  candidateCodes: LanguageCode[];
}

/** Wake the background worker and force franc's tables to load (cold-start
 *  mitigation). Fire-and-forget; no meaningful response. */
export interface WarmFrancMessage {
  type: 'movar:warmFranc';
}

/** Fetch the active locale's content-script curtain strings from the worker,
 *  which hosts every catalogue — so the content script ships only its English
 *  fallback, not every locale. Response: `ContentStrings` (the serializable data
 *  shape, from i18n/content-strings). */
export interface ContentStringsMessage {
  type: 'movar:contentStrings';
  locale: ResolvedLocale;
}

/** Content → background: the empty-results retry is about to navigate to the
 *  same query with the `lr` filter deliberately dropped, to escape a
 *  server-side session pin (docs/google-search-url-params.md, finding #1). The
 *  Google /search DNR redirect rule (lib/dnr.ts) would otherwise re-add `lr` at
 *  the network layer — it has no view of the content-script loop-guard that
 *  suppresses the *content* rewrite — and bounce the retry back to the pinned
 *  zero-result URL. This asks the background to suspend that rule so the lr-less
 *  navigation survives. Awaited (the nav waits until the rule is down) but
 *  otherwise fire-and-forget: the background auto-restores the rule via a timed
 *  alarm, so the suspension self-heals even if this tab never reports back.
 *  The reply is this retry's hold on the suspension (a string). */
export interface SuspendGoogleRedirectMessage {
  type: 'movar:suspendGoogleRedirect';
}

/** Content → background: the retry that got `hold` from
 *  {@link SuspendGoogleRedirectMessage} will not navigate. The rule comes back
 *  now instead of on the alarm, unless another tab's retry still holds it. */
export interface ReleaseGoogleRedirectMessage {
  type: 'movar:releaseGoogleRedirect';
  hold: string;
}

/** Content → background: the tab's concealment settled or changed (an apply pass
 *  hid/revealed cards, an infinite-scroll feed added more, or the user pressed
 *  "Show everything"). Fire-and-forget, deduped content-side by concealment
 *  count. Lets the background flip the toolbar icon to `blocking` the moment concealment lands — the `getHidden` pull on tab
 *  events can fire before the content script has finished concealing. Carries the
 *  fresh summary so the background needn't round-trip back. */
export interface HiddenChangedMessage {
  type: 'movar:hiddenChanged';
  summary: HiddenSummary;
}

/** Content → background: append correction event(s) to the rolling on-device
 *  insights log. The background service worker is a SINGLE extension-wide
 *  instance, so routing every append here — behind an internal serialization
 *  queue (see events.ts `appendCorrectionEventsSerialized`) — is what removes the
 *  cross-tab lost-update race (#310): two tabs' content scripts are separate
 *  instances, so a per-tab read-modify-write of the shared `storage.local` can
 *  interleave (A get, B get, A set, B set → A's append lost) and no in-tab guard
 *  can serialize across them. Fire-and-forget from the content side (a stats
 *  log); the worker replies once the write settles but the sender ignores it. */
export interface LogCorrectionsMessage {
  type: 'movar:logCorrections';
  events: CorrectionEvent[];
}

/** What one click changes in the settings: only the fields it stands for, so
 *  applying it leaves everything else at its latest stored value. `blocked` is
 *  derived from `priority` and `schemaVersion` is managed, so neither is here.
 *  Applying the same change twice gives the same result. */
export interface SettingsChange extends Partial<
  Pick<MovarSettings, 'enabled' | 'priority' | 'contentModification' | 'concealMode' | 'uiLanguage'>
> {
  /** Entries rather than the whole list, so one added elsewhere survives. */
  allowlist?: { add: string[]; remove: string[] };
}

/** Popup/options/content → background: apply one settings change on the
 *  worker's settings queue (settings-bootstrap.ts `updateSettings`). A page
 *  can't join that queue, and writing the object it read earlier would revert
 *  whatever landed since (#629). Response: {@link WriteReply}. */
export interface UpdateSettingsMessage {
  type: 'movar:updateSettings';
  change: SettingsChange;
}

/** Popup → background: snooze `host` until an epoch-ms time, or end its snooze
 *  (`null`), on the queue the worker's expiry sweep uses (pause.ts). An absolute
 *  time, so storing it twice is harmless. Response: {@link WriteReply}. */
export interface SetSnoozeMessage {
  type: 'movar:setSnooze';
  host: string;
  until: number | null;
}

/** The worker's answer to a write request. Anything other than `ok: true`
 *  means the change is not known to be stored. */
export interface WriteReply {
  ok: boolean;
}

/** Message protocol across the content script, popup/options, and background.
 *  getHidden/restoreHidden/retrySwitch are popup→content (tabs.sendMessage);
 *  detectText/classifySnippets/warmFranc/contentStrings/logCorrections are
 *  content→background (runtime.sendMessage); updateSettings and setSnooze go to
 *  the background from any page. Each listener ignores the types it doesn't
 *  own. */
export type MovarMessage =
  | { type: 'movar:getHidden' }
  | { type: 'movar:restoreHidden' }
  | { type: 'movar:retrySwitch' }
  | DetectTextMessage
  | ClassifySnippetsMessage
  | WarmFrancMessage
  | ContentStringsMessage
  | SuspendGoogleRedirectMessage
  | ReleaseGoogleRedirectMessage
  | HiddenChangedMessage
  | LogCorrectionsMessage
  | UpdateSettingsMessage
  | SetSnoozeMessage;

/** How long a page waits for the worker to store a change before it writes the
 *  change itself. Long enough for a cold worker start, short enough that a click
 *  that ends in a tab reload doesn't feel stuck. */
const WRITE_REPLY_TIMEOUT_MS = 2000;

/**
 * Ask the worker to store something. Resolves true only on a success reply;
 * false when the message is rejected, answered with anything else, or not
 * answered in time, and the caller then writes directly. The worker may still
 * store a request that timed out, so what is sent must be safe to apply twice.
 *
 * The message is posted before this returns, so a popup that closes right after
 * a click has already handed the change over.
 */
export async function requestWorkerWrite(
  message: UpdateSettingsMessage | SetSnoozeMessage,
): Promise<boolean> {
  const send = async (): Promise<boolean> => {
    const reply: unknown = await browser.runtime.sendMessage(message);
    return (reply as WriteReply | null | undefined)?.ok === true;
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => {
      resolve(false);
    }, WRITE_REPLY_TIMEOUT_MS);
  });
  try {
    return await Promise.race([send(), timeout]);
  } catch {
    // No receiver, or this page's extension context is gone.
    return false;
  } finally {
    clearTimeout(timer);
  }
}
