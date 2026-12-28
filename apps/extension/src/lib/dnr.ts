import { browser } from 'wxt/browser';
import type { MovarSettings } from '@movar/settings';
import { GOOGLE_REQUEST_DOMAINS } from '@movar/host-match';
import type { LanguageCode } from '@movar/lang-detect';
import { buildAcceptLanguage } from './accept-language';
import { encodedValue } from '../sites/types';
import { GS_FAMILY_PARAMS, googleSearchStrategy } from '../sites/google';

/** A non-empty priority list, the same shape `applyStrategy` narrows to. */
type NonEmptyTargets = readonly [LanguageCode, ...LanguageCode[]];

/** The exact value a `searchParams` param writes for `targets`. MIRRORS the
 *  inline computation in `applySearchParams` (lib/strategy.ts) rather than
 *  importing a shared helper: this module is background-only while
 *  strategy.ts rides in every page's size-budgeted content bundle, and an
 *  extraction shared between them would bill its bytes to every page load
 *  for a background-only consumer. The two copies are pinned together by
 *  the dnr.test.ts parity test ("computes the same URL the content-script
 *  searchParams fallback navigates to"), which fails if either side drifts.
 *  `joinPreferences: true` pipe-joins every preference (Google's `lr`
 *  accepts `lang_uk|lang_en`); otherwise the top preference alone. */
function searchParamValue(
  param: (typeof googleSearchStrategy)['params'][number],
  targets: NonEmptyTargets,
): string {
  const [top] = targets;
  return param.joinPreferences === true
    ? targets.map((t) => (param.prefix ?? '') + encodedValue(param.values, t)).join('|')
    : (param.prefix ?? '') + encodedValue(param.values, top);
}

/** Stable id for our single dynamic Accept-Language rule. */
const ACCEPT_LANGUAGE_RULE_ID = 1;

/** Stable id for the Google /search pre-request language-rewrite rule. */
const GOOGLE_SEARCH_RULE_ID = 2;

/** Stable id for the `allow` rule that stands rule 2 down where the URL
 *  already carries a filter another writer applies (see
 *  {@link buildGoogleSearchDeferRule}). Installed and removed with rule 2. */
const GOOGLE_SEARCH_DEFER_RULE_ID = 3;

/** Session-scoped list of the retries that hold rule 2 down, one id for each: two
 *  tabs can be retrying at once, and one giving up must not bring the rule back
 *  under the other. Absent when nothing holds it.
 *  Deliberately `storage.session`, not `storage.local`: it must survive the
 *  service-worker restart the retry can trigger (an MV3 SW is ephemeral, so an
 *  in-memory list would not — that survival is the whole point) yet must NOT
 *  outlive the browser session that armed it. A browser restart clears session
 *  storage, so onStartup's resync then re-installs the rule cleanly; a persisted
 *  flag could instead strand the rule suspended if the ~30s restore alarm were
 *  ever dropped. See {@link suspendGoogleSearchRedirectRule} and #301. */
const GOOGLE_REDIRECT_SUSPENDED_KEY = 'movar:googleRedirectSuspended';

/** The exact Rule shape the installed `browser` types expect. */
type DnrRule = NonNullable<
  Parameters<typeof browser.declarativeNetRequest.updateDynamicRules>[0]['addRules']
>[number];

/** A plain (non-array, non-null) object — the only nesting DNR rules use. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function arraysDeepEqual(a: readonly unknown[], b: readonly unknown[]): boolean {
  return a.length === b.length && a.every((value, i) => deepEquals(value, b[i]));
}

function recordsDeepEqual(a: Record<string, unknown>, b: Record<string, unknown>): boolean {
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((key) => key in b && deepEquals(a[key], b[key]))
  );
}

/** Structural equality for the JSON-shaped values DNR rules are made of
 *  (plain objects, arrays, primitives). Deliberately strict — key sets must
 *  match exactly and array order counts: a false negative merely costs the
 *  updateDynamicRules write we would have issued anyway, while a false
 *  positive would skip a write that was actually needed. Any doubt (extra
 *  keys a platform filled in, reordered domains) compares unequal. */
function deepEquals(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return arraysDeepEqual(a, b);
  return isRecord(a) && isRecord(b) && recordsDeepEqual(a, b);
}

/**
 * True when the installed dynamic rule with `id` already matches `desired`
 * (`null` = "the rule should be absent"), so the sync can skip its
 * updateDynamicRules call entirely.
 *
 * Why skipping matters: every updateDynamicRules call — even one that changes
 * nothing — rewrites the browser's on-disk dynamic-rules store, and resync()
 * issues one per rule on every service-worker wake. On Safari ≤ 26.4 that
 * store's load path can crash the whole browser at launch (WebKit bug 305585,
 * fixed upstream 2026-01-15), so each redundant write is exposure surface,
 * not just waste. getDynamicRules is a pure read and never touches it.
 *
 * Fail-open: a platform where the read throws (or reports something that
 * doesn't deep-equal what we'd install) gets the unconditional write this
 * module always performed. Only a provably redundant write is skipped.
 */
async function ruleAlreadySynced(id: number, desired: DnrRule | null): Promise<boolean> {
  return rulesAlreadySynced([[id, desired]]);
}

/** {@link ruleAlreadySynced} for a set of rules that are written together:
 *  true only when EVERY id already matches its desired state. */
async function rulesAlreadySynced(
  expected: readonly (readonly [number, DnrRule | null])[],
): Promise<boolean> {
  try {
    // Unfiltered read + local find: the `filter` argument is newer than the
    // API itself and strict-schema platforms reject unknown arguments, while
    // this extension only ever installs a handful of dynamic rules — there is
    // nothing for the filter to save.
    const rules = await browser.declarativeNetRequest.getDynamicRules();
    return expected.every(([id, desired]) =>
      deepEquals(rules.find((rule) => rule.id === id) ?? null, desired),
    );
  } catch {
    return false;
  }
}

/**
 * Install (or remove) a declarativeNetRequest rule that rewrites the
 * Accept-Language header on top-level and sub-frame navigations, so servers
 * serve the user's preferred language. Driven entirely by settings + active
 * state. See movar-spec.md §5.1.
 *
 * Idempotent-cheap: when the installed rule already deep-equals what this
 * call would write (including "should be absent and is absent"), the
 * updateDynamicRules write is skipped — see {@link ruleAlreadySynced}.
 */
export async function syncAcceptLanguageRule(
  settings: MovarSettings,
  active: boolean,
  /** Every host Movar stands down on, whatever the reason (`excludedHosts` in
   *  stand-down.ts). `settings.allowlist` is not read here. */
  excludedHosts: readonly string[],
): Promise<void> {
  const removeRuleIds = [ACCEPT_LANGUAGE_RULE_ID];

  // No-op states: extension off, paused, or nothing to prefer.
  if (!active || !settings.enabled || settings.priority.length === 0) {
    if (await ruleAlreadySynced(ACCEPT_LANGUAGE_RULE_ID, null)) return;
    await browser.declarativeNetRequest.updateDynamicRules({ removeRuleIds });
    return;
  }

  const rule: DnrRule = {
    id: ACCEPT_LANGUAGE_RULE_ID,
    priority: 1,
    action: {
      type: 'modifyHeaders',
      requestHeaders: [
        {
          header: 'Accept-Language',
          operation: 'set',
          value: buildAcceptLanguage(settings.priority),
        },
      ],
    },
    condition: {
      resourceTypes: ['main_frame', 'sub_frame'],
      ...(excludedHosts.length > 0 ? { excludedRequestDomains: [...excludedHosts] } : {}),
    },
  };

  if (await ruleAlreadySynced(ACCEPT_LANGUAGE_RULE_ID, rule)) return;
  try {
    await browser.declarativeNetRequest.updateDynamicRules({ removeRuleIds, addRules: [rule] });
  } catch {
    // The API removes `removeRuleIds` before adding `addRules`, so reusing the
    // id in one call is the documented way to replace a rule. Safari has
    // rejected exactly that with "Rule 1 does not have a unique ID", which
    // left the stale rule in place. Replace it in two steps instead: a brief
    // window with no rule beats keeping an outdated Accept-Language header.
    // An add that is genuinely invalid still throws from the second call.
    await browser.declarativeNetRequest.updateDynamicRules({ removeRuleIds });
    await browser.declarativeNetRequest.updateDynamicRules({ addRules: [rule] });
  }
}

/** Escape a literal for embedding in an RE2-compatible `regexFilter`. RE2's
 *  metacharacters are a subset of JS RegExp's, so JS-style escaping is safe. */
function escapeRegexLiteral(literal: string): string {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
}

/** The RE2 prefix both Google rules share: the web-search host (`google.<tld>`
 *  / `www.google.<tld>`) and the `onlyOnPath` path, up to the query's `?`. */
function googleSerpUrlPrefix(): string {
  return String.raw`^https?://(?:www\.)?google\.[^/?]+${escapeRegexLiteral(googleSearchStrategy.onlyOnPath)}[^?#]*\?`;
}

/** RE2 for a literal query VALUE as it may appear on the wire: every
 *  non-alphanumeric character also matches its percent-encoded form, so
 *  `(-lang_ru)` and `%28-lang_ru%29` both match. Hex case is covered by
 *  regexFilter being case-insensitive by default (`isUrlFilterCaseSensitive`). */
function encodedValuePattern(value: string): string {
  const HEX_RADIX = 16;
  return value.replaceAll(/[^A-Za-z0-9]/g, (c) => {
    const hex = (c.codePointAt(0) ?? 0).toString(HEX_RADIX).toUpperCase().padStart(2, '0');
    return `(?:${escapeRegexLiteral(c)}|%${hex})`;
  });
}

/**
 * Build the `allow` rule that stands the /search redirect (rule 2) down where
 * the URL already carries `googleSearchStrategy.deferWhenParamIncludes` —
 * Google's `lr=(-lang_ru)`, a filter that already excludes Russian, written by
 * the user's search-engine template or another extension.
 *
 * Why it exists: DNR redirects from different extensions are each re-evaluated
 * against the other's output. A second extension that forces
 * `lr=(-lang_ru)` and rule 2 forcing `lang_uk|lang_en` redirect each other
 * until Chrome fails the navigation with ERR_TOO_MANY_REDIRECTS (reported
 * live; reproduced with a two-extension Chromium probe). Rule 2's same-URL
 * no-op only stops OUR rule looping on itself. Within one extension a matching
 * higher-priority `allow` beats a `redirect`, so this rule wins exactly where
 * the content-script gate (`passesSearchParamsGates`) also stands down — the
 * two layers stay in step.
 */
export function buildGoogleSearchDeferRule(): DnrRule {
  const { name, value } = googleSearchStrategy.deferWhenParamIncludes;
  return {
    id: GOOGLE_SEARCH_DEFER_RULE_ID,
    priority: 2,
    action: { type: 'allow' },
    condition: {
      regexFilter: `${googleSerpUrlPrefix()}(?:[^#]*&)?${escapeRegexLiteral(name)}=[^&#]*${encodedValuePattern(value)}`,
      requestDomains: [...GOOGLE_REQUEST_DOMAINS],
      resourceTypes: ['main_frame'],
    },
  };
}

/**
 * Build the Google /search redirect rule for `priority`.
 *
 * This is the prevention layer for the empty-SERP session pin
 * (docs/google-search-url-params.md): the content-script `searchParams`
 * rewrite acts only AFTER the raw entry request — carrying Chrome's opaque
 * `gs_lcrp` omnibox token and no `lr` — has already been served, which both
 * wastes a page load on every entry search and lets the poisoned request seed
 * a server-side pinned candidate set that can zero out results under the `lr`
 * filter. A DNR redirect rewrites the URL BEFORE the request leaves the
 * browser, so the poisoned request never reaches Google: no pin seeding, no
 * double load, one render per search.
 *
 * Everything this condition/action pair reads is derived from
 * `googleSearchStrategy` — the same object the content-script fallback
 * applies — so these fields cannot drift between the two layers:
 *   - condition: `onlyOnPath` ('/search' path prefix) + `onlyWhenParam`
 *     (`q` present), host-gated to every google.* ccTLD via
 *     {@link GOOGLE_REQUEST_DOMAINS} and to the bare / `www.` host by the
 *     regex (no news./support./… subdomains). `/maps` and other non-/search paths
 *     never match; a q-less homepage never matches.
 *   - action: `queryTransform` with `addOrReplaceParams` for the language
 *     params (`hl`, pipe-joined `lr` via {@link searchParamValue}) and
 *     `removeParams` for the strip + scrub tiers. The two tiers collapse
 *     here deliberately: at the network layer a redirect costs no page load,
 *     so the strip-vs-scrub trigger-cost distinction that shapes the
 *     content-script rule has nothing to price. `scrubPrefixes` cannot be
 *     expressed (removeParams is exact-name only) — the enumerated
 *     {@link GS_FAMILY_PARAMS} stand in, and the content-script fallback
 *     still prefix-scrubs anything new.
 *
 * NOT derived: `googleSearchStrategy.onlyWhenParamValueIn` (scopes the
 * content-script rewrite to the plain results page — no `udm`, or `udm=14` —
 * see docs/google-search-url-params.md, "AI Mode chat"). Chrome's
 * `regexFilter` is RE2 (no lookaround), so "present but not an allowed value"
 * has no clean single-regex expression the way "present" or "absent" do —
 * this rule still redirects the first main_frame request to ANY `/search?q=`
 * URL regardless of `udm`. That one-time redirect is harmless in isolation
 * (no reload loop from a single rewrite); the content-script gate is what
 * actually stops any further engagement once the page has loaded. A
 * deliberate, documented asymmetry — not the drift this comment otherwise
 * guards against.
 *
 * Idempotence / loop safety: the transform is a fixed point after one
 * application — addOrReplaceParams writes the same values and removeParams
 * finds nothing left — so re-evaluating the rule against its own output
 * computes an identical URL, and DNR skips redirects whose target equals the
 * request URL. An already-rewritten SERP-internal navigation (pagination,
 * refinement with `hl`/`lr` intact and no removable token) is likewise a
 * same-URL no-op: the rule matches, the redirect is skipped, nothing loads
 * twice.
 */
export function buildGoogleSearchRedirectRule(
  priority: NonEmptyTargets,
  excludedDomains: readonly string[] = [],
): DnrRule {
  const { onlyWhenParam, stripParams, scrubParams } = googleSearchStrategy;
  const removeParams = [...new Set([...stripParams, ...scrubParams, ...GS_FAMILY_PARAMS])];
  return {
    id: GOOGLE_SEARCH_RULE_ID,
    priority: 1,
    action: {
      type: 'redirect',
      redirect: {
        transform: {
          queryTransform: {
            addOrReplaceParams: googleSearchStrategy.params.map((p) => ({
              key: p.name,
              value: searchParamValue(p, priority),
            })),
            removeParams,
          },
        },
      },
    },
    condition: {
      // Path prefix + "`q` param present" — mirrors the content-script's
      // onlyOnPath/onlyWhenParam gates only, NOT its onlyWhenParamValueIn
      // (udm) scoping (see this function's doc comment). RE2-compatible (no
      // lookaround): `q` must directly follow the `?` or a `&`, so
      // `oq=`/`aqs=` can't satisfy the gate.
      // Host anchored to the web-search hosts (`google.<tld>`, `www.google.<tld>`)
      // the content-script rule matches (`isGoogleSerpHost`): `requestDomains`
      // alone also matches every subdomain, and news.google.com's own
      // `/search?q=` 302s a rewritten `hl` back when `ceid` disagrees.
      regexFilter: `${googleSerpUrlPrefix()}(?:[^#]*&)?${escapeRegexLiteral(onlyWhenParam)}=`,
      requestDomains: [...GOOGLE_REQUEST_DOMAINS],
      // main_frame only: the content-script rewrite acts on top-level
      // documents, and a framed google.* /search embed is not a surface the
      // user searched from.
      resourceTypes: ['main_frame'],
      ...(excludedDomains.length > 0 ? { excludedRequestDomains: [...excludedDomains] } : {}),
    },
  };
}

/**
 * True while an empty-SERP retry has suspended rule 2 (see
 * {@link suspendGoogleSearchRedirectRule}). Read on every resync so a
 * service-worker-wake re-sync honors an in-flight suspension instead of
 * re-installing the rule mid-retry (#301).
 *
 * Fail-open, matching {@link ruleAlreadySynced}: a storage read that throws
 * reports "not suspended", so a platform without `storage.session` degrades to
 * the pre-#301 behaviour (the rule is re-installed) rather than being stranded.
 */
async function isGoogleRedirectSuspended(): Promise<boolean> {
  try {
    return (await googleRedirectHolds()).length > 0;
  } catch {
    return false;
  }
}

async function googleRedirectHolds(): Promise<string[]> {
  const stored = await browser.storage.session.get(GOOGLE_REDIRECT_SUSPENDED_KEY);
  const holds: unknown = stored[GOOGLE_REDIRECT_SUSPENDED_KEY];
  return Array.isArray(holds) ? (holds as string[]) : [];
}

/**
 * End the empty-SERP-retry suspension, whoever holds it. The background's restore alarm
 * calls this immediately BEFORE its resync, so {@link syncGoogleSearchRedirectRule}
 * — which otherwise treats an active suspension as a no-op state — actually
 * re-installs rule 2 once the retry window has closed.
 */
export async function clearGoogleRedirectSuspension(): Promise<void> {
  await browser.storage.session.remove(GOOGLE_REDIRECT_SUSPENDED_KEY);
}

/**
 * Install (or remove) the Google /search pre-request redirect rule. Gated and
 * regenerated exactly like {@link syncAcceptLanguageRule} — same settings,
 * active flag and excluded hosts — so both dynamic rules always tell the same
 * story about whether Movar is active for a host. Also like it,
 * idempotent-cheap: a write whose outcome is already installed is skipped
 * ({@link ruleAlreadySynced}).
 *
 * The content-script `searchParams` rewrite stays installed regardless: it is
 * the functional fallback wherever this rule can't act — platforms whose DNR
 * lacks `redirect`/`queryTransform` support (the install below tolerates a
 * rejection), and requests DNR never sees. Redundancy is harmless by
 * construction: on a DNR-rewritten URL the fallback computes a no-op.
 */
export async function syncGoogleSearchRedirectRule(
  settings: MovarSettings,
  active: boolean,
  /** Every host Movar stands down on, whatever the reason (`excludedHosts` in
   *  stand-down.ts). `settings.allowlist` is not read here. */
  excludedHosts: readonly string[],
): Promise<void> {
  // Rule 3 (the defer `allow`) only ever exists alongside rule 2, so both
  // are written — and removed — together.
  const removeRuleIds = [GOOGLE_SEARCH_RULE_ID, GOOGLE_SEARCH_DEFER_RULE_ID];

  // Safari is compile-time excluded: its DNR nominally accepts `transform`
  // from 17 but queryTransform handling has verified open bugs, and a rule
  // that rewrites URLs *wrong* is worse than the content-script fallback
  // (which stays active there). Chrome/Firefox both implement the transform
  // and the same-URL no-op this rule's loop safety rests on (Firefox
  // documents it verbatim: a redirect action "does not redirect the request
  // when … the action does not change the request").
  // Destructuring gives the type-level non-empty proof `settings.priority`
  // (a plain array) can't carry: `top == null` IS the empty-priority check.
  const [top, ...restPriority] = settings.priority;
  // A live empty-SERP retry may have suspended rule 2 (removed it so the retry's
  // lr-less navigation isn't re-filtered at the network layer). Honoring that
  // here is what stops a service-worker-wake resync from re-installing rule 2
  // mid-retry and bouncing the retry back to the pinned URL (#301) — the
  // background's restore alarm clears the flag and re-syncs once the retry
  // window closes. Read LAST so the cheap env/active checks short-circuit the
  // storage round-trip away on the Safari / paused / disabled wakes that never
  // install the rule anyway.
  const noOpStates =
    import.meta.env['BROWSER'] === 'safari' ||
    !active ||
    !settings.enabled ||
    top == null ||
    (await isGoogleRedirectSuspended());
  if (noOpStates) {
    const absent = removeRuleIds.map((id) => [id, null] as const);
    if (await rulesAlreadySynced(absent)) return;
    await browser.declarativeNetRequest.updateDynamicRules({ removeRuleIds });
    return;
  }

  const rule = buildGoogleSearchRedirectRule([top, ...restPriority], excludedHosts);
  const deferRule = buildGoogleSearchDeferRule();

  if (
    await rulesAlreadySynced([
      [GOOGLE_SEARCH_RULE_ID, rule],
      [GOOGLE_SEARCH_DEFER_RULE_ID, deferRule],
    ])
  ) {
    return;
  }
  try {
    await browser.declarativeNetRequest.updateDynamicRules({
      removeRuleIds,
      addRules: [rule, deferRule],
    });
  } catch {
    // DNR redirect/queryTransform support varies by browser (Safari lags
    // Chrome/Firefox). A platform that rejects the rule shape keeps the
    // content-script searchParams rewrite as the only layer — same params,
    // one visible reload later. Sweep any stale copy so a rejecting platform
    // never serves a rule from an older build.
    try {
      await browser.declarativeNetRequest.updateDynamicRules({ removeRuleIds });
    } catch {
      // Removal is best-effort on a platform that rejects even that.
    }
  }
}

/**
 * Suspend the Google /search redirect rule (remove rule 2 only; the
 * Accept-Language rule is untouched). The empty-results retry calls this — via
 * a background message — right before it navigates to the same query with `lr`
 * dropped to escape a server-side session pin. Without it, this redirect rule
 * would re-add `lr` pre-request and bounce the retry back to the pinned URL:
 * the rule can't see the content-script loop-guard that already stops the
 * *content* rewrite from re-adding it. The background schedules a timed alarm
 * to re-install the rule shortly after (via {@link syncGoogleSearchRedirectRule}),
 * so a dropped rule always comes back even if the retrying tab never reports in.
 *
 * The persisted flag is set FIRST, before the rule removal: if this message
 * woke a slept service worker, `main()` re-runs its wake resync concurrently,
 * and that resync reads the flag ({@link isGoogleRedirectSuspended}) — recording
 * the suspension before anything else minimizes the window in which the
 * concurrent resync could re-install the rule the removal below just dropped
 * (#301).
 *
 * Returns the caller's hold, for {@link releaseGoogleSearchRedirectRule}. Both
 * read and then write the list, so they run in the rule-write queue.
 */
export async function suspendGoogleSearchRedirectRule(): Promise<string> {
  const hold = crypto.randomUUID();
  await browser.storage.session.set({
    [GOOGLE_REDIRECT_SUSPENDED_KEY]: [...(await googleRedirectHolds()), hold],
  });
  await browser.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: [GOOGLE_SEARCH_RULE_ID],
  });
  return hold;
}

/**
 * Give up one hold from {@link suspendGoogleSearchRedirectRule}, for a retry that
 * will not navigate after all. True when that ended the suspension: the caller
 * then resyncs to bring the rule back. A retry that did navigate never calls
 * this, so its hold lasts until the alarm.
 */
export async function releaseGoogleSearchRedirectRule(hold: string): Promise<boolean> {
  const holds = await googleRedirectHolds();
  const rest = holds.filter((held) => held !== hold);
  if (rest.length === holds.length) return false;
  if (rest.length > 0) {
    await browser.storage.session.set({ [GOOGLE_REDIRECT_SUSPENDED_KEY]: rest });
    return false;
  }
  await clearGoogleRedirectSuspension();
  return true;
}
