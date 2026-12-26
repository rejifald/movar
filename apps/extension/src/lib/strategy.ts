import { encodedValue } from '../sites/types';
import type { LangStrategy } from '../sites/types';
import { normalizeBCP47, normalizeLanguageCode } from '@movar/lang-detect';
import type { LanguageCode } from '@movar/lang-detect';
import { isSameSiteUrl } from '@movar/lang-pickers/same-site';
import { DAY_SECONDS } from './time';

/** Internal alias: a target list narrowed at the boundary so leaf
 *  functions can read `targets[0]` without a runtime guard or non-null
 *  assertion. The empty case is rejected by `applyStrategy` before any
 *  leaf is reached. */
type NonEmptyTargets = readonly [LanguageCode, ...LanguageCode[]];

export interface HreflangLink {
  hreflang: string;
  href: string;
}

/** Pluggable side-effect surface — overridable in tests. */
export interface StrategyContext {
  /** Read the current URL. Tests pass an arbitrary URL. */
  getUrl: () => URL;
  /** Replace the current URL (no history entry). */
  navigate: (url: string) => void;
  /** Reload the current page. */
  reload: () => void;
  /** Read/write document.cookie. */
  getCookie: () => string;
  setCookie: (value: string) => void;
  /** Read/write localStorage. */
  getStorage: (key: string) => string | null;
  setStorage: (key: string, value: string) => void;
  /** Click a DOM element matched by a CSS selector. */
  clickSelector: (selector: string) => boolean;
  /** Collect <link rel="alternate" hreflang="..."> entries from the page. */
  getHreflangLinks: () => HreflangLink[];
  /** Optional loop-guard predicate. When set, `hreflang` skips any
   *  candidate URL the caller has already redirected from — used to break
   *  oscillation on sites whose hreflang alternates all share the same
   *  misconfigured `<html lang>`. Defaults to never-skip. */
  isAttemptedUrl?: (href: string) => boolean;
  /** When true, `searchParams` ignores `stripParams` for the purposes of
   *  deciding whether to navigate: a strip-listed token's mere presence no
   *  longer forces a rewrite on its own — only a `params` (e.g. hl/lr) drift
   *  still does. `stripParams` still rides an already-triggered rewrite.
   *  Set by the content script on a repeat same-document tick (a page's own
   *  history.replaceState churn), so a site that keeps reissuing its own
   *  opaque tokens (Google AI Mode's `sei`) can't force a fresh navigation on
   *  every tick — only the first evaluation gets the aggressive one-shot
   *  cleanup. Defaults to the existing (unconditional) trigger behaviour. */
  ignoreStripParamsForTrigger?: boolean;
}

const defaultContext: StrategyContext = {
  getUrl: () => new URL(location.href),
  navigate: (url) => {
    location.replace(url);
  },
  reload: () => {
    location.reload();
  },
  getCookie: () => document.cookie,
  setCookie: (value) => {
    document.cookie = value;
  },
  getStorage: (key) => localStorage.getItem(key),
  setStorage: (key, value) => {
    localStorage.setItem(key, value);
  },
  clickSelector: (selector) => {
    const el = document.querySelector<HTMLElement>(selector);
    if (!el) return false;
    el.click();
    return true;
  },
  getHreflangLinks: () =>
    [...document.querySelectorAll<HTMLLinkElement>('link[rel="alternate"][hreflang]')]
      // Another domain (`brand.ru` → `brand.ua`) counts only when the page's own
      // `<head>` names it; a `<link>` in the body may be part of its content.
      .filter((l) => document.head.contains(l) || isSameSiteUrl(l.href, location.href))
      .map((l) => ({ hreflang: l.hreflang, href: l.href })),
};

export interface StrategyOutcome {
  /** A navigation was triggered (page about to unload). */
  navigated: boolean;
  /** State was written that requires a reload to take effect. */
  needsReload: boolean;
  /** How many concrete steps applied successfully. */
  appliedSteps: number;
  /** A picker element was clicked, but whether it navigates is not observable
   *  synchronously. Distinct from `navigated` (a confirmed location change): a
   *  click that matched a selector might or might not unload the page. The
   *  loop-guard caller must NOT arm on a bare click — only on a confirmed
   *  navigation/reload — so a click that did nothing can't suppress a later
   *  legitimate redirect. Optional, so non-click outcomes keep the old shape. */
  clicked?: boolean;
}

const EMPTY: StrategyOutcome = { navigated: false, needsReload: false, appliedSteps: 0 };

function buildCookie(
  name: string,
  value: string,
  domain: string | undefined,
  path: string,
): string {
  const COOKIE_MAX_AGE_DAYS = 365;
  const oneYear = COOKIE_MAX_AGE_DAYS * DAY_SECONDS;
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    `path=${path}`,
    `max-age=${oneYear}`,
    'SameSite=Lax',
  ];
  if (domain != null) parts.push(`domain=${domain}`);
  return parts.join('; ');
}

function withPathSegment(url: URL, index: number, value: string): URL {
  const next = new URL(url.toString());
  // Split keeps a leading '' from the leading slash, so real-index = index + 1.
  const segs = next.pathname.split('/');
  const realIdx = index + 1;

  const existing = segs[realIdx];
  if (existing !== undefined && existing !== '' && normalizeLanguageCode(existing) !== null) {
    // The slot is already a language code — replace it in place.
    segs[realIdx] = value;
  } else if (realIdx < segs.length) {
    // Slot exists but isn't a language (e.g. a filename) — insert before it.
    segs.splice(realIdx, 0, value);
  } else {
    // Path is shorter than the requested index — pad with empties then append.
    while (segs.length < realIdx) segs.push('');
    segs.push(value);
  }

  next.pathname = segs.join('/');
  return next;
}

/** Two-part TLD suffixes where the registrable name is one label deeper
 *  (e.g. `example.co.uk`, `example.com.au`). Not exhaustive — the canonical
 *  source is the Public Suffix List — but covers the popular cases without
 *  pulling in a 100KB+ dependency. Extend as users report bad rewrites. */
const TWO_PART_TLDS = new Set([
  'co.uk',
  'co.jp',
  'co.kr',
  'co.in',
  'co.za',
  'co.nz',
  'co.il',
  'com.au',
  'com.br',
  'com.cn',
  'com.tr',
  'com.mx',
  'com.ua',
  'com.ar',
  'com.sg',
  'com.hk',
  'com.tw',
  'com.my',
  'com.ph',
  'com.eg',
  'org.uk',
  'org.au',
  'org.nz',
  'gov.uk',
  'gov.au',
  'ac.uk',
  'ac.jp',
  'net.au',
]);

/** Number of trailing hostname labels that form the registrable name for a
 *  two-part TLD (e.g. `co.uk` = 2 labels). Used as the `slice` argument. */
const REGISTRABLE_LABELS = 2;

/** A three-label hostname (e.g. `example.co.uk`) is the minimum depth at
 *  which a two-part TLD can make the first label the registrable name. */
const THREE_LABEL_HOSTNAME = 3;

/** True when the hostname's first label is the registrable name itself —
 *  rewriting it would produce a different domain, not a different subdomain. */
function isApexHostname(hostname: string): boolean {
  const labels = hostname.split('.');
  if (labels.length <= 2) return true;
  if (labels.length === THREE_LABEL_HOSTNAME) {
    const lastTwo = labels.slice(-REGISTRABLE_LABELS).join('.');
    if (TWO_PART_TLDS.has(lastTwo)) return true;
  }
  return false;
}

function withSubdomain(url: URL, value: string): URL | null {
  if (isApexHostname(url.hostname)) return null;
  const next = new URL(url.toString());
  const labels = next.hostname.split('.');
  labels[0] = value;
  next.hostname = labels.join('.');
  return next;
}

function withQuery(url: URL, param: string, value: string): URL {
  const next = new URL(url.toString());
  next.searchParams.set(param, value);
  return next;
}

function withSearchParams(
  url: URL,
  params: readonly { name: string; value: string }[],
  stripParams: readonly string[] = [],
): URL {
  const next = new URL(url.toString());
  for (const name of stripParams) next.searchParams.delete(name);
  for (const { name, value } of params) next.searchParams.set(name, value);
  return next;
}

/** Delete every query param whose name is scrub-listed or starts with a
 *  scrub prefix. Mutates `url`. Matching keys are collected before any
 *  delete — removing entries while iterating URLSearchParams skips keys.
 *
 *  `forEach`, NOT `for…of url.searchParams.keys()`. This function runs in the
 *  content script, and in Firefox a content script is an Xray-wrapped sandbox
 *  where `URLSearchParams`'s WebIDL iterator methods do not survive the
 *  wrapper: `keys()` returns an object that is NOT iterable, so `for…of` threw
 *  `TypeError: searchParams.keys() is not iterable` — out of `applyStrategy`,
 *  out of `applyOnce`, out of the whole content-script bootstrap. Every Movar
 *  feature died on any host whose rule scrubs params (today: Google), which is
 *  why Firefox users saw no `hl`/`lr` rewrite and no concealment at all.
 *
 *  Measured in a live Firefox 153 content script — `forEach` and spreading the
 *  params object itself both work; the iterator methods do not. Note that
 *  `Array.from(searchParams.keys())` does NOT throw, it silently returns `[]`,
 *  so it would have scrubbed nothing while looking correct. */
function scrubSearchParams(
  url: URL,
  names: readonly string[] = [],
  prefixes: readonly string[] = [],
): void {
  const doomed = new Set<string>();
  url.searchParams.forEach((_value, key) => {
    if (names.includes(key) || prefixes.some((prefix) => key.startsWith(prefix))) {
      doomed.add(key);
    }
  });
  for (const key of doomed) url.searchParams.delete(key);
}

/** Categorize a leaf strategy by its side effect. Compound is flattened. */
function partition(steps: LangStrategy[]): { writes: LangStrategy[]; navigates: LangStrategy[] } {
  const writes: LangStrategy[] = [];
  const navigates: LangStrategy[] = [];
  for (const step of steps) {
    if (step.type === 'compound') {
      const inner = partition(step.steps);
      writes.push(...inner.writes);
      navigates.push(...inner.navigates);
    } else if (step.type === 'cookie' || step.type === 'localStorage') {
      writes.push(step);
    } else {
      navigates.push(step);
    }
  }
  return { writes, navigates };
}

function navigateOrNoop(
  currentUrl: string,
  nextUrl: string,
  ctx: StrategyContext,
): StrategyOutcome {
  if (nextUrl === currentUrl) {
    // Target equals current — navigating would just reload, risking a loop.
    return { navigated: false, needsReload: false, appliedSteps: 0 };
  }
  ctx.navigate(nextUrl);
  return { navigated: true, needsReload: false, appliedSteps: 1 };
}

type LeafStrategy = Exclude<LangStrategy, { type: 'compound' }>;
type LeafOf<T extends LeafStrategy['type']> = Extract<LeafStrategy, { type: T }>;

function applyCookie(
  strategy: LeafOf<'cookie'>,
  target: LanguageCode,
  ctx: StrategyContext,
): StrategyOutcome {
  const value = encodedValue(strategy.values, target);
  try {
    ctx.setCookie(buildCookie(strategy.name, value, strategy.domain, strategy.path ?? '/'));
  } catch {
    // Sandboxed iframes, third-party cookie blocking, and a few other
    // browser modes cause `document.cookie = …` to throw. Treat as a
    // silent no-op — we'd rather not redirect than crash applyOnce.
    return { ...EMPTY };
  }
  return { navigated: false, needsReload: true, appliedSteps: 1 };
}

function applyLocalStorage(
  strategy: LeafOf<'localStorage'>,
  target: LanguageCode,
  ctx: StrategyContext,
): StrategyOutcome {
  try {
    ctx.setStorage(strategy.key, encodedValue(strategy.values, target));
  } catch {
    // QuotaExceededError, SecurityError (private mode), or a SDK that's
    // disabled storage all surface here. Same treatment as cookie writes.
    return { ...EMPTY };
  }
  return { navigated: false, needsReload: true, appliedSteps: 1 };
}

function applyPathSegment(
  strategy: LeafOf<'pathSegment'>,
  target: LanguageCode,
  ctx: StrategyContext,
): StrategyOutcome {
  const current = ctx.getUrl().toString();
  const next = withPathSegment(
    ctx.getUrl(),
    strategy.index ?? 0,
    encodedValue(strategy.values, target),
  );
  return navigateOrNoop(current, next.toString(), ctx);
}

function applySubdomain(
  strategy: LeafOf<'subdomain'>,
  target: LanguageCode,
  ctx: StrategyContext,
): StrategyOutcome {
  const current = ctx.getUrl().toString();
  const next = withSubdomain(ctx.getUrl(), encodedValue(strategy.values, target));
  if (!next) return { ...EMPTY };
  return navigateOrNoop(current, next.toString(), ctx);
}

function applyQuery(
  strategy: LeafOf<'query'>,
  target: LanguageCode,
  ctx: StrategyContext,
): StrategyOutcome {
  const current = ctx.getUrl().toString();
  const next = withQuery(ctx.getUrl(), strategy.param, encodedValue(strategy.values, target));
  return navigateOrNoop(current, next.toString(), ctx);
}

/** True when `url` clears every `searchParams` gate: path prefix, required
 *  param, and (if set) an allowed value for a scoping param. False means the
 *  rewrite doesn't apply to this URL — a no-op, not a navigation decision. */
function passesSearchParamsGates(strategy: LeafOf<'searchParams'>, url: URL): boolean {
  // Gate by path first (e.g. only /search, not /maps on the same host).
  if (strategy.onlyOnPath != null && !url.pathname.startsWith(strategy.onlyOnPath)) {
    return false;
  }
  // Gate by required param (e.g. `q=…` for a SERP). Keeps the homepage
  // and other non-SERP surfaces alone.
  if (strategy.onlyWhenParam != null && !url.searchParams.has(strategy.onlyWhenParam)) {
    return false;
  }
  // Gate by allowed param value (e.g. Google's `udm` vertical/mode switch):
  // a shared path can carry several surfaces this rule hasn't been vetted
  // for. Absence of the param passes — the surface being scoped to often
  // carries none at all — only a PRESENT, disallowed value skips the rewrite.
  if (strategy.onlyWhenParamValueIn != null) {
    const { name, values } = strategy.onlyWhenParamValueIn;
    const paramValue = url.searchParams.get(name);
    if (paramValue !== null && !values.includes(paramValue)) return false;
  }
  return !defersToOtherWriter(strategy, url);
}

/** True when `url` already carries a filter another writer applies (e.g.
 *  Google `lr=(-lang_ru)` from a search-engine template or another
 *  extension): rewriting over it ping-pongs with that writer. */
function defersToOtherWriter(strategy: LeafOf<'searchParams'>, url: URL): boolean {
  if (strategy.deferWhenParamIncludes == null) return false;
  const { name, value } = strategy.deferWhenParamIncludes;
  return url.searchParams.get(name)?.includes(value) === true;
}

/** True when `url` is a surface `strategy`'s `searchParams` rewrite is scoped
 *  to — i.e. at least one `searchParams` step clears its gates. A strategy
 *  with no `searchParams` step has no URL scoping and always passes. Lets
 *  rule-level machinery that follows the rewrite (the empty-results retry)
 *  share its scope instead of re-deriving it: Google AI Mode (`udm=50`) has a
 *  `#search` container and zero organic hits by design, so an unscoped retry
 *  read it as an empty SERP and reloaded the chat mid-answer. */
export function isInSearchParamsScope(strategy: LangStrategy, url: URL): boolean {
  const { navigates } = partition([strategy]);
  const scoped = navigates.filter((s): s is LeafOf<'searchParams'> => s.type === 'searchParams');
  return scoped.length === 0 || scoped.some((s) => passesSearchParamsGates(s, url));
}

/** The literal `{name, value}` pairs a `searchParams` rewrite writes.
 *  `joinPreferences: true` joins every preference with `|` (Google's `lr`
 *  accepts `lang_uk|lang_en`) — single-preference callers get the same value
 *  either way, the join is only visible with ≥2 preferences. Otherwise the
 *  top preference alone (guaranteed by the `NonEmptyTargets` boundary type). */
function buildSearchParamValues(
  params: LeafOf<'searchParams'>['params'],
  targets: NonEmptyTargets,
): { name: string; value: string }[] {
  const [top] = targets;
  return params.map((p) => ({
    name: p.name,
    value:
      p.joinPreferences === true
        ? targets.map((t) => (p.prefix ?? '') + encodedValue(p.values, t)).join('|')
        : (p.prefix ?? '') + encodedValue(p.values, top),
  }));
}

function applySearchParams(
  strategy: LeafOf<'searchParams'>,
  targets: NonEmptyTargets,
  ctx: StrategyContext,
): StrategyOutcome {
  const url = ctx.getUrl();
  if (!passesSearchParamsGates(strategy, url)) return { ...EMPTY };
  const current = url.toString();
  const paramValues = buildSearchParamValues(strategy.params, targets);

  // Repeat-tick mode (see StrategyContext.ignoreStripParamsForTrigger): if the
  // `params` alone (hl/lr — no stripping) already reproduce `current`
  // byte-for-byte, nothing that matters changed — a strip-listed token still
  // being present is the page's OWN doing (e.g. Google AI Mode re-asserting
  // `sei` via replaceState on every chat turn), not a reason to force another
  // navigation. A genuine `params` drift falls through to the normal path
  // below exactly as before.
  if (ctx.ignoreStripParamsForTrigger === true) {
    const paramsOnly = withSearchParams(url, paramValues);
    if (paramsOnly.toString() === current) return { ...EMPTY };
  }

  const next = withSearchParams(url, paramValues, strategy.stripParams);
  // The no-op decision is made BEFORE scrubbing: scrub-tier params ride a
  // navigation that is already required (params off-target or a stripped
  // token present) and never cause one. That is what lets a rule scrub a
  // param that appears on every SERP-internal URL without double-loading
  // every pagination or query refinement. Scrubbing only deletes params, so
  // it can widen the diff from `current` but never close it back to a no-op.
  if (next.toString() !== current) {
    scrubSearchParams(next, strategy.scrubParams, strategy.scrubPrefixes);
  }
  return navigateOrNoop(current, next.toString(), ctx);
}

function applyClick(strategy: LeafOf<'click'>, ctx: StrategyContext): StrategyOutcome {
  const clicked = ctx.clickSelector(strategy.selector);
  // We can't observe synchronously whether the click navigated, so we report
  // `clicked` (the element was clicked) rather than claiming `navigated: true`.
  // A bare click must not arm the loop guard — if it did nothing, arming would
  // suppress a later legitimate redirect on this URL. A genuine click-driven
  // navigation re-enters applyOnce on the new page (via the locationchange hook),
  // where the guard can arm against the post-navigation URL instead.
  return {
    navigated: false,
    needsReload: false,
    appliedSteps: clicked ? 1 : 0,
    clicked,
  };
}

/** Hreflang rank tiers (lower wins; 0 = no match). */
const EXACT_REGION_RANK = 1; // e.g. `en-GB` — exact language+region
const LANGUAGE_RANK = 2; // e.g. `en` — bare language match
const X_DEFAULT_RANK = 3; // `x-default` fallback

/** Rank an hreflang link for `target`: lower wins, 0 means no match.
 *  1 = exact region (`en-GB`), 2 = bare language (`en`), 3 = `x-default`. */
function hreflangRank(tag: string, target: LanguageCode, region: string | undefined): number {
  const lower = tag.toLowerCase();
  if (region != null && region !== '' && lower === `${target}-${region}`.toLowerCase())
    return EXACT_REGION_RANK;
  if (normalizeBCP47(tag) === target) return LANGUAGE_RANK;
  if (lower === 'x-default') return X_DEFAULT_RANK;
  return 0;
}

/** Schemes Movar will follow for a page-derived language-switch redirect. A
 *  page-controlled target — an `hreflang` alternate or a picker `<a href>` — is
 *  untrusted markup, so anything outside this set (`javascript:`, `data:`,
 *  `file:`, `blob:`, …) must never reach `location.replace`. */
const NAVIGABLE_REDIRECT_SCHEMES = new Set(['http:', 'https:']);

/** True only when `href` parses to an absolute URL whose scheme is `http:` or
 *  `https:`. Fails closed: a missing href, or one `new URL` cannot parse
 *  (malformed, or relative with no base), returns false so the caller skips it
 *  exactly as it would a missing target. This is the scheme allowlist that
 *  closes the confused-deputy open-redirect in issue #306 — both the hreflang
 *  and picker-anchor redirect paths gate their page-controlled target on it. */
export function isNavigableHttpUrl(href: string | null | undefined): href is string {
  if (href == null || href === '') return false;
  try {
    return NAVIGABLE_REDIRECT_SCHEMES.has(new URL(href).protocol);
  } catch {
    return false;
  }
}

/** Pick the best <link rel=alternate hreflang> match for `target`, skipping
 *  the current URL so we don't bounce in place — and any URL the caller has
 *  flagged as already-attempted so we don't oscillate between sibling
 *  locale URLs that all share the same misconfigured `<html lang>`. */
function findHreflangMatch(
  links: readonly HreflangLink[],
  target: LanguageCode,
  region: string | undefined,
  currentUrl: string,
  isAttempted: (href: string) => boolean,
): string | null {
  let bestHref: string | null = null;
  let bestRank = Infinity;
  for (const link of links) {
    if (!link.href || link.href === currentUrl || isAttempted(link.href)) continue;
    const rank = hreflangRank(link.hreflang, target, region);
    if (rank !== 0 && rank < bestRank) {
      bestRank = rank;
      bestHref = link.href;
    }
  }
  return bestHref;
}

function applyHreflang(
  strategy: LeafOf<'hreflang'>,
  target: LanguageCode,
  ctx: StrategyContext,
): StrategyOutcome {
  const current = ctx.getUrl().toString();
  const isAttempted = ctx.isAttemptedUrl ?? (() => false);
  const href = findHreflangMatch(
    ctx.getHreflangLinks(),
    target,
    strategy.region,
    current,
    isAttempted,
  );
  // Reject a null match AND any page-controlled href whose scheme is not
  // http/https before it reaches `ctx.navigate` (→ location.replace). `href`
  // comes straight from the page's <link rel="alternate"> markup, so this is
  // the scheme allowlist that closes the confused-deputy open-redirect (#306).
  if (!isNavigableHttpUrl(href)) return { ...EMPTY };
  ctx.navigate(href);
  return { navigated: true, needsReload: false, appliedSteps: 1 };
}

function applyLeaf(
  strategy: LeafStrategy,
  targets: NonEmptyTargets,
  ctx: StrategyContext,
): StrategyOutcome {
  // All leaves except `searchParams` operate on the top preference only —
  // a cookie or URL path can hold one value, not a list. `top` is
  // guaranteed by the NonEmptyTargets type at the boundary.
  const [top] = targets;
  switch (strategy.type) {
    case 'cookie': {
      return applyCookie(strategy, top, ctx);
    }
    case 'localStorage': {
      return applyLocalStorage(strategy, top, ctx);
    }
    case 'pathSegment': {
      return applyPathSegment(strategy, top, ctx);
    }
    case 'subdomain': {
      return applySubdomain(strategy, top, ctx);
    }
    case 'query': {
      return applyQuery(strategy, top, ctx);
    }
    case 'searchParams': {
      return applySearchParams(strategy, targets, ctx);
    }
    case 'click': {
      return applyClick(strategy, ctx);
    }
    case 'hreflang': {
      return applyHreflang(strategy, top, ctx);
    }
  }
}

function mergeOutcome(a: StrategyOutcome, b: StrategyOutcome): StrategyOutcome {
  const merged: StrategyOutcome = {
    navigated: a.navigated || b.navigated,
    needsReload: a.needsReload || b.needsReload,
    appliedSteps: a.appliedSteps + b.appliedSteps,
  };
  // Only carry `clicked` when set — keeps the common (non-click) outcome shape
  // free of the optional key so strict-equality assertions on it still hold.
  if (a.clicked === true || b.clicked === true) merged.clicked = true;
  return merged;
}

function runSteps(
  steps: readonly LangStrategy[],
  targets: NonEmptyTargets,
  ctx: StrategyContext,
  stopOnNavigate: boolean,
): StrategyOutcome {
  let outcome: StrategyOutcome = { ...EMPTY };
  for (const step of steps) {
    if (step.type === 'compound') continue; // already flattened by partition
    outcome = mergeOutcome(outcome, applyLeaf(step, targets, ctx));
    if (stopOnNavigate && outcome.navigated) break; // can't navigate twice
  }
  return outcome;
}

export function applyStrategy(
  strategy: LangStrategy,
  target: LanguageCode | readonly LanguageCode[],
  ctx: Partial<StrategyContext> = {},
): StrategyOutcome {
  // Merge with defaults so callers that only want to override one method
  // (e.g. content.ts passing just `isAttemptedUrl`) don't have to restate
  // every side-effect surface. Test callers that pass a full mock ctx
  // still get exactly their mock — every default is overwritten.
  const merged: StrategyContext = { ...defaultContext, ...ctx };

  // Single-value callers (hreflang fallback, every leaf except searchParams,
  // and the existing test suite) lift into a 1-tuple so the rest of the
  // pipeline can treat targets uniformly. searchParams uses the full list
  // when a param sets `joinPreferences: true`. The empty case is rejected
  // here so leaf functions can take `NonEmptyTargets` and read `[0]`
  // without a runtime guard or non-null assertion.
  const list: readonly LanguageCode[] = Array.isArray(target) ? target : [target];
  if (list.length === 0) return { ...EMPTY };
  const targets = list as NonEmptyTargets;

  // Flatten compound and run all writes before the (single) navigation, so the
  // navigation reload picks up the new cookie/localStorage state.
  const steps = strategy.type === 'compound' ? strategy.steps : [strategy];
  const { writes, navigates } = partition(steps);

  const writeOutcome = runSteps(writes, targets, merged, false);
  const navOutcome = runSteps(navigates, targets, merged, true);
  return mergeOutcome(writeOutcome, navOutcome);
}
