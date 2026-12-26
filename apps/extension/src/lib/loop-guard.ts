/**
 * URL-scoped loop guard for the language-switch flow: the tab's set of URLs
 * already tried. A redirect adds the page it leaves and, on some paths, the
 * target it goes to. The guard only stores and answers ({@link isAttemptedUrl});
 * what to check and what to remember is each caller's policy:
 *
 * | Path | Blocked if already tried | Remembers |
 * | --- | --- | --- |
 * | Site rule (`tryStrategySwitch`) | this page; an hreflang step also skips tried targets | this page, only if the page will unload |
 * | hreflang (`tryHreflangRedirect`) | this page and the target | this page |
 * | Locale parameter (`tryBlockedLocaleParam`) | the target | this page and the target |
 * | Picker link (`tryAnchorRedirect`) | the target | this page and the target |
 * | Picker button (`tryButtonRedirect`) | this page | this page |
 * | Empty search results (`confirmAndRetry`) | this page | this page and the target |
 *
 * The site rule and hreflang mark after navigating (the same task, before the
 * page can unload), except a site rule that needs a reload: it marks before
 * reloading. The others mark before. The reasons sit beside each caller, and
 * `redirect-policy.integration.test.ts` pins one case per row.
 *
 * Why a set, not a single URL: sites with a misconfigured `<html lang>`
 * (every locale path serves `lang="ru"`, with hreflang pointing at sibling
 * URLs) can oscillate between two or more URLs that all read as the same
 * blocked language. A single-URL guard misses that — it remembers the
 * previous URL, but we're never on it when we check.
 *
 * State lives in `sessionStorage` so it scopes to the tab and clears on
 * tab close. Each entry also carries a timestamp and self-expires after
 * `SUPPRESSION_TTL_MS`, so a long-lived or repeatedly-reloaded tab retries
 * after the window instead of staying blocked forever. Two legacy on-disk
 * formats — a bare URL string and a JSON array of URL strings — are migrated
 * inline on read (stamped fresh) so users upgrading mid-loop recover without
 * manual storage clearing. The migrated shape is written back to storage once,
 * on first read, so the timestamp stops being re-derived as `now` on every
 * subsequent read — otherwise the entry would never cross `SUPPRESSION_TTL_MS`.
 */

import { SUPPRESSION_TTL_MS } from './time';

/** One recorded redirect attempt: a URL left or targeted, and when. */
interface Attempt {
  url: string;
  ts: number;
}

const ATTEMPT_KEY = 'movar:redirectedFrom';
/** Older builds wrote a binary flag at this key — sweep it on clear. */
const LEGACY_BINARY_KEY = 'movar:redirected';
/** Cap on remembered URLs. Eight covers the deepest oscillation we've seen
 *  in the wild (3-way locale bounce with x-default fallback) with headroom,
 *  while keeping storage cheap. */
const MAX_TRACKED_URLS = 8;

function readStorage(): string | null {
  try {
    return sessionStorage.getItem(ATTEMPT_KEY);
  } catch {
    return null;
  }
}

function writeStorage(value: string): void {
  try {
    sessionStorage.setItem(ATTEMPT_KEY, value);
  } catch {
    // sessionStorage unavailable (private mode, sandboxed iframe) — accept
    // that the guard is a no-op in that environment.
  }
}

/** Persist `entries` once when this read actually migrated a legacy shape (a
 *  bare string, or a bare string inside the array), so the fixed timestamp
 *  sticks instead of being re-derived as `now` on every subsequent read. A
 *  no-op otherwise, so a read of already-normalized entries never re-writes
 *  storage. */
function persistIfMigrated(entries: Attempt[], migrated: boolean): void {
  if (migrated) writeStorage(JSON.stringify(entries));
}

/** Narrow an untrusted parsed array element to a timestamped attempt. */
function isAttempt(item: unknown): item is Attempt {
  return (
    typeof item === 'object' &&
    item !== null &&
    typeof (item as Attempt).url === 'string' &&
    typeof (item as Attempt).ts === 'number'
  );
}

/** Coerce one raw parsed array element into a live attempt (or null to drop
 *  it), and report whether it needed migrating: legacy array-of-strings
 *  entries (no timestamp) are stamped fresh and flagged migrated; new
 *  `{url,ts}` entries are kept only while unexpired and never flagged. */
function toLiveEntry(item: unknown, now: number): { entry: Attempt | null; migrated: boolean } {
  if (typeof item === 'string') return { entry: { url: item, ts: now }, migrated: true };
  if (isAttempt(item) && now - item.ts < SUPPRESSION_TTL_MS)
    return { entry: item, migrated: false };
  return { entry: null, migrated: false };
}

/** Parse a JSON-array blob, returning [] on malformed JSON or a non-array. */
function parseArray(raw: string): unknown[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/** Parse the raw blob into live attempts: migrate the two legacy formats (a
 *  bare URL string, and a JSON array of URL strings) by stamping them with the
 *  current time — treated as fresh so an in-progress loop survives an upgrade —
 *  and drop any entry past the TTL. A migrated shape is written back once (see
 *  `persistIfMigrated`) so the fixed timestamp sticks instead of being
 *  re-derived as `now` on every read. */
function readEntries(): Attempt[] {
  const raw = readStorage();
  if (raw == null || raw === '') return [];
  const now = Date.now();
  // Legacy single-URL format: bare string, not JSON. Migrate inline — this
  // whole branch IS a migration, so always persist the upgraded shape once.
  if (!raw.startsWith('[')) {
    const entries = [{ url: raw, ts: now }];
    persistIfMigrated(entries, true);
    return entries;
  }
  let migrated = false;
  const entries = parseArray(raw).flatMap((item) => {
    const live = toLiveEntry(item, now);
    if (live.migrated) migrated = true;
    return live.entry ? [live.entry] : [];
  });
  persistIfMigrated(entries, migrated);
  return entries;
}

export function getAttemptedUrls(): string[] {
  return readEntries().map((e) => e.url);
}

/** True if `href` is in this tab's attempted set: a page we redirected from,
 *  or a target a caller recorded. */
export function isAttemptedUrl(href: string): boolean {
  return getAttemptedUrls().includes(href);
}

/** Add `href` to the attempted set — by default the current URL, the page a
 *  redirect leaves; pass a target to remember it too. Stamped with the current
 *  time for TTL expiry. Re-marking an already-tracked URL is a
 *  no-op (its original timestamp stands, so the backoff counts from the first
 *  attempt). Writing here also persists the migrated/pruned entries. */
export function markAttempt(href: string = location.href): void {
  const entries = readEntries();
  if (entries.some((e) => e.url === href)) return;
  const next = [...entries, { url: href, ts: Date.now() }];
  while (next.length > MAX_TRACKED_URLS) next.shift();
  writeStorage(JSON.stringify(next));
}

/** Drop the whole history. Called when we land on a non-blocked page and
 *  the previous redirect chain (if any) succeeded. */
export function clearAttempt(): void {
  try {
    sessionStorage.removeItem(ATTEMPT_KEY);
    sessionStorage.removeItem(LEGACY_BINARY_KEY);
  } catch {
    // ignored
  }
}
