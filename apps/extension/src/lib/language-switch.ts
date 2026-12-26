import type { CorrectionEvent } from '@movar/events';
import { normalizeBCP47 } from '@movar/lang-detect';
import type { LanguageCode } from '@movar/lang-detect';
import type { MovarSettings } from '@movar/settings';
import type { SiteRule } from '../sites/types';
import { pickRedirectTarget } from '@movar/lang-pickers/redirect';
import { isSameSiteUrl } from '@movar/lang-pickers/same-site';
import type { Picker } from '@movar/lang-pickers/types';
import { isNavigableHttpUrl } from './strategy';
import type { applyStrategy } from './strategy';
import type { StrategyContext } from './strategy';
import { mechanismForStrategy } from './correction-mechanism';

/**
 * The side effects the language-switch ladder reaches for, injected so the
 * decision logic is testable in isolation. The content script builds the real
 * implementations (loop guard, correction log, `location`, the simulated-click
 * flag) and hands them in; tests pass stubs and assert which branch fired.
 */
export interface LanguageSwitchDeps {
  /** True if this URL was already redirected from earlier this session. */
  recentlyAttemptedHere(): boolean;
  /** True if we've already tried navigating to `url` this session. */
  hasAttemptedNavTo(url: string): boolean;
  /** Mark a URL as redirected-from (arms the loop guard). Defaults to the
   *  current URL; pass an explicit href to also record a navigation TARGET, so a
   *  later bounce back to it is caught by `hasAttemptedNavTo`. */
  markAttempt(href?: string): void;
  /** Log a correction to the on-device dashboard. */
  record(
    mechanism: CorrectionEvent['mechanism'],
    fromLang: LanguageCode,
    toLang: LanguageCode,
  ): Promise<void>;
  /** The strategy applier (injected so tests control navigated/needsReload). */
  applyStrategy: typeof applyStrategy;
  /** Loop-guard-aware partial context merged onto applyStrategy's defaults. */
  loopGuardCtx: Partial<StrategyContext>;
  /** The language the page EXPLICITLY declares for itself — `<html lang>`, or a
   *  self-targeted `<link rel="alternate" hreflang>` — as opposed to anything
   *  Movar inferred. Null when the page declares nothing. Feeds the
   *  already-at-target interlock in {@link attemptLanguageSwitch}. */
  declaredLanguage(): LanguageCode | null;
  /** Navigation surface (real `location` in the content script). */
  location: { readonly href: string; replace(url: string): void; reload(): void };
  /** Toggle the "Movar is driving this click" flag around a synthetic click. */
  setSimulatedClick(active: boolean): void;
}

/** Returns true if a navigation/reload was triggered and the page is unloading. */
export async function tryStrategySwitch(
  deps: LanguageSwitchDeps,
  rule: SiteRule,
  pageLang: LanguageCode,
  priority: readonly LanguageCode[],
): Promise<boolean> {
  if (deps.recentlyAttemptedHere()) return false;
  // Pass the full priority list so searchParams params with
  // `joinPreferences: true` (Google's `lr`) can pipe-join every preferred
  // language — single-target leaves still use priority[0] internally.
  const outcome = deps.applyStrategy(rule.strategy, priority, deps.loopGuardCtx);
  if (outcome.appliedSteps === 0) return false;

  // Only arm the loop guard for an outcome that will actually unload the page —
  // a confirmed navigation or a write that needs a reload. A bare `'click'`
  // (clicked but navigation unobservable) must NOT arm: if the click did
  // nothing, arming would wrongly suppress a later legitimate redirect on this
  // same URL. A real click-driven navigation re-enters applyOnce on the new
  // page, where the guard arms against the post-navigation URL.
  const willUnload = outcome.navigated || outcome.needsReload;
  if (willUnload) {
    const target = priority[0] ?? pageLang;
    deps.markAttempt();
    await deps.record(mechanismForStrategy(rule), pageLang, target);
  }

  if (!outcome.navigated && outcome.needsReload) {
    deps.location.reload();
    return true;
  }
  // Return true when the page may be unloading (navigation or a bare click) so
  // the orchestrator skips the content pass on this tick. `clicked` is the
  // unconfirmed-navigation case — we short-circuit but did not arm above.
  return outcome.navigated || outcome.clicked === true;
}

/** Generic hreflang fallback when no rule exists. Works on any site that
 *  publishes <link rel="alternate" hreflang="..."> for the target language. */
export async function tryHreflangRedirect(
  deps: LanguageSwitchDeps,
  pageLang: LanguageCode,
  priority: LanguageCode[],
): Promise<boolean> {
  if (deps.recentlyAttemptedHere()) return false;
  for (const target of priority) {
    const outcome = deps.applyStrategy({ type: 'hreflang' }, target, deps.loopGuardCtx);
    if (outcome.navigated) {
      deps.markAttempt();
      await deps.record('redirect', pageLang, target);
      return true;
    }
  }
  return false;
}

/** The language an explicit locale param asks for (`ru`, `ru-RU`, `ru_RU`), or
 *  null when absent / unrecognised. Underscore forms are folded to BCP47. */
function requestedLocale(url: URL, param: string): LanguageCode | null {
  const raw = url.searchParams.get(param);
  return raw == null ? null : normalizeBCP47(raw.replaceAll('_', '-'));
}

/** URL-borne locale override: when `param` (Google's `hl`) explicitly requests
 *  a BLOCKED language, navigate to the same URL with it set to the top
 *  preference. Driven by the URL alone — no page-language detection, no host
 *  list beyond the caller's {@link LocaleParamRule} — and self-limiting: the
 *  rewritten URL no longer names a blocked language, and a server that bounces
 *  back to it lands on a target already recorded (`hasAttemptedNavTo`), so it
 *  costs at most one wasted load. Content-script only on purpose: a network
 *  (DNR) rewrite could ping-pong with that server forever (docs/pitfalls.md #9). */
export async function tryBlockedLocaleParam(
  deps: LanguageSwitchDeps,
  settings: MovarSettings,
  param: string | null,
): Promise<boolean> {
  const target = settings.priority[0];
  if (param == null || target == null) return false;
  const url = new URL(deps.location.href);
  const requested = requestedLocale(url, param);
  if (requested == null || !settings.blocked.includes(requested)) return false;
  url.searchParams.set(param, target);
  const next = url.toString();
  if (deps.hasAttemptedNavTo(next)) return false;
  deps.markAttempt();
  deps.markAttempt(next);
  await deps.record('redirect', requested, target);
  deps.location.replace(next);
  return true;
}

/** Picker-link fallback when no rule and no hreflang got us there. Handles both
 *  anchor- and button-based pickers (the latter for form-POST switchers like
 *  bosch-centre). */
export async function tryPickerRedirect(
  deps: LanguageSwitchDeps,
  pickers: Picker[],
  pageLang: LanguageCode,
  priority: LanguageCode[],
): Promise<boolean> {
  const picked = pickRedirectTarget(pickers, priority, deps.location.href);
  if (!picked) return false;
  const { target, language: targetLang } = picked;
  if (target instanceof HTMLAnchorElement)
    return tryAnchorRedirect(deps, target, pageLang, targetLang);
  return tryButtonRedirect(deps, target, pageLang, targetLang);
}

/** True when an anchor picker's `href` is a safe, usable redirect target: a
 *  well-formed http/https URL on this same site, not the current page, and not
 *  one we already navigated TO this session. `href` is page-controlled markup, so the scheme
 *  allowlist here is load-bearing — it stops an injected picker `<a href>` from
 *  turning `location.replace` into a confused-deputy open redirect (#306). */
function isRedirectableAnchorHref(deps: LanguageSwitchDeps, href: string): boolean {
  // `isNavigableHttpUrl` also rejects an empty and a malformed href, so it
  // subsumes the old `!href` guard while adding the missing scheme allowlist.
  if (!isNavigableHttpUrl(href)) return false;
  if (!isSameSiteUrl(href, deps.location.href)) return false;
  if (href === deps.location.href) return false;
  // Per-target loop guard (NOT the coarse recentlyAttemptedHere): refuse only a
  // target we already navigated TO this session. Firing on a URL we merely
  // redirected FROM is exactly what rescues a misconfigured site — its own
  // hreflang can point at a sibling URL that 301s straight back to this blocked
  // page, arming recentlyAttemptedHere here, while the on-page switcher still
  // points at the CORRECT, untried URL (UMI.CMS shops: `hreflang="uk-ua"` →
  // `/ua/ru/…` → 301 → `/ru/…`, but the switcher's "UKR" link goes to the
  // prefix-less Ukrainian page).
  return !deps.hasAttemptedNavTo(href);
}

/** Anchor picker: navigate straight to its validated `href`. */
async function tryAnchorRedirect(
  deps: LanguageSwitchDeps,
  anchor: HTMLAnchorElement,
  pageLang: LanguageCode,
  targetLang: LanguageCode,
): Promise<boolean> {
  const href = anchor.href;
  if (!isRedirectableAnchorHref(deps, href)) return false;
  deps.markAttempt();
  // Recording the target (markAttempt(href)) is what stops a genuinely-bouncing
  // picker from re-firing the same target forever.
  deps.markAttempt(href);
  await deps.record('redirect', pageLang, targetLang);
  deps.location.replace(href);
  return true;
}

/** Button picker: let the site's own form-submit / click handler do the work.
 *  No target URL to guard per-target, so keep the coarse session guard: refuse
 *  to re-fire on a URL we already redirected from. */
async function tryButtonRedirect(
  deps: LanguageSwitchDeps,
  button: HTMLButtonElement,
  pageLang: LanguageCode,
  targetLang: LanguageCode,
): Promise<boolean> {
  if (deps.recentlyAttemptedHere()) return false;
  deps.markAttempt();
  await deps.record('redirect', pageLang, targetLang);
  // Suppress the capture-phase click listener — Movar driving this click is not
  // the user expressing a preference for `targetLang`.
  deps.setSimulatedClick(true);
  try {
    button.click();
  } finally {
    deps.setSimulatedClick(false);
  }
  return true;
}

/** Returns true if a navigation/reload was triggered and the page is unloading.
 *  Strategy ordering (enforce → rule → hreflang → picker) is intentionally
 *  explicit; collapsing it would hide which fallback fired. */
export async function attemptLanguageSwitch(
  deps: LanguageSwitchDeps,
  settings: MovarSettings,
  rule: SiteRule | undefined,
  pageLang: LanguageCode | null,
  target: LanguageCode | undefined,
  pickers: Picker[],
): Promise<boolean> {
  // Enforce-mode rules (search engines): fire regardless of pageLang. A Google
  // SERP can have a Ukrainian interface but Russian-language results —
  // page-language detection can't see that. The strategy must be no-op-safe
  // when the URL is already at the target (searchParams is).
  if (
    rule?.enforce === true &&
    target != null &&
    (await tryStrategySwitch(deps, rule, pageLang ?? target, settings.priority))
  )
    return true;

  // Switch off a blocked-language page.
  if (pageLang == null || target == null || !settings.blocked.includes(pageLang)) return false;

  if (rule) return tryStrategySwitch(deps, rule, pageLang, settings.priority);

  // Contradiction interlock — the page's own declaration outranks our inference.
  //
  // `<html lang>` is tier 2 of the detection chain, so the ONLY tier that can
  // outrank it and land us here with a blocked `pageLang` is tier 1, the picker.
  // When the page explicitly declares it is ALREADY serving `target`, that
  // declaration beats a picker inference and there is nothing to gain by
  // navigating — `target` is the best language on offer. Refusing costs a
  // switch we didn't need; taking it costs the user their URL: every generic
  // redirect below `location.replace`s to a canonical alternate, discarding the
  // query and hash they were looking at.
  //
  // Both past incidents of that shape were mis-read pickers on a
  // `<html lang="uk">` page: yato.com.ua replaced live search results with the
  // homepage (yato-regression.test.ts) and hotline.ua stripped `?tab=`/`?sort=`
  // off product links (fixtures/pickers/hotline-bare-div-picker, whose
  // `expectNavigation: false` row is the corpus-wide form of this guarantee).
  //
  // Deliberately scoped to the no-rule path, BELOW the two branches above:
  // enforce-mode rules (Google's hl/gl params) legitimately fire on a page
  // already declaring the target, and hand-written rules exist precisely for
  // hosts whose own declaration lies — spizhenko.clinic serves `<html lang="ru">`
  // on every locale, and its Ukrainian pages must still be rescued.
  if (deps.declaredLanguage() === target) return false;

  // No site-specific rule: try the page's own hreflang map first (most reliable
  // when present), then fall back to clicking the picker link.
  if (await tryHreflangRedirect(deps, pageLang, settings.priority)) return true;
  if (pickers.length === 0) return false;
  return tryPickerRedirect(deps, pickers, pageLang, settings.priority);
}
