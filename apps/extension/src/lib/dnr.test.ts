import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MockInstance } from 'vitest';
import { browser } from 'wxt/browser';
import { fakeBrowser } from 'wxt/testing';
import { defaultSettings } from '@movar/settings';
import type { LanguageCode } from '@movar/lang-detect';
import { buildAcceptLanguage } from './accept-language';
import { applyStrategy } from './strategy';
import { googleRule } from '../sites/google';
import {
  buildGoogleSearchDeferRule,
  buildGoogleSearchRedirectRule,
  clearGoogleRedirectSuspension,
  releaseGoogleSearchRedirectRule,
  suspendGoogleSearchRedirectRule,
  syncAcceptLanguageRule,
  syncGoogleSearchRedirectRule,
} from './dnr';

/** Spy on the one API this module drives. We assert on the exact argument
 *  object so both the add (install) and remove-only (uninstall) shapes are
 *  pinned. */
function spyUpdate(): ReturnType<typeof vi.spyOn> {
  return vi.spyOn(browser.declarativeNetRequest, 'updateDynamicRules').mockResolvedValue();
}

/** The dynamic-rules read that gates the redundant-write skip. Left unmocked,
 *  fakeBrowser's getDynamicRules throws "not implemented", which the sync
 *  treats as "installed state unknown → write unconditionally" — that is why
 *  every test outside the skip block below still exercises the write path
 *  without mocking this. */
function spyGetDynamicRules(): MockInstance<() => Promise<unknown[]>> {
  return vi.spyOn(browser.declarativeNetRequest, 'getDynamicRules');
}

/** Run one unconditionally-writing sync (getDynamicRules is unmocked here, so
 *  the fakeBrowser read throws and the sync fails open to the write) and
 *  return the exact Accept-Language rule it installed — cloned, so the skip
 *  tests compare structure rather than object identity — then clear the spy
 *  so assertions start fresh. */
async function captureAcceptLanguageRule(
  update: ReturnType<typeof spyUpdate>,
  priority: LanguageCode[],
): Promise<unknown> {
  await syncAcceptLanguageRule({ ...defaultSettings, priority }, true, []);
  const rule = structuredClone(update.mock.calls[0]![0].addRules![0]);
  update.mockClear();
  return rule;
}

/** wxt's fakeBrowser has no in-memory declarativeNetRequest store (it throws
 *  "not implemented"), so to assert the *cumulative* effect of a sequence of
 *  calls we replay the recorded add/remove operations into a tiny local map
 *  ourselves — the same bookkeeping Chrome does internally. */
function rulesAfter(update: ReturnType<typeof vi.spyOn>): unknown[] {
  const store = new Map<number, unknown>();
  for (const call of update.mock.calls) {
    const arg = call[0] as {
      removeRuleIds?: number[];
      addRules?: { id: number }[];
    };
    for (const id of arg.removeRuleIds ?? []) store.delete(id);
    for (const rule of arg.addRules ?? []) store.set(rule.id, rule);
  }
  return [...store.values()];
}

/** `ACCEPT_LANGUAGE_RULE_ID` is an internal constant in `dnr.ts` (not
 *  exported — it's an implementation detail). We parse it from the source
 *  text rather than making it public. This mirrors what the original e2e
 *  drift test did (russian-browser-lang.spec.ts), but runs in the extension's
 *  vitest suite where the source files are directly accessible via `__dirname`,
 *  avoiding the cross-package filesystem gymnastics the e2e package needed.
 *
 *  If `ACCEPT_LANGUAGE_RULE_ID` is ever promoted to a named export, replace
 *  the regex approach with a direct import and update this test. */
describe('ACCEPT_LANGUAGE_RULE_ID', () => {
  it('is 1 (stable DNR contract — changing this breaks users mid-session)', () => {
    const src = readFileSync(path.resolve(__dirname, 'dnr.ts'), 'utf8');
    const match = /ACCEPT_LANGUAGE_RULE_ID\s*=\s*(\d+)/.exec(src);
    const ruleId = match ? Number(match[1]) : null;

    // The pinned value is 1. If this test fails it means dnr.ts changed the
    // constant — Chrome's declarativeNetRequest keyed any in-flight rules to
    // that id, so bumping it orphans existing rules until the next SW restart.
    // Any change must be intentional and paired with a migration strategy.
    expect(ruleId).toBe(1);
  });
});

describe('GOOGLE_SEARCH_RULE_ID', () => {
  it('is 2 (stable DNR contract, same migration caveat as rule 1)', () => {
    const src = readFileSync(path.resolve(__dirname, 'dnr.ts'), 'utf8');
    const match = /GOOGLE_SEARCH_RULE_ID\s*=\s*(\d+)/.exec(src);
    const ruleId = match ? Number(match[1]) : null;
    expect(ruleId).toBe(2);
  });
});

describe('syncAcceptLanguageRule', () => {
  // The single dynamic rule's id (pinned to 1 by the contract test above);
  // updateDynamicRules always names it in removeRuleIds before re-adding, so
  // an in-flight rule is replaced atomically rather than duplicated.
  const RULE_ID = 1;

  beforeEach(() => {
    fakeBrowser.reset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('installs a modifyHeaders rule for the active, enabled, non-empty case', async () => {
    const update = spyUpdate();
    const settings = { ...defaultSettings, priority: ['uk', 'en'], allowlist: [] };
    await syncAcceptLanguageRule(settings, true, []);

    expect(update).toHaveBeenCalledTimes(1);
    const arg = update.mock.calls[0]![0] as Parameters<
      typeof browser.declarativeNetRequest.updateDynamicRules
    >[0];
    // The stale rule is always swept before the fresh one lands.
    expect(arg.removeRuleIds).toEqual([RULE_ID]);
    expect(arg.addRules).toHaveLength(1);
    const rule = arg.addRules![0]!;
    expect(rule.id).toBe(RULE_ID);
    expect(rule.action.type).toBe('modifyHeaders');
    // The header value is delegated to buildAcceptLanguage — assert it matches
    // rather than re-deriving the q-value format here.
    expect(rule.action.requestHeaders).toEqual([
      { header: 'Accept-Language', operation: 'set', value: buildAcceptLanguage(['uk', 'en']) },
    ]);
    // Only navigations get the rewrite — never sub-resource requests.
    expect(rule.condition.resourceTypes).toEqual(['main_frame', 'sub_frame']);
  });

  it('excludes exactly the hosts it is given', async () => {
    // The allowlist arrives in that list (stand-down.ts `excludedHosts`); the
    // rule never reads it from the settings itself.
    const update = spyUpdate();
    await syncAcceptLanguageRule(
      { ...defaultSettings, priority: ['uk'], allowlist: ['unlisted.test'] },
      true,
      ['example.com', 'foo.test'],
    );
    const rule = (update.mock.calls[0]![0].addRules ?? [])[0]!;
    expect(rule.condition.excludedRequestDomains).toEqual(['example.com', 'foo.test']);
  });

  it('omits excludedRequestDomains entirely when no host is excluded', async () => {
    // An empty `excludedRequestDomains: []` would be a meaningless key; the
    // rule should not carry it at all.
    const update = spyUpdate();
    await syncAcceptLanguageRule({ ...defaultSettings, priority: ['uk'], allowlist: [] }, true, []);
    const rule = (update.mock.calls[0]![0].addRules ?? [])[0]!;
    expect('excludedRequestDomains' in rule.condition).toBe(false);
  });

  it('removes the rule (no addRules) when inactive — paused / toggled off at runtime', async () => {
    const update = spyUpdate();
    await syncAcceptLanguageRule({ ...defaultSettings, priority: ['uk', 'en'] }, false, []);

    expect(update).toHaveBeenCalledTimes(1);
    const arg = update.mock.calls[0]![0];
    expect(arg.removeRuleIds).toEqual([RULE_ID]);
    // The remove-only path must NOT add a rule back.
    expect('addRules' in arg).toBe(false);
  });

  it('removes the rule when the extension is disabled (settings.enabled=false)', async () => {
    const update = spyUpdate();
    await syncAcceptLanguageRule(
      { ...defaultSettings, enabled: false, priority: ['uk'] },
      true,
      [],
    );
    const arg = update.mock.calls[0]![0];
    expect(arg.removeRuleIds).toEqual([RULE_ID]);
    expect('addRules' in arg).toBe(false);
  });

  it('removes the rule when there is nothing to prefer (empty priority)', async () => {
    // With an empty priority list there is no Accept-Language to assert, so the
    // header rewrite must be torn down rather than installed with a bogus value.
    const update = spyUpdate();
    await syncAcceptLanguageRule({ ...defaultSettings, priority: [] }, true, []);
    const arg = update.mock.calls[0]![0];
    expect(arg.removeRuleIds).toEqual([RULE_ID]);
    expect('addRules' in arg).toBe(false);
  });

  it('a remove-then-install sequence leaves exactly one rule registered (no duplication)', async () => {
    // Deactivate (removes), then activate (re-adds). Because every call sweeps
    // RULE_ID first, replaying the operations yields a single rule, never two —
    // an install never stacks on top of a stale copy.
    const update = spyUpdate();
    await syncAcceptLanguageRule({ ...defaultSettings, priority: ['uk'] }, false, []);
    expect(rulesAfter(update)).toHaveLength(0);
    await syncAcceptLanguageRule({ ...defaultSettings, priority: ['uk'] }, true, []);
    const rules = rulesAfter(update) as { id: number }[];
    expect(rules).toHaveLength(1);
    expect(rules[0]!.id).toBe(RULE_ID);
  });

  it('replaces the rule in two steps when the platform rejects remove+add of one id in a single call', async () => {
    // Safari has rejected `{ removeRuleIds: [1], addRules: [rule 1] }` with
    // "Rule 1 does not have a unique ID", which left the stale rule live.
    const update = spyUpdate().mockImplementation(async (arg: unknown) => {
      const { removeRuleIds = [], addRules = [] } = arg as {
        removeRuleIds?: number[];
        addRules?: unknown[];
      };
      if (removeRuleIds.length > 0 && addRules.length > 0) {
        throw new Error('Rule 1 does not have a unique ID.');
      }
      await Promise.resolve();
    });

    await syncAcceptLanguageRule({ ...defaultSettings, priority: ['uk'] }, true, []);

    const calls = update.mock.calls.map(([arg]: unknown[]) => arg as Record<string, unknown>);
    expect(calls).toHaveLength(3);
    expect(calls[1]).toEqual({ removeRuleIds: [RULE_ID] });
    expect((calls[2]!.addRules as { id: number }[]).map((r) => r.id)).toEqual([RULE_ID]);
  });

  it('still surfaces an add the platform rejects outright', async () => {
    spyUpdate().mockImplementation(async (arg: unknown) => {
      if ((arg as { addRules?: unknown[] }).addRules !== undefined) {
        throw new Error('Rule with id 1 is invalid.');
      }
      await Promise.resolve();
    });

    await expect(
      syncAcceptLanguageRule({ ...defaultSettings, priority: ['uk'] }, true, []),
    ).rejects.toThrow('invalid');
  });

  it('re-installing while already active still leaves exactly one rule (idempotent install)', async () => {
    // Two consecutive active syncs (e.g. a settings change re-running the
    // sync): each names RULE_ID in removeRuleIds, so the second replaces the
    // first in place instead of producing a duplicate.
    const update = spyUpdate();
    await syncAcceptLanguageRule({ ...defaultSettings, priority: ['uk'] }, true, []);
    await syncAcceptLanguageRule({ ...defaultSettings, priority: ['uk', 'en'] }, true, []);
    expect(rulesAfter(update)).toHaveLength(1);
  });
});

/** The queryTransform shape buildGoogleSearchRedirectRule emits. Narrowed
 *  locally — the installed browser types keep these keys optional. */
interface QueryTransform {
  addOrReplaceParams: { key: string; value: string }[];
  removeParams: string[];
}

function queryTransformOf(rule: ReturnType<typeof buildGoogleSearchRedirectRule>): QueryTransform {
  const redirect = rule.action.redirect as {
    transform?: { queryTransform?: QueryTransform };
  };
  const transform = redirect.transform?.queryTransform;
  if (!transform) throw new Error('rule carries no queryTransform');
  return transform;
}

/** Reference implementation of DNR queryTransform semantics (remove listed
 *  params, then add-or-replace), used to assert what the browser would compute
 *  for a given URL — including the fixed-point property the rule's loop
 *  safety rests on (a transform whose output equals its input is a skipped
 *  redirect, per Chrome behaviour and Firefox's documented no-op). */
function applyQueryTransform(url: string, transform: QueryTransform): string {
  const next = new URL(url);
  for (const name of transform.removeParams) next.searchParams.delete(name);
  for (const { key, value } of transform.addOrReplaceParams) next.searchParams.set(key, value);
  return next.toString();
}

/** A realistic omnibox entry URL: Chrome mints `gs_lcrp`/`aqs`/`sourceid`/
 *  `ie`/`oq` before any extension code can run, and no entry surface emits
 *  `hl`/`lr` (docs/google-search-url-params.md, finding #2). */
const OMNIBOX_URL =
  'https://www.google.com/search?q=%D1%80%D0%B5%D0%BB%D0%B5&oq=rele&gs_lcrp=EgZjaHJvbWU&aqs=chrome..69i57&sourceid=chrome&ie=UTF-8';

/** Priority the Google-rule tests build against. */
const PRIORITY: [LanguageCode, ...LanguageCode[]] = ['uk', 'en'];

/** The rule's regexFilter, compiled as a JS RegExp. The e2e spec exercises
 *  the filter through Chrome's real matcher; the tests using this pin the
 *  regex semantics themselves — RE2 accepts this pattern's grammar (no
 *  lookaround), so a JS RegExp evaluates it identically. */
function ruleRegex(): RegExp {
  const { regexFilter } = buildGoogleSearchRedirectRule(PRIORITY).condition;
  if (regexFilter == null) throw new Error('rule carries no regexFilter');
  return new RegExp(regexFilter);
}

describe('buildGoogleSearchRedirectRule', () => {
  it('emits a main_frame redirect rule with id 2, host-gated to the google.* domain list', () => {
    const rule = buildGoogleSearchRedirectRule(PRIORITY);
    expect(rule.id).toBe(2);
    expect(rule.action.type).toBe('redirect');
    expect(rule.condition.resourceTypes).toEqual(['main_frame']);
    // Spot-check the derived domain list (full parity with isGoogleHost is
    // pinned in @movar/host-match's own tests and sites/coverage.test.ts).
    expect(rule.condition.requestDomains).toContain('google.com');
    expect(rule.condition.requestDomains).toContain('google.com.ua');
    expect(rule.condition.requestDomains).toContain('google.co.uk');
    expect('excludedRequestDomains' in rule.condition).toBe(false);
  });

  it('writes hl from the top preference and a pipe-joined lr from the full priority', () => {
    const transform = queryTransformOf(buildGoogleSearchRedirectRule(PRIORITY));
    expect(transform.addOrReplaceParams).toEqual([
      { key: 'hl', value: 'uk' },
      { key: 'lr', value: 'lang_uk|lang_en' },
    ]);
  });

  it('removes the strip tier, the scrub tier, and the enumerated gs_* family (deduped)', () => {
    const transform = queryTransformOf(buildGoogleSearchRedirectRule(PRIORITY));
    // Order-free set compare; gs_lcrp sits in BOTH stripParams and the gs_*
    // family enumeration and must appear once.
    expect(transform.removeParams.toSorted()).toEqual([
      'aqs',
      'gs_l',
      'gs_lcrp',
      'gs_lp',
      'gs_ssp',
      'rlz',
      'sei',
    ]);
    const dupes = transform.removeParams.filter((p, i, all) => all.indexOf(p) !== i);
    expect(dupes).toEqual([]);
  });

  it('lists user-provided excluded domains (allowlist/snooze) when present', () => {
    const rule = buildGoogleSearchRedirectRule(PRIORITY, ['google.de']);
    expect(rule.condition.excludedRequestDomains).toEqual(['google.de']);
  });

  describe('condition regexFilter (derived from onlyOnPath + onlyWhenParam)', () => {
    it.each([
      OMNIBOX_URL,
      'https://www.google.com/search?q=test',
      'https://google.com.ua/search?tbm=isch&q=%D1%8F%D0%B1%D0%BB%D1%83%D0%BA%D0%BE',
      'http://google.de/search?q=x',
    ])('matches the SERP URL %s', (url) => {
      expect(ruleRegex().test(url)).toBe(true);
    });

    it.each([
      // Non-/search paths stay untouched — /maps interprets lr differently.
      'https://www.google.com/maps?q=kyiv',
      'https://www.google.com/imghp?q=x',
      // Homepage / q-less surfaces.
      'https://www.google.com/',
      'https://www.google.com/search?tbm=isch',
      // `oq` must not satisfy the `q` gate.
      'https://www.google.com/search?oq=test',
      // Sibling products on subdomains (requestDomains alone would match them):
      // News serves its own /search?q= and 302s a rewritten hl back.
      'https://news.google.com/search?q=test&hl=en-US&gl=US&ceid=US:en',
      'https://support.google.com/search?q=test',
    ])('does not match %s', (url) => {
      expect(ruleRegex().test(url)).toBe(false);
    });
  });

  describe('transform semantics', () => {
    it('rewrites an omnibox entry URL: language params on, session tokens off', () => {
      const transform = queryTransformOf(buildGoogleSearchRedirectRule(PRIORITY));
      const out = new URL(applyQueryTransform(OMNIBOX_URL, transform));
      expect(out.searchParams.get('hl')).toBe('uk');
      expect(out.searchParams.get('lr')).toBe('lang_uk|lang_en');
      expect(out.searchParams.get('gs_lcrp')).toBeNull();
      expect(out.searchParams.get('aqs')).toBeNull();
      // User-facing params survive.
      expect(out.searchParams.get('q')).toBe('реле');
      expect(out.searchParams.get('oq')).toBe('rele');
      expect(out.searchParams.get('sourceid')).toBe('chrome');
    });

    it('is a fixed point after one application (the loop-safety invariant)', () => {
      const transform = queryTransformOf(buildGoogleSearchRedirectRule(PRIORITY));
      const once = applyQueryTransform(OMNIBOX_URL, transform);
      // Re-evaluating the rule against its own redirect output must compute
      // an identical URL — that is what makes the browser skip the redirect
      // instead of looping.
      expect(applyQueryTransform(once, transform)).toBe(once);
    });

    it('no-ops byte-for-byte on an already-clean SERP-internal URL (pagination stays put)', () => {
      const transform = queryTransformOf(buildGoogleSearchRedirectRule(PRIORITY));
      const internal =
        'https://www.google.com/search?q=test&hl=uk&lr=lang_uk%7Clang_en&start=10&udm=14';
      expect(applyQueryTransform(internal, transform)).toBe(internal);
    });

    it('computes the same URL the content-script searchParams fallback navigates to', () => {
      // THE drift guard: if the two layers ever compute different URLs, the
      // fallback would re-navigate a page the DNR layer already rewrote,
      // reintroducing the double load the DNR layer exists to remove.
      const transform = queryTransformOf(buildGoogleSearchRedirectRule(PRIORITY));
      const dnrResult = applyQueryTransform(OMNIBOX_URL, transform);

      let navigatedTo: string | null = null;
      applyStrategy(googleRule.strategy, PRIORITY, {
        getUrl: () => new URL(OMNIBOX_URL),
        navigate: (url) => {
          navigatedTo = url;
        },
      });
      expect(navigatedTo).toBe(dnrResult);
    });
  });
});

/** The defer rule's regexFilter as a JS RegExp — case-insensitive, like
 *  Chrome's default `isUrlFilterCaseSensitive: false`. */
function deferRegex(): RegExp {
  return new RegExp(buildGoogleSearchDeferRule().condition.regexFilter ?? '', 'i');
}

describe('buildGoogleSearchDeferRule', () => {
  // Reported live: another extension forcing `lr=(-lang_ru)` and rule 2
  // forcing `lr=lang_uk|lang_en` redirected each other until Chrome failed
  // with ERR_TOO_MANY_REDIRECTS. Rule 3 stands rule 2 down on such URLs.
  it('is an allow rule that outranks the redirect (id 3, higher priority, same hosts)', () => {
    const rule = buildGoogleSearchDeferRule();
    const redirect = buildGoogleSearchRedirectRule(PRIORITY);
    expect(rule.id).toBe(3);
    expect(rule.action).toEqual({ type: 'allow' });
    expect(rule.priority).toBeGreaterThan(redirect.priority ?? 1);
    expect(rule.condition.resourceTypes).toEqual(redirect.condition.resourceTypes);
    expect(rule.condition.requestDomains).toEqual(redirect.condition.requestDomains);
  });

  it.each([
    // The reported URL verbatim (Chrome custom search engine / other extension).
    'https://www.google.com/search?q=%D0%BF%D0%BE%D0%B3%D0%BE%D0%B4%D0%B0+%D0%BA%D0%B8%D1%97%D0%B2&oq=&sourceid=chrome&source=chrome.rb&ie=UTF-8&hl=uk&lr=(-lang_ru)',
    'https://www.google.com/search?lr=%28-lang_ru%29&q=x',
    'https://google.com.ua/search?q=x&lr=-lang_ru',
    'https://www.google.com/search?q=x&lr=lang_uk%7C(-lang_ru)',
    'https://www.google.com/search?q=x&lr=%2Dlang_ru',
  ])('defers on %s', (url) => {
    expect(deferRegex().test(url)).toBe(true);
  });

  it.each([
    // Entry URLs and Movar's own output must keep rule 2 in charge.
    OMNIBOX_URL,
    'https://www.google.com/search?q=x&hl=uk&lr=lang_uk%7Clang_en',
    // A POSITIVE Russian filter is exactly what Movar exists to override.
    'https://www.google.com/search?q=x&lr=lang_ru',
    // `-lang_ru` outside `lr` (the query text) is not a filter.
    'https://www.google.com/search?q=-lang_ru&lr=lang_uk',
    'https://news.google.com/search?q=x&lr=(-lang_ru)',
  ])('does not defer on %s', (url) => {
    expect(deferRegex().test(url)).toBe(false);
  });

  it('defers exactly where the content-script fallback stands down (layer parity)', () => {
    for (const url of [
      'https://www.google.com/search?q=x&hl=uk&lr=(-lang_ru)',
      'https://www.google.com/search?q=x&lr=lang_ru',
      OMNIBOX_URL,
    ]) {
      let navigated = false;
      applyStrategy(googleRule.strategy, PRIORITY, {
        getUrl: () => new URL(url),
        navigate: () => {
          navigated = true;
        },
      });
      // Content script stands down ⇔ the DNR allow rule matches.
      expect(deferRegex().test(url)).toBe(!navigated);
    }
  });
});

describe('syncGoogleSearchRedirectRule', () => {
  const GOOGLE_RULE_ID = 2;
  const DEFER_RULE_ID = 3;
  /** Rules 2 and 3 are always written and removed together. */
  const GOOGLE_RULE_IDS = [GOOGLE_RULE_ID, DEFER_RULE_ID];

  beforeEach(() => {
    fakeBrowser.reset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it('installs the redirect rule for the active, enabled, non-empty case', async () => {
    const update = spyUpdate();
    await syncGoogleSearchRedirectRule({ ...defaultSettings, priority: ['uk', 'en'] }, true, []);

    expect(update).toHaveBeenCalledTimes(1);
    const arg = update.mock.calls[0]![0] as Parameters<
      typeof browser.declarativeNetRequest.updateDynamicRules
    >[0];
    expect(arg.removeRuleIds).toEqual(GOOGLE_RULE_IDS);
    // The installed rules are exactly the builders' output for these settings.
    expect(arg.addRules).toEqual([
      buildGoogleSearchRedirectRule(['uk', 'en']),
      buildGoogleSearchDeferRule(),
    ]);
  });

  it('excludes exactly the hosts it is given', async () => {
    const update = spyUpdate();
    await syncGoogleSearchRedirectRule(
      { ...defaultSettings, priority: ['uk'], allowlist: ['unlisted.test'] },
      true,
      ['google.de', 'google.fr'],
    );
    const rule = (update.mock.calls[0]![0].addRules ?? [])[0]!;
    expect(rule.condition.excludedRequestDomains).toEqual(['google.de', 'google.fr']);
  });

  it.each([
    ['inactive (paused)', { ...defaultSettings, priority: ['uk'] as LanguageCode[] }, false],
    ['disabled', { ...defaultSettings, enabled: false, priority: ['uk'] as LanguageCode[] }, true],
    ['empty priority', { ...defaultSettings, priority: [] as LanguageCode[] }, true],
  ])('removes the rule (no addRules) when %s', async (_label, settings, active) => {
    const update = spyUpdate();
    await syncGoogleSearchRedirectRule(settings, active, []);
    const arg = update.mock.calls[0]![0];
    expect(arg.removeRuleIds).toEqual(GOOGLE_RULE_IDS);
    expect('addRules' in arg).toBe(false);
  });

  it('removes rather than installs on Safari (queryTransform not trusted there)', async () => {
    vi.stubEnv('BROWSER', 'safari');
    const update = spyUpdate();
    await syncGoogleSearchRedirectRule({ ...defaultSettings, priority: ['uk'] }, true, []);
    const arg = update.mock.calls[0]![0];
    expect(arg.removeRuleIds).toEqual(GOOGLE_RULE_IDS);
    expect('addRules' in arg).toBe(false);
  });

  it('degrades to the content-script fallback when the platform rejects the rule shape', async () => {
    // A DNR implementation without redirect/queryTransform support rejects
    // updateDynamicRules. The sync must swallow that (the content-script
    // rewrite still covers the host) and sweep any stale rule copy.
    const update = spyUpdate();
    update.mockRejectedValueOnce(new Error('rule with id 2 is invalid'));
    await expect(
      syncGoogleSearchRedirectRule({ ...defaultSettings, priority: ['uk'] }, true, []),
    ).resolves.toBeUndefined();
    // First call carried the rejected install; the follow-up sweeps rule 2.
    expect(update).toHaveBeenCalledTimes(2);
    expect(update.mock.calls[1]![0]).toEqual({ removeRuleIds: GOOGLE_RULE_IDS });
  });

  it('does not throw even when the cleanup removal is rejected too', async () => {
    vi.spyOn(browser.declarativeNetRequest, 'updateDynamicRules').mockRejectedValue(
      new Error('declarativeNetRequest unavailable'),
    );
    await expect(
      syncGoogleSearchRedirectRule({ ...defaultSettings, priority: ['uk'] }, true, []),
    ).resolves.toBeUndefined();
  });

  it('coexists with the Accept-Language rule — distinct ids, no clash', async () => {
    const update = spyUpdate();
    await syncAcceptLanguageRule({ ...defaultSettings, priority: ['uk'] }, true, []);
    await syncGoogleSearchRedirectRule({ ...defaultSettings, priority: ['uk'] }, true, []);
    const rules = rulesAfter(update) as { id: number }[];
    expect(rules.map((r) => r.id).toSorted((a, b) => a - b)).toEqual([1, ...GOOGLE_RULE_IDS]);
  });

  it('does not re-install rule 2 while an empty-SERP retry suspension is active (#301)', async () => {
    // The retry suspended rule 2; the flag persists in session storage so it
    // survives the very service-worker restart a message-triggered wake implies.
    const update = spyUpdate();
    await suspendGoogleSearchRedirectRule();
    update.mockClear();

    // A slept SW that wakes mid-retry re-runs resync → syncGoogleSearchRedirectRule
    // for the fully-active case. It must NOT re-add rule 2: doing so re-applies
    // `lr` pre-request and bounces the retry back to the pinned zero-result URL.
    await syncGoogleSearchRedirectRule({ ...defaultSettings, priority: ['uk', 'en'] }, true, []);

    // The only write allowed is the idempotent ensure-absent sweep, never an
    // install. (Pre-#301 this call re-added rule 2 — addRules present — so this
    // assertion fails against the unfixed code.)
    expect(update).toHaveBeenCalledTimes(1);
    const arg = update.mock.calls[0]![0];
    expect(arg.removeRuleIds).toEqual(GOOGLE_RULE_IDS);
    expect('addRules' in arg).toBe(false);
  });

  it('re-installs rule 2 once the suspension is cleared (restore path)', async () => {
    const update = spyUpdate();
    await suspendGoogleSearchRedirectRule();
    // The restore alarm clears the suspension immediately before re-syncing.
    await clearGoogleRedirectSuspension();
    update.mockClear();

    await syncGoogleSearchRedirectRule({ ...defaultSettings, priority: ['uk', 'en'] }, true, []);

    expect(update).toHaveBeenCalledTimes(1);
    expect(update.mock.calls[0]![0].addRules).toEqual([
      buildGoogleSearchRedirectRule(['uk', 'en']),
      buildGoogleSearchDeferRule(),
    ]);
  });

  it('fails open — an unreadable suspension flag installs the rule rather than stranding it', async () => {
    // The suspend-flag read fails open (like ruleAlreadySynced): a platform whose
    // storage.session throws must degrade to the pre-#301 behaviour — install the
    // rule — never leave it suspended on a read it couldn't complete.
    vi.spyOn(browser.storage.session, 'get').mockRejectedValue(
      new Error('session storage unavailable'),
    );
    const update = spyUpdate();
    await syncGoogleSearchRedirectRule({ ...defaultSettings, priority: ['uk', 'en'] }, true, []);

    expect(update.mock.calls[0]![0].addRules).toEqual([
      buildGoogleSearchRedirectRule(['uk', 'en']),
      buildGoogleSearchDeferRule(),
    ]);
  });
});

describe('suspendGoogleSearchRedirectRule', () => {
  beforeEach(() => {
    fakeBrowser.reset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('removes only rule 2 (the Google /search redirect rule), no addRules', async () => {
    const update = spyUpdate();
    await suspendGoogleSearchRedirectRule();

    expect(update).toHaveBeenCalledTimes(1);
    expect(update.mock.calls[0]![0]).toEqual({ removeRuleIds: [2] });
  });

  it('persists the suspension in session storage (survives a service-worker restart)', async () => {
    spyUpdate();
    const hold = await suspendGoogleSearchRedirectRule();

    // Session, not local: a wake mid-retry must still see it (in-memory would be
    // gone), but a browser restart clears it so onStartup re-installs cleanly.
    const stored = await browser.storage.session.get('movar:googleRedirectSuspended');
    expect(stored['movar:googleRedirectSuspended']).toEqual([hold]);

    // clearGoogleRedirectSuspension (the restore path) removes it again.
    await clearGoogleRedirectSuspension();
    const cleared = await browser.storage.session.get('movar:googleRedirectSuspended');
    expect(cleared['movar:googleRedirectSuspended']).toBeUndefined();
  });

  it('ends only when the last hold is released', async () => {
    spyUpdate();
    const first = await suspendGoogleSearchRedirectRule();
    const second = await suspendGoogleSearchRedirectRule();

    expect(await releaseGoogleSearchRedirectRule(first)).toBe(false);
    // Released twice, or already ended by the alarm: not the end of the other.
    expect(await releaseGoogleSearchRedirectRule(first)).toBe(false);
    expect(await releaseGoogleSearchRedirectRule(second)).toBe(true);

    const stored = await browser.storage.session.get('movar:googleRedirectSuspended');
    expect(stored['movar:googleRedirectSuspended']).toBeUndefined();
  });
});

describe('redundant-write skip (idempotent resync)', () => {
  // resync() re-runs both syncs on every service-worker wake, and every
  // updateDynamicRules call rewrites the browser's on-disk dynamic-rules
  // store even when nothing changed — on Safari ≤ 26.4 that store can crash
  // the whole browser at launch (WebKit bug 305585), so a redundant write is
  // exposure, not just waste. When getDynamicRules already reports exactly
  // the state a sync would produce, the sync must not call
  // updateDynamicRules at all; on any doubt (mismatch, extra keys, failed
  // read) it must fall back to the unconditional write the suites above pin.

  beforeEach(() => {
    fakeBrowser.reset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  describe('syncAcceptLanguageRule', () => {
    it('skips the write when the installed rule deep-equals the desired one', async () => {
      const update = spyUpdate();
      const installed = await captureAcceptLanguageRule(update, ['uk', 'en']);

      const read = spyGetDynamicRules().mockResolvedValue([installed]);
      await syncAcceptLanguageRule({ ...defaultSettings, priority: ['uk', 'en'] }, true, []);
      expect(read).toHaveBeenCalledTimes(1);
      expect(update).not.toHaveBeenCalled();
    });

    it('skips the removal when the rule is already absent (inactive stays absent)', async () => {
      const update = spyUpdate();
      // Only the OTHER rule is installed — the check is scoped to rule id 1,
      // not "any dynamic rules exist".
      spyGetDynamicRules().mockResolvedValue([buildGoogleSearchRedirectRule(PRIORITY)]);
      await syncAcceptLanguageRule({ ...defaultSettings, priority: ['uk', 'en'] }, false, []);
      expect(update).not.toHaveBeenCalled();
    });

    it('still writes when the installed rule is stale (priority changed)', async () => {
      const update = spyUpdate();
      const installed = await captureAcceptLanguageRule(update, ['uk', 'en']);

      spyGetDynamicRules().mockResolvedValue([installed]);
      await syncAcceptLanguageRule({ ...defaultSettings, priority: ['en'] }, true, []);
      expect(update).toHaveBeenCalledTimes(1);
      const arg = update.mock.calls[0]![0];
      expect(arg.removeRuleIds).toEqual([1]);
      expect(arg.addRules).toHaveLength(1);
    });

    it('still removes when a stale rule is installed and the sync goes inactive', async () => {
      const update = spyUpdate();
      const installed = await captureAcceptLanguageRule(update, ['uk', 'en']);

      spyGetDynamicRules().mockResolvedValue([installed]);
      await syncAcceptLanguageRule({ ...defaultSettings, priority: ['uk', 'en'] }, false, []);
      expect(update).toHaveBeenCalledTimes(1);
      expect(update.mock.calls[0]![0]).toEqual({ removeRuleIds: [1] });
    });

    it('still writes when the installed rule carries keys we would not write (strict compare)', async () => {
      // A platform that fills in normalized defaults must never be "equal":
      // a false positive would skip a needed write, a false negative merely
      // re-issues the write this module always performed.
      const update = spyUpdate();
      const installed = await captureAcceptLanguageRule(update, ['uk', 'en']);

      spyGetDynamicRules().mockResolvedValue([
        { ...(installed as Record<string, unknown>), isUrlFilterCaseSensitive: false },
      ]);
      await syncAcceptLanguageRule({ ...defaultSettings, priority: ['uk', 'en'] }, true, []);
      expect(update).toHaveBeenCalledTimes(1);
    });

    it('falls back to the unconditional write when the rules read fails', async () => {
      const update = spyUpdate();
      spyGetDynamicRules().mockRejectedValue(new Error('declarativeNetRequest unavailable'));
      await syncAcceptLanguageRule({ ...defaultSettings, priority: ['uk', 'en'] }, true, []);
      expect(update).toHaveBeenCalledTimes(1);
    });
  });

  describe('syncGoogleSearchRedirectRule', () => {
    it('skips the write when the installed rule deep-equals the builder output', async () => {
      const update = spyUpdate();
      spyGetDynamicRules().mockResolvedValue([
        structuredClone(buildGoogleSearchRedirectRule(PRIORITY)),
        structuredClone(buildGoogleSearchDeferRule()),
      ]);
      await syncGoogleSearchRedirectRule({ ...defaultSettings, priority: [...PRIORITY] }, true, []);
      expect(update).not.toHaveBeenCalled();
    });

    it('skips the removal on Safari when the rule is already absent (the exposure case)', async () => {
      // The headline scenario for the skip: Safari always wants rule 2 absent
      // (queryTransform not trusted there), and before the skip every single
      // SW wake still rewrote WebKit's rules store just to keep it absent.
      vi.stubEnv('BROWSER', 'safari');
      const update = spyUpdate();
      spyGetDynamicRules().mockResolvedValue([]);
      await syncGoogleSearchRedirectRule({ ...defaultSettings, priority: [...PRIORITY] }, true, []);
      expect(update).not.toHaveBeenCalled();
    });

    it('skips the removal when inactive and already absent — rule 1 still listed', async () => {
      const update = spyUpdate();
      spyGetDynamicRules().mockResolvedValue([{ id: 1 }]);
      await syncGoogleSearchRedirectRule(
        { ...defaultSettings, priority: [...PRIORITY] },
        false,
        [],
      );
      expect(update).not.toHaveBeenCalled();
    });

    it('still writes when the installed rule was built for different exclusions', async () => {
      const update = spyUpdate();
      spyGetDynamicRules().mockResolvedValue([
        buildGoogleSearchRedirectRule(PRIORITY, ['google.de']),
        buildGoogleSearchDeferRule(),
      ]);
      await syncGoogleSearchRedirectRule({ ...defaultSettings, priority: [...PRIORITY] }, true, []);
      expect(update).toHaveBeenCalledTimes(1);
      expect(update.mock.calls[0]![0].addRules).toEqual([
        buildGoogleSearchRedirectRule(PRIORITY),
        buildGoogleSearchDeferRule(),
      ]);
    });

    it('still writes when only the defer rule is missing (an install from an older build)', async () => {
      const update = spyUpdate();
      spyGetDynamicRules().mockResolvedValue([buildGoogleSearchRedirectRule(PRIORITY)]);
      await syncGoogleSearchRedirectRule({ ...defaultSettings, priority: [...PRIORITY] }, true, []);
      expect(update).toHaveBeenCalledTimes(1);
    });
  });
});
