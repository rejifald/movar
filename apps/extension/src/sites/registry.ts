/**
 * Eager site registry. Collects every per-site adapter and answers the two
 * questions the content script asks at `document_start`: which redirect rule
 * applies to this host ({@link getRuleForHost}), and which lazy page-content
 * model chunk — if any — this host needs ({@link resolveModelChunk}).
 *
 * This stays eager (and tiny) on purpose: the matchers must run before anything
 * is loaded, and the redirect rule fires even when content-modification is off.
 * Only the per-site extractor chunk it points at is loaded on demand.
 *
 * Adding a site rule? See ./CONTRIBUTING-A-SITE.md for the worked example and
 * the wiring steps (adapter → this `rules` array → a sample host in
 * ./registry.invariants.test.ts → a behavioural test).
 */
import type { LocaleParamRule, ModelChunk, SiteModel, SiteRule } from './types';
import { electricaRule } from './electrica-shop';
import { googleLocaleParamRule, googleModel, googleRule } from './google';
import { bingRule } from './bing';
import { duckduckgoRule } from './duckduckgo';
import { youtubeLocaleParamRule, youtubeModel, youtubeRule } from './youtube';
import { xModel } from './x';

// Order preserved from the original rules database; getRuleForHost sorts by
// match length, so this only fixes the stable order among equal-length matches.
export const rules: readonly SiteRule[] = [
  electricaRule,
  googleRule,
  bingRule,
  duckduckgoRule,
  youtubeRule,
];

const models: readonly SiteModel[] = [googleModel, youtubeModel, xModel];

/** Find the most specific rule for `host`. A rule matches when its `matchHost`
 *  predicate accepts the host, or — with no predicate — when `match` equals the
 *  host or is a dot-anchored suffix of it. Ties break on `match` length so a
 *  specific suffix rule still beats a broad predicate. */
export function getRuleForHost(host: string): SiteRule | undefined {
  return rules
    .filter((r) =>
      r.matchHost ? r.matchHost(host) : host === r.match || host.endsWith(`.${r.match}`),
    )
    .toSorted((a, b) => b.match.length - a.match.length)[0];
}

const localeParamRules: readonly LocaleParamRule[] = [
  googleLocaleParamRule,
  youtubeLocaleParamRule,
];

/** The query param that carries an explicit locale request on `host` (`hl` on
 *  Google products and YouTube), or null. See {@link LocaleParamRule}. */
export function getLocaleParamForHost(host: string): string | null {
  return localeParamRules.find((r) => r.matchHost(host))?.param ?? null;
}

/** The site model this host needs, if any. */
export function findSiteModel(host: string): SiteModel | undefined {
  return models.find((m) => m.matches(host));
}

/** The lazy page-content model chunk this host needs, or null when no site
 *  extractor matches. */
export function resolveModelChunk(host: string): ModelChunk | null {
  return findSiteModel(host)?.chunk ?? null;
}
