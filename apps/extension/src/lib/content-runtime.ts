import { browser } from 'wxt/browser';
import type { ContentScriptContext } from 'wxt/utils/content-script-context';
import type { CorrectionEvent } from '@movar/events';
import type { MovarSettings } from '@movar/settings';
import type { HiddenSummary, MovarMessage } from './messaging';
import { chromeAiEngine, detectLanguageFromTextWith } from '@movar/lang-detect';
import type { LanguageCode } from '@movar/lang-detect';
import { backgroundFrancEngine, warmBackgroundFranc } from './lang-detect-bridge';
import { getLocaleParamForHost, getRuleForHost } from '../sites/registry';
import { logCorrection, logCorrections } from './events';
import { findLanguagePickers } from '@movar/lang-pickers/extract';
import { buildPickerModel } from '@movar/lang-pickers/build-model';
import type { Picker } from '@movar/lang-pickers/types';
import {
  detectPageLanguageFromModel,
  languageFromHtmlLang,
  languageFromSelfHreflang,
} from '@movar/page-language';
import { sampleVisibleText } from './page-text';
import { onPauseStorageChange } from './pause';
import type { StoredPauses } from './pause';
import type { ContentCorrection, ContentModificationContext } from '../dynamic/features/conceal';
import type { ProvisionedContentPresenter } from '../dynamic/features/curtain-ui';
// Import the pure resolver from the `/resolve` subpath, NOT the package barrel:
// the barrel (index.tsx) pulls in the en/uk message catalogues and the React
// I18nProvider, which esbuild can't tree-shake out of the always-on content
// bundle — that blows the content.js size budget (wxt.config's bundle-guard).
import { contentLocaleChanged, resolveLocale } from '@movar/i18n/resolve';
import { provisionCapabilities } from './capability-loader';
import type { ConcealFeatureModule, ProvisionedCapabilityModules } from './capability-loader';
import { resolveNeeds } from './capabilities';
import type { CapabilityNeeds } from './capabilities';
import { reactToSettingsChange } from './settings-reaction';
import { createApplyPass } from './apply-pass';
import { isCloudflareChallenge } from './challenge-page';
import type { IsCurrent } from './apply-pass';
import { clearAttempt, getAttemptedUrls, isAttemptedUrl, markAttempt } from './loop-guard';
import { clearPickerChoice, getPickerChoice, recordPickerChoice } from './session-choice';
import { createSettingsWriter, onSettingsChange } from './settings';
import {
  IDLE_REASONS,
  isOffBySettings,
  LIVE_REASONS,
  onStandDownChange,
  readStandDown,
  standDownFor,
  standDownStateFrom,
} from './stand-down';
import type { StandDownState } from './stand-down';
import { applyStrategy, isInSearchParamsScope } from './strategy';
import type { StrategyContext } from './strategy';
import { pickerChoiceForTarget } from './picker-click';
import { buildHiddenSummary } from './hidden-summary';
import { attemptLanguageSwitch, tryBlockedLocaleParam } from './language-switch';
import type { LanguageSwitchDeps } from './language-switch';
import { trySatisfyLanguageGate } from './language-gate';
import type { LanguageGateDeps } from './language-gate';
import { isGateSatisfied, markGateSatisfied } from './gate-latch';
import { maybeScheduleEmptyResultsRetry } from './empty-results-retry';
import type { EmptyResultsRetryDeps } from './empty-results-retry';
import { CAPABILITY_GAP_ATTR, isMovarOwnedMutation } from './movar-markers';
import { announce, teardownLiveRegion } from './live-region';
import {
  getContentMessages,
  isContentMessagesLoaded,
  loadContentMessages,
  setContentLocale,
} from './i18n/content';
import type { ResolvedLocale } from '@movar/i18n/resolve';

/** True after the user clicks "Show all" — stops the MutationObserver from
 *  re-hiding the picker items we just restored. Resets on page reload. */
let userOverride = false;

/** True once the enforce-mode ladder has reached a verdict at least once for
 *  the current page/pathname lineage. A repeat tick — the MutationObserver,
 *  or a same-path `wxt:locationchange` from the page's OWN history.replaceState
 *  calls — passes this down (as `ignoreStripParamsForTrigger`) so the ladder
 *  stops treating a strip-listed token's mere reappearance as reason enough to
 *  force another real navigation. Needed because some pages (Google's AI Mode
 *  chat) reissue their own opaque tokens (`sei`) via replaceState on every
 *  turn — without this, the strip tier would force a fresh `location.replace`
 *  on every turn, aborting the in-progress chat (the reported crash/refresh
 *  loop). A genuine `params` (hl/lr) drift still forces a rewrite regardless.
 *  Reset alongside userOverride/clearAttempt on a genuine pathname change. */
let enforceCheckedOnce = false;

/** The URL this document last COMMITTED to, as far as the route-change handler
 *  knows: the page URL when the location listener installs, then every URL
 *  {@link applyRouteChange} ran for. It replaces the watcher's `oldUrl` as the
 *  "where were we" side of every reset comparison, because WXT's watcher
 *  advances its `lastUrl` on EVERY `navigate` event — including Movar's own
 *  cross-document `location.replace`, which never commits in this document.
 *  A same-URL `replaceState` arriving after that (Next.js's router does one on
 *  hydration) then reports a phantom `/ → /ru` "path change", whose reset wiped
 *  the loop guard the replace had just armed and looped the redirect forever
 *  (docs/pitfalls.md §5). Null until the first install/dispatch. */
let committedHref: string | null = null;

/** Loaded structural concealment facade. It is separate from the optional
 *  presenter: hide mode needs this module but must not load curtain UI bytes. */
let concealModule: ConcealFeatureModule | null = null;

/** Live curtain/tooltip presenter, only while the current capability set needs
 *  `features/curtain-ui.js`. Revocation tears down its page-mode watcher and
 *  presentation DOM. */
let activePresenter: ProvisionedContentPresenter | null = null;

/** Picker containers found on the most recent applyOnce pass. The capture-
 *  phase click listener consults this to decide whether a click is on a real
 *  language picker (and therefore an intent to switch this site to that
 *  language) versus an incidental link that happens to classify as a
 *  language — a blog post titled "Read in Russian", a `?lang=ru` deep link.
 *  WeakSet, so removed containers don't pin DOM nodes in memory. */
const knownPickerContainers = new WeakSet<HTMLElement>();

/** True while Movar is itself driving a picker click via tryPickerRedirect's
 *  button branch. The capture-phase listener checks this to avoid recording
 *  "user picked X" when Movar is the one synthesising the click — the user
 *  hasn't expressed any preference, we're just routing them to their global
 *  priority language. Anchor-based pickers go through location.replace and
 *  never fire a click, so the flag is only meaningful for the button branch. */
let movarSimulatedClick = false;

/** True once a trusted pointer/key event has reached the page. Gate satisfaction
 *  (`language-gate.ts`) is restricted to the pre-interaction window: a gate is up
 *  before anyone touches anything, whereas a mobile nav drawer or an expanded
 *  language menu — both also fixed, full-viewport boxes containing a picker —
 *  only exist because the visitor opened them. Never reset: staying latched is
 *  the safe direction, and a real navigation reloads the content script anyway. */
let userInteracted = false;

function rememberPickerContainers(pickers: Picker[]): void {
  for (const p of pickers) knownPickerContainers.add(p.container);
}

/** Capture-phase click handler. Records the language the user chose when a
 *  click lands inside a known picker container (the decision lives in
 *  `pickerChoiceForTarget`). Capture phase so we run before the site's own
 *  picker handlers — they typically navigate via location.assign, which would
 *  lose our chance to record. The handler does NOT preventDefault; the site's
 *  navigation is exactly what we want to follow. The recorded choice is then
 *  consulted by the next applyOnce on the destination page. */
function handlePickerClickCapture(e: MouseEvent): void {
  if (movarSimulatedClick) return;
  const target = e.target instanceof Element ? e.target : null;
  const lang = pickerChoiceForTarget(target, knownPickerContainers);
  if (lang == null) return;
  recordPickerChoice(location.hostname, lang);
}

function getHiddenSummary(): HiddenSummary {
  return buildHiddenSummary(document, {
    pageLang: lastPageLang,
    userOverride,
    switchSuppressed: isSwitchSuppressed(),
    url: location.href,
  });
}

/** True when a session-scoped guard would currently block a language switch on
 *  this page: the loop guard holds attempt history (a prior redirect "hiccup"),
 *  or a live picker choice for this host matches the detected page language. The
 *  popup shows "Try switching again" only in this state — on a site that simply
 *  serves a blocked language with no way out, nothing is suppressed and no retry
 *  is offered. */
function isSwitchSuppressed(): boolean {
  return (
    getAttemptedUrls().length > 0 ||
    (lastPageLang != null && getPickerChoice(location.hostname) === lastPageLang)
  );
}

/** The concealment signature last pushed to the background — the four hidden
 *  counts, the only inputs the toolbar icon derives from (page
 *  language doesn't change the icon: served/clean/blocked all read as "on").
 *  Lets {@link notifyHiddenChanged} skip a push when nothing icon-relevant moved. */
let lastHiddenPushSig = '';

/** Push this tab's concealment to the background so it flips the toolbar icon to
 *  `blocking` the moment concealment settles
 *  — the background's `getHidden` pull on tab events can fire before the content
 *  script has finished concealing. Fire-and-forget + deduped, so a feed's
 *  repeated apply ticks don't spam the worker. */
function notifyHiddenChanged(): void {
  const summary = getHiddenSummary();
  const sig = `${summary.languages.length}|${summary.containers}|${summary.feedCurtained}|${summary.feedHidden}`;
  if (sig === lastHiddenPushSig) return;
  lastHiddenPushSig = sig;
  void browser.runtime
    .sendMessage({ type: 'movar:hiddenChanged', summary } satisfies MovarMessage)
    .catch(() => {
      // No receiver (worker briefly asleep / teardown) — the background's tab
      // listeners re-resolve on the next tab event, so a dropped push self-heals.
    });
}

/** "Show everything on this page" — reveal every concealed card and undo all
 *  picker/content hides. Sets the page-scoped override so the MutationObserver
 *  stops re-hiding what we just restored; the content-modification facade owns
 *  the reveal-then-teardown ordering. */
function restoreAll(): void {
  // The pass that follows an overtaken one does nothing while the override is on.
  applyPass.supersede();
  userOverride = true;
  // No-op when the conceal chunk was never loaded: nothing can be concealed unless
  // applyContentModification ran, and that is the only thing that loads the chunk.
  if (concealModule) {
    concealModule.revealAllContent(activePresenter ?? undefined);
    // Announce the reveal to assistive tech (polite, debounced); only meaningful
    // when something was actually concealed, which is exactly when concealModule
    // is loaded.
    announce(getContentMessages().liveRegion.revealed);
  }
  revokePresenter();
  // Reveal dropped the concealment to zero — tell the background so the toolbar
  // leaves `blocking`.
  notifyHiddenChanged();
}

/** Resolved locale most recently pushed into the content-script i18n module, so
 *  we don't re-fetch the catalogue every tick. `null` until the first conceal
 *  pass. */
let contentLocaleApplied: ResolvedLocale | null = null;

/** The in-flight {@link loadContentMessages} call for `contentLocaleApplied`, if
 *  any. ensureContentLocale fires this without awaiting it (hide mode has no
 *  natural await point), so back-to-back applyOnce ticks could otherwise race a
 *  second sendMessage before the first settles; caching the promise here dedupes
 *  that instead. Cleared once the call settles, success or failure — on failure
 *  that reopens the retry window (the point of #316); on success
 *  {@link isContentMessagesLoaded} then short-circuits ensureContentLocale before
 *  this is ever consulted again. */
let contentMessagesLoad: Promise<void> | null = null;

/** True when ensureContentLocale should skip (re)loading: a load for the current
 *  locale is already in flight, or the catalogue already loaded successfully.
 *  False — nothing attempted yet, or the last attempt failed — means it should
 *  (re)try. */
function shouldSkipContentMessagesLoad(): boolean {
  return contentMessagesLoad != null || isContentMessagesLoaded();
}

/** Make sure the content-script string catalogue matches the user's locale
 *  before we announce or conceal. The curtain presenter does this too in curtain
 *  mode, but hide mode has no presenter — so without this the live-region
 *  announcement would fall back to English for a Ukrainian user hiding content.
 *  Guarded so it only (re)fetches when the resolved locale actually changes, or
 *  the previous fetch for this locale hasn't succeeded yet — a failed load must
 *  not be memoized as final, or hide mode's live-region strings stay pinned to
 *  English for the page's life (#316). */
function ensureContentLocale(settings: MovarSettings): void {
  const locale = resolveLocale(settings.uiLanguage, browser.i18n.getUILanguage());
  if (locale !== contentLocaleApplied) {
    contentLocaleApplied = locale;
    setContentLocale(locale);
    contentMessagesLoad = null;
  } else if (shouldSkipContentMessagesLoad()) {
    return;
  }
  contentMessagesLoad = loadContentMessages().finally(() => {
    contentMessagesLoad = null;
  });
}

function revokePresenter(): void {
  activePresenter?.teardown();
  activePresenter = null;
}

function teardownContentModification(): void {
  if (concealModule) concealModule.teardownContentModification(activePresenter ?? undefined);
  revokePresenter();
  // Concealment is gone — drop the polite live region so a quiet page holds none.
  teardownLiveRegion();
}

async function provisionPresenter(
  settings: MovarSettings,
  presenterModule: Awaited<ReturnType<typeof provisionCapabilities>>['presenter'],
): Promise<ProvisionedContentPresenter | null> {
  const locale = resolveLocale(settings.uiLanguage, browser.i18n.getUILanguage());
  if (activePresenter) {
    await activePresenter.setLocale(locale);
    return activePresenter;
  }
  if (!presenterModule) return null;
  try {
    activePresenter = await presenterModule.createContentPresenter({
      host: location.hostname,
      locale,
    });
  } catch {
    activePresenter = null;
  }
  return activePresenter;
}

function rememberConcealModule(mod: ConcealFeatureModule | null): ConcealFeatureModule | null {
  const next = mod ?? concealModule;
  if (next) concealModule = next;
  return next;
}

function revokePresenterWhenUnneeded(needs: CapabilityNeeds): void {
  if (needs.presenter === null) revokePresenter();
}

/**
 * Stamp (or clear) the {@link CAPABILITY_GAP_ATTR} sentinel on `<html>` for this
 * tick: which of the chunks concealment CANNOT run without — the conceal facade
 * and, on a site that has one, its page-content model — were needed and did not
 * load. Cleared as soon as a later tick provisions them, so the mark always
 * describes the page's current state rather than its worst moment.
 *
 * `conceal` is the module AFTER {@link rememberConcealModule}'s fallback, so a
 * tick whose import failed but that still holds an earlier one is correctly not
 * flagged — nothing is broken there.
 *
 * The presenter is excluded on purpose: a missing curtain chunk degrades to a
 * hard hide (see attachBlurCurtain), which is a visible, working outcome — not
 * the silent nothing this sentinel exists to expose.
 */
export function markCapabilityGap(
  needs: CapabilityNeeds,
  conceal: ConcealFeatureModule | null,
  model: ProvisionedCapabilityModules['model'],
  root: Element = document.documentElement,
): void {
  const missing: string[] = [];
  if (needs.conceal !== null && conceal === null) missing.push(needs.conceal);
  if (needs.model !== null && model === null) missing.push(needs.model);
  if (missing.length === 0) root.removeAttribute(CAPABILITY_GAP_ATTR);
  else root.setAttribute(CAPABILITY_GAP_ATTR, missing.join(' '));
}

async function resolvePresenterForNeeds(
  settings: MovarSettings,
  needs: CapabilityNeeds,
  presenterModule: ProvisionedCapabilityModules['presenter'],
): Promise<ProvisionedContentPresenter | undefined> {
  if (needs.presenter === null) return undefined;
  return (await provisionPresenter(settings, presenterModule)) ?? undefined;
}

function presentationContext(
  needs: CapabilityNeeds,
  presenter: ProvisionedContentPresenter | undefined,
): Partial<Pick<ContentModificationContext, 'presenter' | 'cleanupPresenter'>> {
  if (presenter) return { presenter };
  if (needs.presenter === null && activePresenter) return { cleanupPresenter: activePresenter };
  return {};
}

async function buildContentModificationContext(
  settings: MovarSettings,
  needs: CapabilityNeeds,
  modules: ProvisionedCapabilityModules,
  pageLang: LanguageCode | null,
  target: LanguageCode | undefined,
  pickers: Picker[],
  isCurrent: IsCurrent,
): Promise<ContentModificationContext> {
  const presenter = await resolvePresenterForNeeds(settings, needs, modules.presenter);
  return {
    settings,
    pageLang,
    target,
    pickers,
    model: modules.model?.extract(document) ?? null,
    onHideAll: () => void persistConcealHide(),
    // Lets the content (card) pass detect — after its async classify round-trip
    // inside applyContentModification — that a settings change or "Show
    // everything" superseded this tick, and bail before re-concealing cards the
    // user just revealed.
    isStale: () => !isCurrent(),
    ...presentationContext(needs, presenter),
  };
}

const settingsWriter = createSettingsWriter();

/** Persist 'hide' as the standing conceal-mode preference — invoked by a blur
 *  curtain's "Hide all" action via the content-modification context. Sends just
 *  this one field to the worker's settings queue, so it can't clobber an
 *  unrelated change. The storage-change listener mirrors the new mode back into this page
 *  (settings-reaction → re-apply); the curtain action already escalated the
 *  visible cards synchronously, so this just makes the choice durable. */
async function persistConcealHide(): Promise<void> {
  await settingsWriter.change({ concealMode: 'hide' });
}

/** Partial strategy context that wires the loop guard into hreflang
 *  navigation. `applyStrategy` merges this onto its default DOM-bound
 *  context, so we only override the predicate without restating every
 *  side-effect surface. */
const loopGuardCtx: Partial<StrategyContext> = { isAttemptedUrl };

/** Engine that drove the current applyOnce tick's pageLang detection, or
 *  null when detection came from a sync tier. Set at the top of applyOnce
 *  and consumed by record() so any correction this tick produces carries
 *  the engine in CorrectionEvent.detectionEngine. */
let currentDetectionEngine: string | null = null;

/** Language detected on the most recent applyOnce pass, surfaced to the popup
 *  via getHiddenSummary so the hero can report "this page is in X" without the
 *  popup re-running detection. Updated each tick; survives early-return ticks
 *  (userOverride) with its last value, which is the right "what's on screen now"
 *  answer. Module-level for the same reason `settings` is — the message bridge
 *  reads it synchronously when the popup asks. */
let lastPageLang: LanguageCode | null = null;

function buildCorrectionEvent(
  mechanism: CorrectionEvent['mechanism'],
  fromLang: LanguageCode,
  toLang: LanguageCode,
): CorrectionEvent {
  const event: CorrectionEvent = {
    timestamp: Date.now(),
    domain: location.hostname,
    mechanism,
    fromLang,
    toLang,
  };
  if (currentDetectionEngine != null) event.detectionEngine = currentDetectionEngine;
  return event;
}

async function record(
  mechanism: CorrectionEvent['mechanism'],
  fromLang: LanguageCode,
  toLang: LanguageCode,
): Promise<void> {
  await logCorrection(buildCorrectionEvent(mechanism, fromLang, toLang));
}

/** Batch-log the corrections from one content-modification pass (all 'dom'
 *  mechanism) in a single serialized write. */
async function recordContentCorrections(corrections: readonly ContentCorrection[]): Promise<void> {
  await logCorrections(corrections.map((c) => buildCorrectionEvent('dom', c.fromLang, c.toLang)));
}

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function whenDomReady(): Promise<void> {
  if (document.readyState !== 'loading') return;
  return new Promise((resolve) => {
    document.addEventListener(
      'DOMContentLoaded',
      () => {
        resolve();
      },
      { once: true },
    );
  });
}

/** The side-effect surface the language-switch ladder runs against, bound to the
 *  live content-script state: the loop guard, the correction log, the page's
 *  `location`, and the simulated-click flag. The ladder itself (enforce → rule →
 *  hreflang → picker) lives in the unit-tested `lib/language-switch` module; this
 *  object is the only place those effects are wired to real browser/page state. */
const switchDeps: LanguageSwitchDeps = {
  isAttemptedUrl,
  markAttempt,
  record,
  applyStrategy,
  loopGuardCtx,
  // Only the page's OWN declarations — never the picker tier, whose inference is
  // exactly what this interlock is there to overrule.
  declaredLanguage: () =>
    languageFromHtmlLang(document) ?? languageFromSelfHreflang(document, location.href),
  // Lazy accessors, not a captured `location` reference: this object is built at
  // module load, and the page `location` global only exists in the content
  // script's browser context (WXT's Node-side entrypoint analysis would throw
  // "location is not defined" on an eager capture).
  location: {
    get href(): string {
      return location.href;
    },
    replace: (url: string): void => {
      location.replace(url);
    },
    reload: (): void => {
      location.reload();
    },
  },
  setSimulatedClick: (active) => {
    movarSimulatedClick = active;
  },
};

/** Side effects the language-gate pass reaches for. Same injection shape as
 *  {@link switchDeps}: the decision logic stays testable without a page. */
const gateDeps: LanguageGateDeps = {
  currentUrl: () => location.href,
  hasUserInteracted: () => userInteracted,
  isSatisfied: () => isGateSatisfied(location.hostname),
  markSatisfied: () => markGateSatisfied(location.hostname),
  sessionChoice: () => getPickerChoice(location.hostname),
  setSimulatedClick: (active) => {
    movarSimulatedClick = active;
  },
  // 'redirect' rather than 'dom': the click hands control to the site's own
  // switcher and the page navigates, which is what tryButtonRedirect already
  // logs for the other synthetic-click path.
  record: async (fromLang, toLang) => {
    await record('redirect', fromLang, toLang);
  },
};

/** The worker's reply, or null when it cannot be reached (SW mid-teardown, etc.).
 *  The retry then navigates anyway: without the suspend the DNR rule may re-add
 *  the filter param, no worse than before that guard existed. */
async function askWorker(message: MovarMessage): Promise<unknown> {
  try {
    return await browser.runtime.sendMessage(message);
  } catch {
    return null;
  }
}

/** Side-effect surface for the empty-results retry (see
 *  `lib/empty-results-retry.ts`), minus the per-tick `isActive` staleness
 *  check — applyOnceInner spreads that in, since each pass has its own. DOM
 *  reads live inside function bodies for the same reason switchDeps' `location`
 *  accessors do (WXT's Node-side entrypoint analysis would throw on an eager
 *  capture). */
const emptyRetryDeps: Omit<EmptyResultsRetryDeps, 'isActive'> = {
  // One slot per page: the content script's module lifetime.
  pending: { href: null },
  location: switchDeps.location,
  countMatches: (selector) => document.querySelectorAll(selector).length,
  whenSettled: (fn) => {
    // 'complete' means window `load` already fired — run now; otherwise wait
    // for it so the confirming count sees the fully rendered document.
    if (document.readyState === 'complete') {
      fn();
      return;
    }
    globalThis.addEventListener('load', fn, { once: true });
  },
  isAttemptedUrl,
  markAttempt,
  record,
  suspendRedirect: async () => {
    const hold = await askWorker({ type: 'movar:suspendGoogleRedirect' });
    return () => {
      if (typeof hold === 'string') void askWorker({ type: 'movar:releaseGoogleRedirect', hold });
    };
  },
};

/** ms allotted to the tier-7 async engine call. Aborts the orchestrator's
 *  await; in-flight engine work (especially chrome-ai's first session
 *  warmup) keeps running past the deadline so the next applyOnce tick reuses
 *  the warm session. See docs/on-device-language-detection.md (Concurrency). */
const TIER7_TIMEOUT_MS = 150;

/** Tier-7 engine roster. chrome-ai runs in-page — its
 *  LanguageDetector API is a window global absent in service workers — then
 *  franc, which now runs in the background worker (backgroundFrancEngine just
 *  messages it). No franc tables in the content bundle: the roster is built from
 *  the franc-free barrel plus the messaging bridge. */
const TIER7_ENGINES = [chromeAiEngine, backgroundFrancEngine];

/** How often WXT looks at the address where the browser has no Navigation API
 *  (Firefox before 147, Safari before 26.2). Mirrors its location watcher. */
const ADDRESS_POLL_MS = 1000;

/** ms from the settings turning Movar on here to its first pass, see
 *  {@link whenNotReloading}; the second when a reload has begun by then. */
export const TURN_ON_DELAY_MS = 1000;
export const RELOAD_PATIENCE_MS = 30_000;

/** ms still to wait for a reload that has begun. Shared by every wait, because
 *  the page is told of a reload only once, and a later settings change starts a
 *  wait of its own. */
let patience = 0;

/** Give the popup time to reload this tab, which it does right after it has turned
 *  Movar on here. A switch begun meanwhile can be lost: unless the visitor has
 *  touched the page, Chromium drops its navigation in favour of the reload, but
 *  the loop-guard mark stays and stops the reloaded page from switching. */
async function whenNotReloading(): Promise<void> {
  const handleReload = (): void => {
    patience = RELOAD_PATIENCE_MS;
  };
  globalThis.addEventListener('beforeunload', handleReload);
  await sleep(TURN_ON_DELAY_MS);
  if (patience > 0) {
    // Only a page that is still here goes on: a stopped reload, or a download.
    await sleep(patience);
    patience = 0;
  }
  globalThis.removeEventListener('beforeunload', handleReload);
}

/** The settings turned Movar off on this open tab, everywhere or for this site.
 *  Apart from the stand-down in `applyPass`, so that a pause that ends on an
 *  exempt site, or an exemption that ends during a pause, starts nothing. */
let isOffHere = false;

/** Every pass over this page, one at a time. Whether a pass may start, waits, is
 *  out of date or runs again is decided in `lib/apply-pass.ts`; the listeners
 *  below only tell it what happened. */
const applyPass = createApplyPass(async (settings, isLatest) => {
  // Half a page misleads a pass: a challenge whose script is still to come looks
  // like an ordinary page, and would clear the loop guard. main() runs a pass once
  // the page is parsed. Ask the document, don't wait for DOMContentLoaded: a load
  // that the user stops never fires it.
  if (isOffHere || document.readyState === 'loading') return false;
  // Compare the address too, not only wait to be told of a change: a poll can
  // report it long after detection has answered.
  const startHref = location.href;
  const address = { hasMoved: false };
  const isCurrent: IsCurrent = () => {
    if (location.href !== startHref) address.hasMoved = true;
    return isLatest() && !address.hasMoved;
  };
  currentDetectionEngine = null;
  try {
    return await applyOnceInner(settings, isCurrent);
  } finally {
    currentDetectionEngine = null;
    // Concealment for this tick has settled — push the current summary so the
    // toolbar icon tracks it (deduped; a no-op when unchanged).
    notifyHiddenChanged();
    // Dropped because the address moved: the poll that reports the move brings the
    // next pass. It reports nothing when the address is back by then, and this page
    // would be left without one.
    if (address.hasMoved && isLatest()) {
      setTimeout(() => {
        if (isLatest()) void applyPass.run(settings);
      }, ADDRESS_POLL_MS);
    }
  }
});

async function applyOnce(settings: MovarSettings): Promise<boolean> {
  return applyPass.run(settings);
}

/** Tier-7 fallback: sample the visible body text and run it through the engine
 *  roster (chrome-ai in-page → franc in the background worker) under the 150 ms
 *  budget. On a hit, records the engine id in the module-level
 *  `currentDetectionEngine` (so record() can stamp the correction) and returns
 *  the language. Engines that exceed the budget return null, and the next
 *  applyOnce tick benefits from the warm engine state (a warm worker with
 *  franc's tables already loaded). */
async function detectViaTier7(): Promise<LanguageCode | null> {
  const sample = sampleVisibleText(document);
  if (!sample) return null;
  const detected = await detectLanguageFromTextWith(TIER7_ENGINES, sample, {
    signal: AbortSignal.timeout(TIER7_TIMEOUT_MS),
  });
  if (!detected) return null;
  currentDetectionEngine = detected.engine;
  return detected.language;
}

async function applyContentCapabilities(
  settings: MovarSettings,
  pageLang: LanguageCode | null,
  target: LanguageCode | undefined,
  pickers: Picker[],
  isCurrent: IsCurrent,
): Promise<void> {
  // Locale for the live-region announcement below (and the English-fallback gap
  // in hide mode). Cheap + guarded — only refetches on a real locale change.
  ensureContentLocale(settings);
  const needs = resolveNeeds(location.hostname, settings);
  const modules = await provisionCapabilities(needs);
  // A settings change (or restoreAll) landed while the chunk was loading;
  // abort before building context, creating a presenter, or concealing anything.
  if (!isCurrent()) return;
  const mod = rememberConcealModule(modules.conceal);
  markCapabilityGap(needs, mod, modules.model);
  if (!mod) {
    revokePresenterWhenUnneeded(needs);
    return;
  }

  const presenterBefore = activePresenter;
  const ctx = await buildContentModificationContext(
    settings,
    needs,
    modules,
    pageLang,
    target,
    pickers,
    isCurrent,
  );
  // A settings change landed during presenter provisioning: skip concealing, and
  // tear down the presenter if this tick created it. One from an earlier tick
  // stays. Its curtains cover cards the next tick skips as already judged, and
  // whoever wanted them gone has revoked it already.
  if (!isCurrent()) {
    if (activePresenter !== presenterBefore) revokePresenter();
    return;
  }
  // The remaining window — a change landing during the classify round-trip INSIDE
  // mod.applyContentModification — is guarded by ctx.isStale (built from isCurrent
  // above), which the content (card) pass checks right after the await and
  // before any conceal. A stale tick resolves to [] here; recordContentCorrections
  // is then a no-op. The picker pass is synchronous and runs before that await, so
  // it is unaffected and not covered by the gate.
  const corrections = await mod.applyContentModification(ctx);
  await recordContentCorrections(corrections);
  // Announce a rolled-up "Movar hid content here" to assistive tech when this
  // pass concealed something new. Debounced in live-region.ts so an
  // infinite-scroll feed's burst of conceal passes collapses to one message.
  // Not from an overtaken pass: it would talk over "Show everything", or bring the
  // region back after a pause.
  if (corrections.length > 0 && isCurrent()) announce(getContentMessages().liveRegion.concealed);
  revokePresenterWhenUnneeded(needs);
}

// Sequential per-tick pipeline: build the picker model once, tier-7 async text
// fallback, session-choice bail, loop-guard clear, then the switch/filter
// action branches — each step feeds the next.
// fallow-ignore-next-line complexity
async function applyOnceInner(settings: MovarSettings, isCurrent: IsCurrent): Promise<boolean> {
  if (userOverride) return false;
  // A bot gate is left as it is: nothing detected, navigated, clicked or hidden,
  // and the loop guard neither cleared nor marked, so the page behind it finds
  // the guard as it was. Asked on every pass, as the page builds itself up.
  if (isCloudflareChallenge(document)) return false;
  // Build the model once — one DOM walk covers both pageLang detection and
  // picker filtering; remembering the containers here also powers the
  // capture-phase click listener's "is this a real picker click" check.
  const pickerModel = buildPickerModel(findLanguagePickers(), location.href);
  const pickers = pickerModel.pickers;
  rememberPickerContainers(pickers);
  // Sync chain first; only fall back to the async tier-7 text sniff when it
  // returned null (see detectViaTier7).
  const pageLang = detectPageLanguageFromModel(pickerModel) ?? (await detectViaTier7());
  // Everything below acts on the page: it moves the loop guard, navigates, clicks
  // or hides. A pause, "Show everything", a settings change or a route change may
  // have landed during detection, and then this verdict is about a page or a wish
  // that is gone (docs/pitfalls.md §17). The ladder's own awaits only post a
  // message, so this one check covers it; the content pass waits again, and
  // checks again.
  if (!isCurrent()) return false;
  // Cache for the popup hero (read synchronously by getHiddenSummary). Set
  // once detection has settled for this tick, before any switch navigates away.
  lastPageLang = pageLang;
  const target = settings.priority[0];
  const rule = getRuleForHost(location.hostname);

  // User clicked the site's own picker earlier this session and the page is
  // now serving that exact language — they got what they asked for. Auto-
  // switching would undo their click; filtering the picker would hide the
  // entries they just used. Bail before anything else fires. We do this
  // AFTER refreshing knownPickerContainers so a follow-up picker click on
  // this page still gets recorded (lets the user revise their choice).
  const sessionChoice = getPickerChoice(location.hostname);
  if (sessionChoice != null && pageLang === sessionChoice) return false;

  // Landed on an OK page — the previous redirect (if any) worked. Drop the
  // loop guard so any future blocked page in this tab can redirect again.
  //
  // Exception: enforce-mode sites (search engines). YouTube's polymer router
  // strips our `&hl=uk&gl=UA` params via history.replaceState after we add
  // them, kicking off a `bare → params → bare → params` loop if the guard
  // gets cleared. The guard staying set + the strategy's URL-equality no-op
  // together break the loop: we apply once, YouTube strips, and on the
  // re-pass we see the bare URL as recently-attempted and bail.
  if (pageLang != null && !settings.blocked.includes(pageLang) && rule?.enforce !== true) {
    clearAttempt();
  }

  // A detour through the site's OWN captcha/bot-check interstitial (Google's
  // /sorry) is an external interruption, not a Movar redirect loop — yet it
  // leaves the pre-captcha URL marked as redirected-from, which would suppress
  // the enforce-mode re-switch and strand the SERP in the blocked language
  // (#251). Drop the guard when the interstitial is the page we're on (cleared
  // proactively, before the user solves it) or the referrer of the page we've
  // been returned to. YouTube's `bare → params → bare` replaceState loop has no
  // interstitial in its chain, so its enforce-mode guard retention above holds.
  if (
    rule?.interstitialMatch?.(location.href) === true ||
    rule?.interstitialMatch?.(document.referrer) === true
  ) {
    clearAttempt();
  }

  // Only the FIRST enforce evaluation for this page/pathname lineage may treat
  // a strip-listed token's mere presence as reason enough to navigate (the
  // stale-session-bias cleanup docs/google-search-url-params.md needs); every
  // repeat tick asks the ladder to ignore that trigger (see enforceCheckedOnce).
  const ignoreStripParamsForTrigger = enforceCheckedOnce;
  enforceCheckedOnce = true;
  if (
    await attemptLanguageSwitch(
      { ...switchDeps, loopGuardCtx: { ...loopGuardCtx, ignoreStripParamsForTrigger } },
      settings,
      rule,
      pageLang,
      target,
      pickers,
    )
  )
    return true;

  // An explicit blocked locale in the URL (`classroom.google.com/…?hl=ru`, a
  // link Google's own index serves). After the ladder so a rule, hreflang or
  // picker switch always wins; only a URL nothing else corrected reaches here.
  if (await tryBlockedLocaleParam(switchDeps, settings, getLocaleParamForHost(location.hostname)))
    return true;

  // A blocking language gate («Оберіть мову / Выберите язык» over an already-
  // Ukrainian page) is invisible to the ladder above — that whole path is gated
  // on the page being in a BLOCKED language, and a gate's defining annoyance is
  // that it also fires on pages that are already correct. Runs after the ladder
  // so a real switch always wins, and on the always-on tier (not behind
  // `contentModification`) because activating a site's own switcher is the same
  // class of action as `tryButtonRedirect`, not a DOM modification.
  if (await trySatisfyLanguageGate(gateDeps, pickers, settings)) return true;

  // Empty-results fallback (docs/google-search-url-params.md, finding #1): a
  // zero-organic SERP behind a fully cleaned URL — the pin rides Google's
  // server-side session state, so no URL rewrite can reach it. Reached only
  // when the switch ladder above did NOT navigate (the URL is already at
  // target), which is exactly the stuck state. Arms a settle-time check that
  // retries once without the rule's filter param; gated on `target` because a
  // filter Movar didn't add isn't Movar's to remove. Scoped like the rewrite
  // itself: Google AI Mode (`udm=50`) still gets `lr` from the DNR layer and
  // renders `#search` with zero organic hits by design, so an unscoped retry
  // reloaded the chat just before its answer streamed in.
  if (
    rule?.emptyResultsRetry &&
    target != null &&
    isInSearchParamsScope(rule.strategy, new URL(location.href))
  ) {
    maybeScheduleEmptyResultsRetry(rule.emptyResultsRetry, target, {
      ...emptyRetryDeps,
      // The confirm runs after this pass has returned, so it asks again: any
      // settings change, restoreAll, route change, pause or snooze silences it.
      isActive: isCurrent,
    });
  }

  if (settings.contentModification)
    await applyContentCapabilities(settings, pageLang, target, pickers, isCurrent);

  return false;
}

/** Mutable settings holder shared by the bootstrap's listeners. `main` seeds
 *  `current`; the onSettingsChange listener rewrites it and the MutationObserver
 *  reads it, so both see popup-side toggles without each holding their own
 *  snapshot (the role the closed-over `let settings` used to play). */
interface LiveSettings {
  current: MovarSettings;
}

/** Capture-phase click listener that records the user's picker choice before
 *  the site's own handler navigates away. Only "trusted" events count —
 *  synthetic clicks fired by page scripts shouldn't read as a real user
 *  choice. */
function installPickerClickListener(): void {
  document.addEventListener(
    'click',
    (e) => {
      if (!e.isTrusted) return;
      handlePickerClickCapture(e);
    },
    { capture: true },
  );
}

/** Record the first genuine interaction with the page, which closes the window
 *  in which {@link trySatisfyLanguageGate} is willing to click. `pointerdown`
 *  and `keydown` rather than `click`: both fire before the overlay a drawer
 *  toggle opens, so the flag is already set by the time the next apply tick sees
 *  that overlay. Capture + passive so nothing about the page's own handling
 *  changes. Deliberately NOT `once`: an untrusted event (page scripts dispatch
 *  synthetic keydowns routinely) would consume the registration without setting
 *  the flag, and the real interaction after it would go unseen. The handler is a
 *  no-op assignment, so leaving it attached costs nothing. */
function markUserInteracted(e: Event): void {
  if (!e.isTrusted) return;
  userInteracted = true;
}

function installUserInteractionListener(): void {
  for (const type of ['pointerdown', 'keydown'] as const) {
    document.addEventListener(type, markUserInteracted, { capture: true, passive: true });
  }
}

/** Popup/options ↔ content-script bridge. Synchronous responses; small
 *  payloads. A dispatch map keeps the listener flat as message types grow, and
 *  `Partial` preserves the "ignore unknown messages" safety (other extensions
 *  can post into this listener) the old switch had via fall-through. */
function installMessageBridge(): void {
  const messageHandlers: Partial<Record<MovarMessage['type'], (msg: MovarMessage) => unknown>> = {
    'movar:getHidden': () => getHiddenSummary(),
    'movar:restoreHidden': () => {
      restoreAll();
      return getHiddenSummary();
    },
    'movar:retrySwitch': () => {
      // Drop both session guards so the next apply re-attempts the switch from a
      // clean slate. The popup reloads the tab right after this reply, and that
      // fresh document_start pass is what re-runs the switch ladder — here we
      // only clear the suppressors (loop-guard history + this host's picker choice).
      clearAttempt();
      clearPickerChoice(location.hostname);
      return getHiddenSummary();
    },
  };
  // Always returns `false` by contract: the WebExtension onMessage protocol
  // reads the return value as "do I keep the message channel open for an
  // async sendResponse?". We answer synchronously via `sendResponse`, so
  // every path must return a non-`true` value — the invariant is the API,
  // not dead logic.
  // eslint-disable-next-line sonarjs/no-invariant-returns -- constant `false` is the WebExtension onMessage contract for synchronous responders (true/Promise would mean "channel stays open for async reply")
  browser.runtime.onMessage.addListener((raw, _sender, sendResponse) => {
    const msg = raw as MovarMessage | undefined;
    if (!msg) return false;
    const handler = messageHandlers[msg.type];
    if (!handler) return false;
    sendResponse(handler(msg));
    return false;
  });
}

/** The settings let Movar work on this open tab. If they had turned it off here,
 *  start again, unless a later change, which decides for itself, came during the
 *  wait. */
async function turnOnHere(live: LiveSettings, isLatest: () => boolean): Promise<void> {
  if (!isOffHere) return;
  await whenNotReloading();
  if (!isLatest()) return;
  isOffHere = false;
  void applyOnce(live.current);
}

/** Mirror popup/options-side setting changes into the already-rendered page.
 *  Without this listener two things go stale: the held `settings` and any live
 *  presenter strings. The pure reaction decides whether to teardown, re-apply,
 *  or both; this function applies that verdict against the loaded capabilities. */
function installSettingsListener(live: LiveSettings): void {
  let changeCount = 0;
  onSettingsChange((next) => {
    changeCount += 1;
    const thisChange = changeCount;
    // Also when the reaction below asks for no new pass: the one this overtakes,
    // if any, is dropped and has to be followed by one with the new settings.
    // Unless those settings turn Movar off here: then nothing follows.
    const isOff = isOffBySettings(next, location.hostname);
    isOffHere ||= isOff;
    applyPass.supersede(isOffHere ? null : next);
    const previous = live.current;
    live.current = next;

    const browserUiLang = browser.i18n.getUILanguage();
    const localeChanged = contentLocaleChanged(previous.uiLanguage, next.uiLanguage, browserUiLang);
    const reaction = reactToSettingsChange(previous, next, localeChanged, userOverride);
    userOverride = reaction.userOverride;
    if (reaction.teardown) {
      teardownContentModification();
    } else if (localeChanged && activePresenter) {
      void activePresenter.setLocale(resolveLocale(next.uiLanguage, browserUiLang));
    }
    // The supersede above also silenced a retry the last pass left armed, and only
    // another pass can arm it again.
    const isRetryArmed = emptyRetryDeps.pending.href === location.href;
    if (reaction.apply || isRetryArmed) void applyOnce(next);
    if (!isOff) void turnOnHere(live, () => changeCount === thisChange);
  });
}

/** ms the MutationObserver coalesces rapid DOM churn (lazy-loaded cards, SPA
 *  hydration) into a single applyOnce. Exported so the observer test references
 *  the same constant rather than hard-coding it. */
export const MUTATION_DEBOUNCE_MS = 150;

/** Build the MutationObserver callback: a debounced, self-aware scheduler.
 *
 *  Two filters before a tick is armed:
 *  1. `isMovarOwnedMutation` — drop batches whose additions are *only* Movar's
 *     own concealment DOM (curtain/tooltip hosts). Every conceal pass appends
 *     those into the observed `document.body` subtree; without this skip each
 *     apply would schedule the next — a self-perpetuating re-walk loop on busy,
 *     mutation-heavy pages (the whole reason this issue exists). In-place hides
 *     Movar performs are attribute mutations the observer doesn't watch, so they
 *     never reach here and can't re-arm the loop either.
 *  2. Debounce — collapse a burst of genuine page mutations into one apply.
 *
 *  Factored out and exported (not the observer wiring) so the skip decision and
 *  the {@link MUTATION_DEBOUNCE_MS} debounce are unit-testable with fake timers,
 *  without standing up the full content-script bootstrap or a live
 *  MutationObserver. `apply` is the side effect (production passes the real
 *  applyOnce; tests pass a spy).
 *
 *  Scoping note: each surviving batch still triggers a *whole-document*
 *  re-walk (`findLanguagePickers` + `buildPickerModel` + the conceal walk).
 *  Narrowing the re-walk to the mutated subtree is deferred: pickers and
 *  blockable content legitimately appear outside the mutated region (sticky
 *  headers, late-hydrating nav), and the first apply (`main`) plus the
 *  settings-change / `userOverride` re-applies must stay full-document. A safe
 *  subtree seam would have to fall back to full whenever the common ancestor of
 *  the added nodes is ambiguous, which is most of the time — net of little
 *  value next to the feedback-loop fix above. */
export function createDebouncedApplyScheduler(
  apply: () => void,
  delayMs: number = MUTATION_DEBOUNCE_MS,
): (records: MutationRecord[]) => void {
  let scheduled: ReturnType<typeof setTimeout> | null = null;
  return (records) => {
    if (isMovarOwnedMutation(records)) return;
    if (scheduled !== null) return;
    scheduled = setTimeout(() => {
      scheduled = null;
      apply();
    }, delayMs);
  };
}

/** Debounced MutationObserver that re-runs applyOnce as the page mutates,
 *  always with the latest settings (read from `live.current`), skipping the
 *  feedback from Movar's own concealment DOM (see
 *  {@link createDebouncedApplyScheduler}). */
function installMutationObserver(live: LiveSettings): void {
  // `document.body` is typed non-null but can be null at runtime, even after
  // DOMContentLoaded: an XML/SVG document has none, and Safari has been seen
  // running this past the DOM-ready wait with no body yet. Observing null
  // throws a TypeError that kills the content script on startup, so fall back
  // to the root element (still covers every later body insertion), and stand
  // down only when the document has no element at all.
  const candidates: readonly (Element | null)[] = [document.body, document.documentElement];
  const root = candidates.find((el): el is Element => el !== null);
  if (!root) return;
  const observer = new MutationObserver(
    createDebouncedApplyScheduler(() => void applyOnce(live.current)),
  );
  observer.observe(root, { childList: true, subtree: true });
}

/** Query-param names (exact) and prefixes a `searchParams` site rule writes,
 *  strips, or scrubs on every rewrite. */
interface ManagedQueryParams {
  names: ReadonlySet<string>;
  prefixes: readonly string[];
}

/** This host's Movar-managed query params — the ones a site rule's OWN
 *  rewrite adds (`hl`/`lr`/`gl`), strips (Google's opaque `sei`), or scrubs
 *  (the `gs_*` family) — never a signal that the page's actual content
 *  changed. Only the `searchParams` strategy shape touches query params at
 *  all; every other strategy (cookie, path segment, subdomain, click,
 *  hreflang, compound) reports nothing here, so a host without a
 *  `searchParams` rule treats ANY query param as content-bearing (see
 *  {@link isNewPage}). */
function managedQueryParams(host: string): ManagedQueryParams {
  const rule = getRuleForHost(host);
  if (rule?.strategy.type !== 'searchParams') return { names: new Set(), prefixes: [] };
  const { strategy } = rule;
  const names = new Set<string>([
    ...strategy.params.map((p) => p.name),
    ...(strategy.stripParams ?? []),
    ...(strategy.scrubParams ?? []),
  ]);
  return { names, prefixes: strategy.scrubPrefixes ?? [] };
}

function isManagedQueryParam(key: string, managed: ManagedQueryParams): boolean {
  return managed.names.has(key) || managed.prefixes.some((prefix) => key.startsWith(prefix));
}

/** A URL's query string reduced to its CONTENT-bearing params — everything
 *  except this host's Movar-managed names/prefixes (see
 *  {@link managedQueryParams}) — as an order-independent signature. Lets
 *  {@link isNewPage} tell a genuine content change (YouTube's `v=`, Google's
 *  `q=`) apart from Movar's own hl/lr/gl dance or a site's session-token churn
 *  (Google AI Mode's `sei`) on an otherwise same-path SPA navigation. */
function contentQuerySignature(url: URL): string {
  const managed = managedQueryParams(url.hostname);
  const kept: [string, string][] = [];
  for (const [key, value] of url.searchParams) {
    if (!isManagedQueryParam(key, managed)) kept.push([key, value]);
  }
  kept.sort(([a], [b]) => a.localeCompare(b));
  return JSON.stringify(kept);
}

/** True when a route change is a genuinely new page: a `pathname` change, or
 *  a same-path SPA nav whose content-bearing query params differ (see
 *  {@link contentQuerySignature}). YouTube `/watch?v=A → /watch?v=B` and
 *  Google `/search?q=A → /search?q=B` are exactly this — same pathname, new
 *  content — the case #314 reported as leaking a stale "Show everything"
 *  override onto the new page. */
function isNewPage(newUrl: URL, oldUrl: URL): boolean {
  if (newUrl.pathname !== oldUrl.pathname) return true;
  return contentQuerySignature(newUrl) !== contentQuerySignature(oldUrl);
}

/** Per-route-change resets + re-apply, run once we're actually on `newUrl`.
 *  Split out of {@link handleLocationChange} so its pre-commit deferral can
 *  invoke this the moment the same-document navigation commits.
 *
 *  Two different reset conditions, on purpose:
 *   - The loop guard (`clearAttempt`) and `enforceCheckedOnce` stay gated on a
 *     real PATH change only. A same-path, query-only rewrite is exactly the
 *     YouTube `&hl=uk&gl=UA` param-strip the loop guard exists to break (see
 *     applyOnceInner's enforce-mode note); clearing either on it would reopen
 *     the `bare → params → bare` loop. (applyOnceInner still self-clears the
 *     guard when it lands on an OK page.)
 *   - `userOverride` ("Show everything") is cleared on {@link isNewPage}
 *     instead: a path change, OR a same-path nav whose content-bearing query
 *     params differ. Gating it on pathname alone — like the loop guard —
 *     leaked the override across a same-pathname SPA nav to genuinely new
 *     content (YouTube video-to-video, Google query-to-query), silencing
 *     Movar on the new page until an unrelated pathname change, reload, or
 *     settings toggle (#314). A query-only rewrite that touches only Movar's
 *     OWN managed params (e.g. adding `&hl=uk&gl=UA` to the same
 *     `search_query`) is NOT new content, so the override still survives
 *     that case exactly as before. */
function applyRouteChange(live: LiveSettings, newUrl: URL, oldUrl: URL): void {
  committedHref = newUrl.href;
  // A new route invalidates any in-flight tick keyed to the old URL.
  applyPass.supersede(live.current);
  if (newUrl.pathname !== oldUrl.pathname) {
    // Enforce-mode hosts keep their loop guard across pathname changes too.
    // The guard is what breaks YouTube's `bare → params → bare` replaceState
    // loop, and clearing it whenever the user clicked through to /watch
    // guaranteed the RETURN to /results found it empty — re-firing the
    // rewrite and costing a full-reload blink on every results↔watch round
    // trip. applyOnceInner's OK-page clear has always carved out exactly this
    // exception (`rule?.enforce !== true`); the route-change clear now
    // matches it. Non-enforce sites still reset on a path change so a
    // legitimate redirect can retry on the new page.
    if (getRuleForHost(newUrl.hostname)?.enforce !== true) clearAttempt();
    enforceCheckedOnce = false;
  }
  if (isNewPage(newUrl, oldUrl)) userOverride = false;
  // Waits for a tick that is mid-flight, which the supersede above keeps from
  // acting on the old URL's verdict.
  void applyOnce(live.current);
}

/** React to a client-side URL change within the same document. The
 *  MutationObserver only re-applies on `document.body` childList mutations,
 *  which an SPA route transition (YouTube's polymer router, Google's instant
 *  SERP) need not produce — so enforce-mode rewrites would silently stop after
 *  the first load. This re-runs applyOnce on URL change.
 *
 *  Pre-commit deferral: WXT's location watcher uses the Navigation API where
 *  available (every modern Chromium — and YouTube's router navigates through
 *  it), firing `wxt:locationchange` from the `navigate` event BEFORE the
 *  same-document navigation commits, while `location.href` still reads the URL
 *  we're leaving. Re-applying now would run applyOnce against that old page: on
 *  an enforce-mode SERP (YouTube `/results`) the searchParams rule matches the
 *  still-current URL, re-adds `&hl=uk&gl=UA`, and `location.replace`s — which
 *  ABORTS the user's in-flight click-through to `/watch`. The page blinks and
 *  the video never opens (the reported bug). So until `location` has reached
 *  the DESTINATION (`newUrl`), defer the reset + re-apply one macrotask so the
 *  navigation can commit. The tell is measured against `newUrl`, never the
 *  event's `oldUrl`: WXT advances its watcher's `lastUrl` even for navigations
 *  that never commit, so after a canceled nav the next event's `oldUrl` can
 *  name a page we never visited — a drifted `oldUrl` must not smuggle the
 *  re-apply back into the pre-commit dispatch. A history/`popstate`/polling
 *  change already arrives post-commit (`location` === `newUrl`) and runs
 *  synchronously as before. */
function handleLocationChange(live: LiveSettings, newUrl: URL, oldUrl: URL): void {
  // The page we were really on — never the watcher's possibly-drifted `oldUrl`
  // once we know better (see `committedHref`).
  committedHref ??= oldUrl.href;
  if (newUrl.href === committedHref) return;
  if (location.href !== newUrl.href) {
    // Pre-commit navigate event — wait for the same-document navigation to land.
    // location.href updates synchronously once the navigate-event dispatch
    // unwinds, so one macrotask later it reflects the destination.
    //
    // The pre-commit tell is "location has not reached the DESTINATION", not
    // "location still equals the event's oldUrl": WXT's watcher advances its
    // `lastUrl` on every dispatched `navigate` event, including ones whose
    // navigation is later canceled and never commits — after which the next
    // event's `oldUrl` names a page we never visited. Matching on that
    // drifted `oldUrl` used to fall through to the synchronous branch and run
    // applyOnce INSIDE the click's navigate dispatch, against the still-
    // current URL — the same aborted-click bug the deferral exists to prevent
    // (docs/pitfalls.md §5). `priorHref` — the page we are REALLY on at
    // dispatch — decides both "did it land" and the reset comparisons, so a
    // drifted watcher can neither re-enter the dispatch nor misread the
    // transition. If location never leaves `priorHref` (the navigation was
    // canceled or blocked, or a cross-document nav is unloading this page)
    // nothing actually changed here — skip, leaving the current page
    // untouched.
    const priorHref = location.href;
    setTimeout(() => {
      if (location.href !== priorHref) applyRouteChange(live, newUrl, new URL(priorHref));
    }, 0);
    return;
  }
  applyRouteChange(live, newUrl, new URL(committedHref));
}

/** Wire the WXT location-change event to {@link handleLocationChange}. WXT's
 *  location watcher uses the Navigation API `navigate` event where available
 *  (falling back to a `history` patch + polling otherwise), dispatching
 *  `wxt:locationchange` with the new/old URLs, and auto-removes the listener
 *  when the content-script context is invalidated. The Navigation-API path
 *  fires BEFORE the navigation commits — see {@link handleLocationChange}. */
function installLocationChangeListener(live: LiveSettings, ctx: ContentScriptContext): void {
  committedHref = location.href;
  // Cast to Window so WXT's typed `wxt:locationchange` overload is selected
  // (its event carries newUrl/oldUrl); the generic EventTarget overload would
  // erase that to a bare Event. `globalThis` is the page window here.
  ctx.addEventListener(globalThis as unknown as Window, 'wxt:locationchange', (event) => {
    handleLocationChange(live, event.newUrl, event.oldUrl);
  });
}

/** The reasons that keep an already open tab inert. "Until the next update" is
 *  among them for the moment between the crash screen storing it and reloading the
 *  tab: no pass may touch the page then. */
const OPEN_TAB_REASONS = [...LIVE_REASONS, 'until-update'] as const;

/** {@link readStandDown}, tried twice while `isWanted`. Null when both fail. */
async function tryReadStandDown(isWanted: () => boolean): Promise<StandDownState | null> {
  try {
    return await readStandDown();
  } catch {
    if (!isWanted()) return null;
  }
  try {
    return await readStandDown();
  } catch {
    // The caller goes by what the change itself said.
    return null;
  }
}

/** React live to a change of the pause, the snoozes or the crash-screen list. When
 *  it covers this host: abort any in-flight tick, tear down concealment and make
 *  applyOnce inert, so the redirect ladder and concealment stop in this
 *  already-open tab (the background's DNR rules only affect new requests). When
 *  it no longer does: re-evaluate the page with the latest settings.
 *
 *  Passes stop before the read that tells whether this host is concerned: a
 *  detection answer in those milliseconds would still switch the page. When it is
 *  not concerned, the resume runs the pass that was dropped, unless the settings
 *  turn Movar off here: then nothing follows.
 *
 *  Off and exempt are the settings listener's: see {@link isOffHere}. */
function installStandDownListener(live: LiveSettings): void {
  let changeCount = 0;
  // For a read that fails. Nothing covered this host while the tab worked, so
  // from then on every reason to stop has come through here, in `told`. A tab
  // that never worked has a reason that no change told it about.
  let hasWorked = false;
  let told: StoredPauses = {};
  onPauseStorageChange((changed) => {
    if (applyPass.standDown()) hasWorked = true;
    told = { ...told, ...changed };
    changeCount += 1;
    const thisChange = changeCount;
    const isLatest = (): boolean => changeCount === thisChange;
    void (async () => {
      const read = await tryReadStandDown(isLatest);
      // A later change is being read, and its answer is the one that counts.
      if (!isLatest()) return;
      const state = read ?? standDownStateFrom(live.current, told);
      const host = location.hostname;
      if (standDownFor(state, host, OPEN_TAB_REASONS)) {
        teardownContentModification();
      } else if (read || hasWorked) {
        // The settings may say so before their own event has set `isOffHere`.
        applyPass.resume(isOffBySettings(state.settings, host) ? null : live.current);
      }
    })();
  });
}

export interface ContentRuntime {
  applyOnce: typeof applyOnce;
  getHiddenSummary: typeof getHiddenSummary;
  handlePickerClickCapture: typeof handlePickerClickCapture;
  restoreAll: typeof restoreAll;
  rememberPickerContainers: typeof rememberPickerContainers;
  installMessageBridge: typeof installMessageBridge;
  installSettingsListener: typeof installSettingsListener;
  installStandDownListener: typeof installStandDownListener;
  handleLocationChange: typeof handleLocationChange;
  main: typeof main;
}

export function createContentRuntime(): ContentRuntime {
  return {
    applyOnce,
    getHiddenSummary,
    handlePickerClickCapture,
    restoreAll,
    rememberPickerContainers,
    installMessageBridge,
    installSettingsListener,
    installStandDownListener,
    handleLocationChange,
    main,
  };
}

/** http/https only. The content script is registered for `<all_urls>` at
 *  document_start, which still reaches non-web documents (file:, view-source:,
 *  ftp:, ws:); none has a site language to correct, so bail. Pure + exported for
 *  a direct truth-table test. */
export function isSupportedProtocol(protocol: string): boolean {
  return protocol === 'http:' || protocol === 'https:';
}

/** True when running in the top-level browsing context. A cross-origin frame
 *  throws on `window.top` access — treat that as "not top frame" and bail.
 *  `allFrames` is false today, so this is belt-and-suspenders that documents the
 *  invariant; revisit it explicitly (don't silently inherit) if a future site
 *  adapter ever needs same-origin subframe handling. */
function isTopFrame(): boolean {
  try {
    return globalThis.top === globalThis.self;
  } catch {
    return false;
  }
}

/**
 * Read the stored state the bootstrap starts from, and read it again if storage
 * changed meanwhile. The live listeners go up only after these reads, so without
 * the re-read a change landing between them reached neither: the tab kept the old
 * settings until a reload. Safari hits that window on the first page opened after
 * a host-app change, because that page's load is also what wakes the worker that
 * folds the change into `storage.sync` (native-settings.ts).
 */
async function readBootState(): Promise<StandDownState> {
  let changeCount = 0;
  const countChange = (): void => {
    changeCount += 1;
  };
  browser.storage.onChanged.addListener(countChange);
  try {
    let state: StandDownState;
    let countBeforeRead: number;
    do {
      countBeforeRead = changeCount;
      state = await readStandDown();
    } while (changeCount !== countBeforeRead);
    return state;
  } finally {
    browser.storage.onChanged.removeListener(countChange);
  }
}

/** Tries at the stored state before a tab waits for a change to look again. */
const MAX_BOOT_READS = 5;

/**
 * The stored state, once it lets Movar work here. Until then the page waits only
 * for a storage change, and afterwards it starts as a fresh load would. A state
 * that can't be read decides nothing: it is read again.
 *
 * After such a wait it takes two reads, with {@link whenNotReloading} between
 * them. A single one can see a setting that the popup stored a moment ago, ahead
 * of the event for it and of the popup's reload.
 */
async function whenWantedHere(): Promise<StandDownState> {
  let handleChange: (() => void) | undefined;
  const stop = onStandDownChange(() => handleChange?.());
  // Nothing is about to reload a page that has just loaded.
  let wasWanted = true;
  for (let reads = 1; ; reads += 1) {
    // Both from before the read, which can take a while.
    const change = new Promise<void>((resolve) => {
      handleChange = resolve;
    });
    const quiet = wasWanted ? undefined : whenNotReloading();
    const state = await readBootState().catch(() => null);
    const isWanted = state !== null && !standDownFor(state, location.hostname, IDLE_REASONS);
    if (isWanted && wasWanted) {
      stop();
      return state;
    }
    wasWanted = isWanted;
    if (isWanted || (!state && reads < MAX_BOOT_READS)) {
      await quiet;
    } else {
      await change;
      // Not seen, but likely, so no language gate is answered for the user.
      userInteracted = true;
    }
  }
}

// Content-script bootstrap: stored state → stand-down guards and seed →
// watcher/listeners/bridge install → first apply → observer. Each step
// is sequential and reads top-to-bottom. The remaining branching is the
// inert-tab guard chain. `ctx` is WXT's ContentScriptContext (optional only so
// the unit test harness can drive main() without one — production always passes it).
// fallow-ignore-next-line complexity
async function main(ctx?: ContentScriptContext): Promise<void> {
  // Surface guards first (cheapest, no storage read): never run on non-web
  // documents or inside a (sub)frame. Keeps the picker walk + redirect ladder
  // off ad/tracker iframes and file:/view-source: pages that <all_urls> reaches.
  if (!isSupportedProtocol(location.protocol)) return;
  if (!isTopFrame()) return;

  // Off, exempt, or turned off from the crash screen: waits here.
  const boot = await whenWantedHere();
  const live: LiveSettings = { current: boot.settings };
  // Paused or snoozed stands the pass down instead of returning: the tab stays
  // inert (applyOnce is a no-op) but still installs the listeners below, so a
  // resume or the time running out re-arms it without a reload. No `await` may
  // come between whenWantedHere and those listeners: a change landing there would
  // be lost.
  const isStandingDown = standDownFor(boot, location.hostname, LIVE_REASONS) !== null;
  if (isStandingDown) applyPass.standDown();

  // Wake the background worker and warm franc's tables now (fire-and-forget):
  // tier-7 and the content filter both reach franc by message, and warming it
  // before the first need keeps the worker cold-start off the 150 ms tier-7
  // budget. Skipped while standing down — nothing detects until resume.
  if (!isStandingDown) void warmBackgroundFranc();

  installStandDownListener(live);
  installPickerClickListener();
  installUserInteractionListener();
  installMessageBridge();
  installSettingsListener(live);
  // Re-apply on SPA/history navigations the MutationObserver can't see.
  if (ctx) installLocationChangeListener(live, ctx);

  await whenDomReady();
  if (await applyOnce(live.current)) return;
  installMutationObserver(live);
}
