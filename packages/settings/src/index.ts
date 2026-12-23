/** Movar settings schema, defaults, and the locked-language invariant. */

import type { LanguageCode } from '@movar/lang-detect';

/**
 * Locale for Movar's own UI (popup, options). 'auto' follows the browser UI
 * language — only 'en' and 'uk' are translated today; anything else falls back
 * to 'en'. Distinct from {@link MovarSettings.priority}, which is the user's
 * content-language preference negotiated with sites.
 */
export type UiLanguage = 'auto' | 'en' | 'uk';

export const UI_LANGUAGES: readonly UiLanguage[] = ['auto', 'en', 'uk'];

/**
 * How blocked-language content cards are concealed when filtering is on.
 *
 *   curtain — overlay a reversible blur curtain with a "Show" affordance.
 *   hide    — remove every blocked card with `display:none`.
 *
 * The user setting is global: curtain means a curtain wherever content cards
 * are filtered; hide means hard-hide wherever content cards are filtered. See
 * docs/content-filtering-modes.md.
 */
export type ConcealMode = 'curtain' | 'hide';

export const CONCEAL_MODES: readonly ConcealMode[] = ['curtain', 'hide'];

/**
 * Current settings schema version this build understands. Bumped whenever a
 * field is renamed or its representation changes; each bump pairs with a
 * migration step (see {@link migrateSettings}). Stamped into every stored
 * value via {@link defaultSettings.schemaVersion}.
 */
export const CURRENT_SCHEMA_VERSION = 1;

export interface MovarSettings {
  /**
   * Internal, managed schema marker — NOT user-editable. Used by
   * {@link migrateSettings} to upgrade values that roam in across
   * `storage.sync` from older (or newer) builds. The UI must never expose it.
   */
  schemaVersion: number;
  enabled: boolean;
  /** Ordered language priority; the first available language wins. */
  priority: LanguageCode[];
  /**
   * Languages whose content Movar steers away from: the redirect trigger, the
   * conceal candidate overlay, the picker-stripping set, and the popup's
   * "blocked" hero all read this list.
   *
   * **Derived, not user-editable.** {@link enforceLockedLanguages} recomputes it
   * from {@link priority} via {@link deriveBlocked} on every read and before
   * every write, so a stale sync or a hand-edited storage value converges. It
   * stays a stored field (rather than a getter) because every consumer already
   * reads it off `MovarSettings` and the storage shape is a published contract.
   */
  blocked: LanguageCode[];
  /** Domains where Movar takes no action. */
  allowlist: string[];
  /**
   * Allow Movar to modify page DOM: hide blocked-language entries in
   * on-site language pickers and blur content cards in a blocked language.
   * Off by default — the safer baseline ships only header/URL-level switching.
   */
  contentModification: boolean;
  /**
   * When {@link contentModification} is on, how blocked content cards are
   * concealed: behind a reversible {@link ConcealMode} 'curtain' (default) or
   * fully 'hidden'. Ignored while `contentModification` is off.
   */
  concealMode: ConcealMode;
  /** Locale for Movar's own UI; 'auto' follows browser UI language. */
  uiLanguage: UiLanguage;
}

export const defaultSettings: MovarSettings = {
  schemaVersion: CURRENT_SCHEMA_VERSION,
  enabled: true,
  priority: ['uk', 'en'],
  // Spelled out rather than computed so the default stays a readable literal;
  // `derive-blocked.test.ts` pins it to `deriveBlocked(defaultSettings.priority)`
  // so the two can never drift.
  blocked: ['ru'],
  allowlist: [],
  contentModification: false,
  concealMode: 'curtain',
  uiLanguage: 'auto',
};

/**
 * Languages that are permanently blocked. The UI must not offer to remove
 * them from {@link MovarSettings.blocked} or add them to
 * {@link MovarSettings.priority}, and {@link enforceLockedLanguages} re-asserts
 * the invariant at the storage boundary so a stale sync from another device,
 * a hand-edited storage value, or a UI bug can't quietly disable the policy.
 *
 * Russian is locked because Movar's whole reason for existing is helping
 * Ukrainians dodge Russian content — making it user-toggleable would invite
 * "I switched it off and forgot" footguns that break the product premise.
 */
export const LOCKED_BLOCKED_LANGUAGES: readonly LanguageCode[] = ['ru'];

export function isLockedBlocked(code: LanguageCode): boolean {
  return LOCKED_BLOCKED_LANGUAGES.includes(code);
}

/**
 * Which language is imposed over which — **product policy, not user
 * preference**. Keyed by the native language a user speaks; the values are the
 * languages historically imposed on its speakers, which Movar blocks on their
 * behalf.
 *
 * This is why the block list is derived rather than user-edited. Detection
 * distinctiveness is candidate-set-relative (decision 3 in
 * docs/per-snippet-language-detection.md): `ы` is a clean `ru` marker against
 * `uk` and goes **inert** the moment `be` joins the candidate set, because
 * Belarusian uses `ы` too. A well-meaning user adding Belarusian to a free-form
 * block list would therefore weaken rung-1 Russian detection — the failure mode
 * being *under-concealing Russian*, with no visible signal. Which language is
 * imposed over which is a policy question with a right answer; it is not a
 * preference to expose.
 *
 * **Roster reachability.** `priority` is coerced through
 * `normalizeLanguageCode`, whose alias table today resolves
 * `uk`/`ru`/`be`/`bg`/`en`/`pl`/`de`/`es`/`fr`/`it`. The `kk`, `ca`, and `gl`
 * KEYS fall outside it and are therefore **inert**: those codes cannot survive
 * coercion into `priority`, so their imposers are never derived. They are kept
 * because this map is the policy statement, and they switch on for free the day
 * the roster grows. (Their imposed VALUE `es` does resolve, so nothing here
 * would emit a code that coercion then drops — the reachability test pins
 * both halves.) `IMPOSED_OVER reachability` in `derive-blocked.test.ts` records
 * exactly which rows bite today, so the inert set can never silently drift.
 */
export const IMPOSED_OVER: Readonly<Record<LanguageCode, readonly { imposed: LanguageCode }[]>> = {
  uk: [{ imposed: 'ru' }],
  be: [{ imposed: 'ru' }],
  kk: [{ imposed: 'ru' }],
  ca: [{ imposed: 'es' }],
  gl: [{ imposed: 'es' }],
};

/**
 * The block list implied by a priority list:
 * `((⋃ IMPOSED_OVER[priority].imposed) ∪ LOCKED_BLOCKED_LANGUAGES) \ priority`.
 *
 * Pure, deterministic, and idempotent in the sense that matters —
 * `deriveBlocked` is a function of `priority` alone, so re-deriving from an
 * unchanged `priority` always yields an equal list. Order is stable (locked
 * codes first, then imposers in `priority` order) so the order-sensitive
 * comparison in `settings-reaction.ts` never sees a spurious change.
 *
 * **Locked codes are exempt from the `\ priority` subtraction.** The published
 * formula subtracts `priority` from the whole union, which is equivalent here
 * because {@link enforceLockedLanguages} strips locked codes from `priority`
 * before calling this. Exempting them anyway makes the lock hold for a direct
 * caller too, so the invariant does not depend on call order.
 *
 * Non-locked imposers stay overridable: a bilingual Catalan/Spanish speaker who
 * puts `es` in `priority` subtracts it back out of `blocked`. Only `ru` is
 * non-negotiable.
 */
export function deriveBlocked(priority: readonly LanguageCode[]): LanguageCode[] {
  const enabled = new Set(priority);
  const seen = new Set<LanguageCode>();
  const blocked: LanguageCode[] = [];
  // Locked first: unconditional, and it pins `ru` at a stable index.
  for (const code of LOCKED_BLOCKED_LANGUAGES) {
    if (seen.has(code)) continue;
    seen.add(code);
    blocked.push(code);
  }
  for (const native of priority) {
    for (const { imposed } of IMPOSED_OVER[native] ?? []) {
      if (seen.has(imposed) || enabled.has(imposed)) continue;
      seen.add(imposed);
      blocked.push(imposed);
    }
  }
  return blocked;
}

/** Element-wise list equality — used to skip the settings re-allocation only
 *  when the derived list is genuinely unchanged. Comparing lengths alone would
 *  miss a same-length, different-content stored value (`['bg']` → `['ru']`). */
function sameCodes(a: readonly LanguageCode[], b: readonly LanguageCode[]): boolean {
  return a.length === b.length && a.every((code, i) => code === b[i]);
}

/**
 * Coerce `settings` to satisfy the locked-language invariant and re-derive the
 * block list: no locked code is in `priority`, and `blocked` is exactly
 * {@link deriveBlocked}`(priority)`. Pure; returns a new object when a change is
 * needed. Idempotent.
 *
 * Because the app runs this at every read and before every write
 * (`apps/extension/src/lib/settings.ts`), a stored `blocked` that diverges from
 * the derived set — a value synced from a build that still shipped the block-list
 * editor, or a hand-edited storage entry — converges on the next read. That is
 * why no schema-version rung was added for the provenance change: the field's
 * representation is unchanged, and boundary re-derivation is strictly stronger
 * than a one-shot ladder step.
 */
export function enforceLockedLanguages(settings: MovarSettings): MovarSettings {
  const priority = settings.priority.filter((c) => !isLockedBlocked(c));
  const blocked = deriveBlocked(priority);
  // Avoid allocating a new settings object when nothing changed. `priority` is
  // filter-derived, so a length match means it is untouched.
  if (priority.length === settings.priority.length && sameCodes(blocked, settings.blocked)) {
    return settings;
  }
  return { ...settings, blocked, priority };
}

// ─── Exempt-site (allowlist) domain normalization ─────────────────────────
//
// The canonical form for a stored exempt domain. Owned here (#90) — the
// migration module (migrate.ts) deliberately defers full normalization to this
// so it isn't duplicated. Both the UI input side (options/popup) and the app's
// storage boundary normalize through these, so a domain is stored one way and
// matched one way: `hostMatchesDomain` (the runtime matcher) only folds case
// and a trailing dot, so anything it must still match — a `www.` host, a pasted
// URL — has to be reduced to the bare registrable form BEFORE it is stored.

/** Reduce whatever the user typed — a full URL, a `www.` host, mixed case, a
 *  trailing path or port — to the bare lowercase domain used for storage and
 *  matching. Not a validator on its own: pair with {@link DOMAIN_PATTERN}. */
export function normaliseDomain(input: string): string {
  return (
    input
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, '')
      .replace(/^www\./, '')
      // eslint-disable-next-line sonarjs/slow-regex -- linear pattern (single greedy `.*` with no overlapping quantifier or alternation cannot backtrack catastrophically); input is the user's own typed domain, bounded and trusted
      .replace(/[/:].*$/, '')
  );
}

/** A storable exempt-site entry: the literal `localhost`, or a syntactically
 *  valid domain (dot-separated `[a-z0-9]`(+hyphen) labels, at least one dot).
 *  Rejects wildcards, schemes, paths, ports, and every other bare single label.
 *  An entry also covers its subdomains, so a stored `ua` would switch Movar off
 *  on every `.ua` site; `localhost` is the one label with no public sites under
 *  it (see docs/exempt-sites.md). The Safari app keeps a hand copy of this
 *  pattern in `HostSettings.swift`. */
export const DOMAIN_PATTERN =
  // eslint-disable-next-line sonarjs/regex-complexity -- one literal, so the Swift copy can be compared with its `source`; the only addition to the label grammar is the `localhost` alternative
  /^(localhost|[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+)$/i;

/** Whether `input` reduces to a domain that {@link normalizeAllowlist} would
 *  actually keep — i.e. a host/URL that can be stored as an exempt entry. A
 *  dotless host other than `localhost` (an intranet name) normalises to a bare
 *  label that {@link DOMAIN_PATTERN} rejects, so it would be silently dropped at
 *  the storage boundary. UI surfaces gate their "exempt this site" affordance on
 *  this so they never offer an action that reloads the tab without storing
 *  anything. Same rule the boundary applies per-entry, expressed for one host. */
export function isStorableDomain(input: string): boolean {
  return DOMAIN_PATTERN.test(normaliseDomain(input));
}

/** Canonicalize an exempt-site allowlist: normalise each entry, drop any that
 *  isn't a syntactically valid domain, and de-dupe (first-seen order). Pure and
 *  idempotent. Applied at the settings boundary so the runtime host matcher and
 *  the DNR `excludedRequestDomains` both see one canonical form. */
export function normalizeAllowlist(list: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of list) {
    const domain = normaliseDomain(raw);
    if (domain === '' || !DOMAIN_PATTERN.test(domain) || seen.has(domain)) continue;
    seen.add(domain);
    out.push(domain);
  }
  return out;
}
