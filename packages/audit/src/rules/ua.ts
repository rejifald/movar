/**
 * **Family F — the `ua` jurisdiction pack.** Grounded in Ukraine's Law
 * 2704-VIII, *On ensuring the functioning of Ukrainian as the state
 * language*, Art. 27 §6: a business selling goods or services in Ukraine
 * must have a state-language version that loads by default and is no
 * lesser in volume and content than its other-language versions.
 *
 * > **Requires legal review before shipping.** The article number, its
 * > effective date, its enforcement scope, and the exact wording used in a
 * > report that may reach a regulator are open questions (see
 * > docs/movar-audit.md and docs/movar-audit-rules.md, both §"Open"/"Open
 * > questions"). Nothing in this file should be quoted to a site owner or a
 * > regulator as a legal conclusion.
 *
 * Every rule here is a jurisdiction-pack rule and therefore carries
 * {@link UA_CITATION} — one exported constant, stamped by the kernel onto
 * every finding these rules emit (see `rule.ts`'s `PackRule`).
 *
 * **The pack applies only where the site itself declares the Ukrainian
 * market** — a `.ua` TLD, UAH pricing, an ЄДРПОУ code, a Ukrainian
 * legal-entity block, a `uk-UA` hreflang alternate, or a Ukrainian postal
 * address (see {@link determineMarket}). An undeterminable market makes
 * every other rule in this file `not-applicable`, never `fail` — that is
 * the safety property this pack exists to preserve, and it is exercised
 * hard in `ua.market.test.ts`. `ua/market-determination` does not gate on itself:
 * it is `info`-graded and always reports which signals fired (or that none
 * did), so the applicability decision is auditable by the site it names.
 *
 * **The pack reports found / not-found violation evidence. It never
 * renders a legal verdict.** Every summary says what was observed and what
 * the cited article requires — never "this site is illegal" or "you are in
 * violation".
 *
 * `ua/state-language-absent` is the one rule here the neutral core
 * structurally cannot produce: it fires only when BOTH halves hold — no
 * Ukrainian version declared anywhere, and none served by default — which
 * is what makes it safe despite the declared-only discipline the rest of
 * the catalogue holds. It never infers a hidden translation and never
 * probes a guessed URL like `/uk/`.
 *
 * **"By default" is a claim about a request, not about a page.** A run asks one
 * URL several times and keeps every answer as a page, so both of those rules
 * and `ua/state-language-not-default-by-ip` judge only responses to a request
 * that stated no preference and carried no cookies (`../response-reading`), and
 * only at a URL the run was asked to audit: following a declared link to `/en/`
 * states no preference and rightly gives English. Accusing a page the site
 * served because it was asked for English, by header or by link, is the false
 * statutory accusation this pack exists to refuse.
 *
 * `ua/state-language-not-default` is the pack's one hybrid rule: it prefers
 * the response's own `<html lang>` and falls back to the classifier only
 * when that is absent, recording `via: 'classified'` with a denominator
 * when it does. The kernel strips its failing power automatically in that
 * case.
 *
 * `ua/state-language-version-lesser` has nothing to do with the
 * classifier — it compares per-language counts and per-page content volume
 * across hreflang pairs. The two sides of that count are bounded in opposite
 * directions and so are counted differently: other languages by **version**,
 * because `/` copied from `/en/` is one version enumerated at two paths;
 * Ukrainian by **collected page, end to end** — pages serving it and pages
 * naming an uncollected Ukrainian counterpart alike, never merged. Merging
 * either Ukrainian term would manufacture deficits rather than prevent them —
 * see the note above that rule. What the collector enumerated is a fact about the crawl; only what
 * the site declares may carry the citation. Its volume-delta threshold
 * ({@link UA_VERSION_VOLUME_DELTA_THRESHOLD}) is a calibration-pending
 * default, not a statutory number. Its volume half compares **sampled**
 * text, so it refuses the comparison outright when either side's sample
 * was truncated by the collector's node cap (`textSampling.cappedAt`) and
 * reports the pair as unmeasured — above that cap every page measures the
 * same, and a parity or a deficit read off two truncated sums is a fact
 * about the collector, not about the site being cited.
 *
 * @see ../../../../docs/movar-audit-rules.md — section F
 * @see ../../../../docs/movar-audit.md — §1, why statute lives in packs
 */

import { declaredLanguageOf } from '../bcp47';
import type { Capability } from '../capability';
import { STATIC_ONLY, SITE_ONLY } from '../capability';
import type {
  DocumentEvidence,
  NodePath,
  PageEvidence,
  ProbeEvidence,
  TextNodeSample,
  Vantage,
} from '../evidence';
import type { Citation, EvidenceRef, FindingDraft } from '../finding';
import { nodeRef, pageRef, subjectOf } from '../finding';
import { alternateLanguage } from '../inventory';
import type { DeclaredReading } from '../response-reading';
import {
  auditedProbes,
  declaredByVantage,
  declaredPageLanguage,
  findingForEvery,
  isDefaultRequest,
  pagesBehindLink,
  pagesReachedBehindLink,
  readResponses,
  servedLanguage,
  servingConditions,
} from '../response-reading';
import type { PackRule, RuleContext, RuleFamily } from '../rule';
import { cutListReason, listWasCut } from '../list-cut';
import { declaredLocator, locatorOf, locatorText, resolveTargetPage } from '../locator';
import { quoted, quotedList, quotedUrl, quotedUrlList } from '../quote';
import { findings, notApplicable, pass } from '../rule';
import { normalizeLanguageCode } from '@movar/lang-detect';

// --- shared literals ---------------------------------------------------------

const HTTP_ONLY: readonly Capability[] = ['http'];
const MULTI_VANTAGE_ONLY: readonly Capability[] = ['multi-vantage'];

const DECLARED = 'declared' as const;
const PAGE_SCOPE = 'page' as const;
const SITE_SCOPE = 'site' as const;
const FAIL = 'fail' as const;
const WARN = 'warn' as const;
const INFO = 'info' as const;

/** Movar's canonical code for Ukrainian, reused for both plain string and `LanguageCode` positions. */
const UK = 'uk' as const;

/**
 * The one citation every rule in this file carries. Stamped by the kernel
 * onto every finding (`grading.ts`'s `ruleCitation`), so it is defined once
 * here rather than six times.
 */
export const UA_CITATION: Citation = {
  source: 'Law 2704-VIII',
  article: 'Art. 27 §6',
  url: 'https://zakon.rada.gov.ua/laws/show/2704-19',
};

/**
 * The fraction by which a Ukrainian-language page's sampled content volume
 * may trail its hreflang counterpart before `ua/state-language-version-lesser`
 * fires. **Calibration-pending.** Art. 27 §6 reads "no lesser," which taken
 * literally is any deficit at all; 20% is a deliberately generous first cut
 * chosen to absorb ordinary CMS/template noise (a shorter nav label, a
 * missing meta description, sampling variance) without accusing a
 * good-faith translation of a statutory violation over a trivial gap.
 * Revisit once the pack has run against real sites.
 */
export const UA_VERSION_VOLUME_DELTA_THRESHOLD = 0.2;

const UA_DEFAULT_LOADING_CLAUSE =
  'Art. 27 §6 requires a Ukrainian-language version that loads by default';
const UA_VOLUME_PARITY_CLAUSE =
  'Art. 27 §6 requires the Ukrainian-language version to be no lesser in volume and content than other-language versions';
const UA_SERVICE_OBLIGATION_CLAUSE =
  'this is the state-language service question Art. 27 §6 governs';

const MARKET_NOT_DETERMINED =
  'the site declares no Ukrainian-market signal (.ua TLD, UAH pricing, ЄДРПОУ code, ' +
  'Ukrainian legal-entity block, uk-UA hreflang, Ukrainian postal address) — see ua/market-determination';
const NO_UK_DECLARED =
  'no Ukrainian version is declared anywhere on this page — ua/state-language-absent owns that case';
const NO_DEFAULT_LANGUAGE_DETERMINABLE =
  'the page carries no <html lang> and no sampled text could be classified into a default language';
const NOT_A_DEFAULT_RESPONSE =
  'every request answered with this page stated a language preference or carried cookies, so it is ' +
  'not evidence of what loads by default';
const ONLY_BEHIND_A_LINK =
  'this run got this page without stating a preference only by following a declared link, so it is ' +
  'not evidence of what loads by default at the URL under audit';
const UNKNOWN_CONDITIONS =
  'no request this run can adjudicate was answered with this page, so whether it loads by default ' +
  'is not known';
const PAGE_NOT_UK_SERVING =
  'the page itself does not declare Ukrainian (<html lang> is not uk) — nothing to compare its interface chrome against';
const NO_CHROME_TEXT_SAMPLED = 'no navigation, header, or footer text was sampled on this page';
const NO_COMPARABLE_VANTAGE =
  'no URL under audit gave more than one vantage a default response that declares its language';

const MIN_COMPARABLE_VANTAGES = 2;
const PERCENT_SCALE = 100;
const SIGNAL_DETAIL_MAX_LENGTH = 60;

// --- generic small helpers ---------------------------------------------------

function probesForPage(probes: readonly ProbeEvidence[], pageId: string): readonly ProbeEvidence[] {
  return probes.filter((probe) => probe.pageId === pageId);
}

function probeRefs(probes: readonly ProbeEvidence[]): readonly EvidenceRef[] {
  return probes.map((probe) => ({ kind: 'probe', probeId: probe.id }));
}

/**
 * The FAIL draft `ua/state-language-absent` and the declared-tag branch of
 * `ua/state-language-not-default` both build once a page turns out not to
 * serve Ukrainian by default; only the summary differs.
 */
function notDefaultUkrainianFail(
  page: PageEvidence,
  probes: readonly ProbeEvidence[],
  summary: string,
): FindingDraft {
  return {
    grounding: DECLARED,
    verdict: FAIL,
    subject: subjectOf(page),
    evidence: [pageRef(page), ...probeRefs(probesForPage(probes, page.id))],
    summary,
  };
}

/**
 * Does any page in the collected set determine the Ukrainian market? The
 * site-scope guard `ua/state-language-not-default-by-ip` and
 * `ua/state-language-version-lesser` both start from, before either looks at
 * its own site-wide question.
 */
function marketAppliesSitewide(pages: readonly PageEvidence[]): boolean {
  return pages.some((page) => determineMarket(page).length > 0);
}

/**
 * Why a page rule about what loads by default does not apply to this page, or
 * `null` when it does. A run asks one URL several times and may follow its
 * declared links, so a page may be only what the site answers to a request for
 * that language — and a statute about the default accuses nobody on that.
 */
function defaultLoadingInapplicable(ctx: RuleContext<'page'>): string | null {
  if (determineMarket(ctx.page).length === 0) return MARKET_NOT_DETERMINED;
  const conditions = servingConditions(ctx.page, ctx.probes);
  if (conditions === 'unknown') return UNKNOWN_CONDITIONS;
  if (conditions === 'conditional') return NOT_A_DEFAULT_RESPONSE;
  const audited = auditedProbes(ctx.evidence.source, ctx.probes);
  return servingConditions(ctx.page, audited) === 'default' ? null : ONLY_BEHIND_A_LINK;
}

/** One place the page's markup declares a Ukrainian version. */
interface UkrainianDeclaration {
  /** The declared target, verbatim; a picker entry may have none. */
  readonly href: string | null;
  /** What names the entry in a report when its `href` declares no target. */
  readonly label: string;
}

/**
 * Every place this page declares a Ukrainian version — an hreflang alternate, a
 * link target, or a picker option. Deliberately excludes the page's own
 * `<html lang>`: that is what {@link servesUkrainian} answers, and
 * conflating the two would make "declared" trivially true whenever "served"
 * already is.
 */
function ukrainianDeclarations(doc: DocumentEvidence): readonly UkrainianDeclaration[] {
  const alternates = doc.alternates
    .filter((alt) => declaredLanguageOf(alt.hreflang) === UK)
    .map((alt) => ({
      href: alt.href,
      label: `an hreflang="${quoted(alt.hreflang)}" ${alt.source} entry`,
    }));
  const links = doc.links
    .filter((link) => link.hreflang !== undefined && declaredLanguageOf(link.hreflang) === UK)
    .map((link) => ({ href: link.href, label: `the link at ${quoted(link.nodePath)}` }));
  const options = (doc.picker?.options ?? [])
    .filter((option) => normalizeLanguageCode(option.label) === UK)
    .map((option) => ({ href: option.href, label: `the picker entry "${snippet(option.label)}"` }));
  return [...alternates, ...links, ...options];
}

/** The lists {@link ukrainianDeclarations} reads. */
const UKRAINIAN_CARRIERS = ['alternates', 'links', 'pickerOptions'] as const;

/** A declaration as a report names it: its target, or the entry when it has none. */
function declarationName(page: PageEvidence, { href, label }: UkrainianDeclaration): string {
  return href !== null && declaredLocator(page, href) !== null ? href : label;
}

/**
 * The `info` `ua/state-language-absent` publishes when it passes on declarations
 * alone. It states what was credited and not checked, and nothing about the site.
 */
function uncheckedDeclarationInfo(
  page: PageEvidence,
  declarations: readonly UkrainianDeclaration[],
): FindingDraft {
  const names = new Set(declarations.map((declaration) => declarationName(page, declaration)));
  return {
    grounding: DECLARED,
    verdict: INFO,
    subject: subjectOf(page),
    evidence: [pageRef(page)],
    summary:
      'This page declares a Ukrainian version that this run did not collect, so it was not ' +
      `checked. Credited on the declaration alone: ${quotedUrlList(names)}.`,
  };
}

const WORD_SPLIT_PATTERN = /[^\p{L}\p{N}]+/u;
const DIGITS_ONLY = /^\d+$/u;

/** Unicode-aware word tokens: splits on anything that isn't a letter or digit. */
function tokensOf(text: string): readonly string[] {
  return text.split(WORD_SPLIT_PATTERN).filter((token) => token.length > 0);
}

function upperTokensOf(text: string): readonly string[] {
  return tokensOf(text).map((token) => token.toUpperCase());
}

function isDigitsOfLength(token: string, length: number): boolean {
  return token.length === length && DIGITS_ONLY.test(token);
}

/** A short, report-safe excerpt of a text node — never the whole sampled string. */
function snippet(text: string): string {
  return quoted(text.trim(), SIGNAL_DETAIL_MAX_LENGTH);
}

// --- market determination ----------------------------------------------------
//
// Declarations only, per docs/movar-audit-rules.md §F: ".ua TLD, UAH pricing,
// an ЄДРПОУ code, a Ukrainian legal-entity block, uk-UA hreflang, a Ukrainian
// postal address." Every signal here reads the site's own markup/text; none
// of it probes a guessed URL or infers anything the site did not publish.

type MarketSignalKind =
  | 'tld'
  | 'currency'
  | 'edrpou'
  | 'legal-entity'
  | 'hreflang'
  | 'postal-address';

interface MarketSignal {
  readonly kind: MarketSignalKind;
  /** The literal token or fact that fired, for the report's summary. */
  readonly detail: string;
  readonly nodePath?: NodePath;
}

const UA_TLD_SUFFIX = '.ua';

function tldSignal(page: PageEvidence): MarketSignal | null {
  if (page.url === undefined) return null;
  let hostname: string;
  try {
    hostname = new URL(page.url).hostname.toLowerCase();
  } catch {
    return null;
  }
  return hostname.endsWith(UA_TLD_SUFFIX) ? { kind: 'tld', detail: hostname } : null;
}

const UAH_SYMBOL = '₴';
const UAH_WORD_TOKENS: ReadonlySet<string> = new Set(['ГРН', 'UAH']);

function currencySignal(page: PageEvidence): MarketSignal | null {
  for (const node of page.document.textNodes) {
    const hasSymbol = node.text.includes(UAH_SYMBOL);
    const hasWord = upperTokensOf(node.text).some((token) => UAH_WORD_TOKENS.has(token));
    if (hasSymbol || hasWord)
      return { kind: 'currency', detail: snippet(node.text), nodePath: node.nodePath };
  }
  return null;
}

const EDRPOU_LABEL = 'ЄДРПОУ';
const EDRPOU_DIGIT_LENGTH = 8;

/**
 * Looks for the label token "ЄДРПОУ" and an 8-digit code either in the same
 * text node or the next one (a common table/label-value DOM layout).
 */
function edrpouSignal(page: PageEvidence): MarketSignal | null {
  const nodes = page.document.textNodes;
  for (const [index, node] of nodes.entries()) {
    const tokens = upperTokensOf(node.text);
    if (!tokens.includes(EDRPOU_LABEL)) continue;
    const sameNodeCode = tokens.find((token) => isDigitsOfLength(token, EDRPOU_DIGIT_LENGTH));
    if (sameNodeCode !== undefined) {
      return { kind: 'edrpou', detail: sameNodeCode, nodePath: node.nodePath };
    }
    const next = nodes[index + 1];
    const nextCode =
      next === undefined
        ? undefined
        : upperTokensOf(next.text).find((token) => isDigitsOfLength(token, EDRPOU_DIGIT_LENGTH));
    if (nextCode !== undefined)
      return { kind: 'edrpou', detail: nextCode, nodePath: node.nodePath };
  }
  return null;
}

const LEGAL_ENTITY_TOKENS: ReadonlySet<string> = new Set(['ТОВ', 'ТЗОВ', 'ПРАТ', 'ПАТ', 'ФОП']);

function legalEntitySignal(page: PageEvidence): MarketSignal | null {
  for (const node of page.document.textNodes) {
    const hit = upperTokensOf(node.text).some((token) => LEGAL_ENTITY_TOKENS.has(token));
    if (hit) return { kind: 'legal-entity', detail: snippet(node.text), nodePath: node.nodePath };
  }
  return null;
}

const UK_UA_HREFLANG = 'uk-ua';

function hreflangSignal(page: PageEvidence): MarketSignal | null {
  const alternate = page.document.alternates.find(
    (alt) => alt.hreflang.trim().toLowerCase() === UK_UA_HREFLANG,
  );
  if (alternate === undefined) return null;
  return {
    kind: 'hreflang',
    detail: alternate.href,
    ...(alternate.nodePath === undefined ? {} : { nodePath: alternate.nodePath }),
  };
}

const UKRAINE_NAME_TOKENS: ReadonlySet<string> = new Set(['УКРАЇНА', 'UKRAINE']);
const POSTAL_CODE_LENGTH = 5;

function postalAddressSignal(page: PageEvidence): MarketSignal | null {
  for (const node of page.document.textNodes) {
    const tokens = upperTokensOf(node.text);
    const hasCountry = tokens.some((token) => UKRAINE_NAME_TOKENS.has(token));
    const hasPostcode = tokens.some((token) => isDigitsOfLength(token, POSTAL_CODE_LENGTH));
    if (hasCountry && hasPostcode) {
      return { kind: 'postal-address', detail: snippet(node.text), nodePath: node.nodePath };
    }
  }
  return null;
}

const MARKET_SIGNAL_DETECTORS: readonly ((page: PageEvidence) => MarketSignal | null)[] = [
  tldSignal,
  currencySignal,
  edrpouSignal,
  legalEntitySignal,
  hreflangSignal,
  postalAddressSignal,
];

/**
 * Every Ukrainian-market signal this page's own declarations carry. Empty
 * means the market is undeterminable — every gated rule in this file treats
 * that as `not-applicable`, never `fail`.
 */
function determineMarket(page: PageEvidence): readonly MarketSignal[] {
  const found: MarketSignal[] = [];
  for (const detect of MARKET_SIGNAL_DETECTORS) {
    const signal = detect(page);
    if (signal !== null) found.push(signal);
  }
  return found;
}

function hasNodePath(signal: MarketSignal): signal is MarketSignal & { nodePath: NodePath } {
  return signal.nodePath !== undefined;
}

const SIGNAL_LABEL: Readonly<Record<MarketSignalKind, string>> = {
  tld: '.ua top-level domain',
  currency: 'UAH pricing',
  edrpou: 'an ЄДРПОУ code',
  'legal-entity': 'a Ukrainian legal-entity block',
  hreflang: 'a uk-UA hreflang alternate',
  'postal-address': 'a Ukrainian postal address',
};

const ALL_SIGNAL_LABELS = Object.values(SIGNAL_LABEL).join(', ');

function describeSignal(signal: MarketSignal): string {
  return `${SIGNAL_LABEL[signal.kind]} ("${quotedUrl(signal.detail)}")`;
}

function marketDeterminationSummary(signals: readonly MarketSignal[]): string {
  if (signals.length === 0) {
    return `No Ukrainian-market signal was found on this page (checked: ${ALL_SIGNAL_LABELS}) — the ua pack does not apply here.`;
  }
  return `The Ukrainian market was determined for this page from: ${signals.map(describeSignal).join('; ')}.`;
}

const marketDetermination: PackRule<'page'> = {
  id: 'ua/market-determination',
  title: 'How the Ukrainian market was determined, or that it was not',
  capabilities: STATIC_ONLY,
  grounding: DECLARED,
  scope: PAGE_SCOPE,
  citation: UA_CITATION,
  run(ctx) {
    const signals = determineMarket(ctx.page);
    const nodeEvidence = signals
      .filter(hasNodePath)
      .map((signal) => nodeRef(ctx.page, signal.nodePath));
    return findings([
      {
        grounding: DECLARED,
        verdict: INFO,
        subject: subjectOf(ctx.page),
        evidence: [pageRef(ctx.page), ...nodeEvidence],
        summary: marketDeterminationSummary(signals),
      },
    ]);
  },
};

// --- ua/state-language-absent -------------------------------------------------

const stateLanguageAbsent: PackRule<'page'> = {
  id: 'ua/state-language-absent',
  title: 'No Ukrainian version is declared anywhere, and none is served',
  capabilities: HTTP_ONLY,
  grounding: DECLARED,
  scope: PAGE_SCOPE,
  citation: UA_CITATION,
  run(ctx) {
    const inapplicable = defaultLoadingInapplicable(ctx);
    if (inapplicable !== null) return notApplicable(inapplicable);
    if (servesUkrainian(ctx.page)) return pass();
    const declarations = ukrainianDeclarations(ctx.page.document);
    if (declarations.length > 0) {
      const collected = declarations.some(
        ({ href }) =>
          href !== null && ukrainianTarget(ctx.pages, ctx.probes, ctx.page, href) !== null,
      );
      return collected ? pass() : findings([uncheckedDeclarationInfo(ctx.page, declarations)]);
    }
    if (UKRAINIAN_CARRIERS.some((list) => listWasCut(ctx.page, list))) {
      return notApplicable(
        "the collector kept only part of this page's links, alternates or picker entries, so no Ukrainian version can be called undeclared",
      );
    }
    return findings([
      notDefaultUkrainianFail(
        ctx.page,
        ctx.probes,
        'No Ukrainian-language version is declared anywhere on this page — no uk/uk-UA hreflang ' +
          `alternate, picker option, or link target — and the page itself does not serve Ukrainian by ` +
          `default. ${UA_DEFAULT_LOADING_CLAUSE}.`,
      ),
    ]);
  },
};

// --- ua/state-language-not-default (hybrid) -----------------------------------

const stateLanguageNotDefault: PackRule<'page'> = {
  id: 'ua/state-language-not-default',
  title: 'A Ukrainian version exists but is not what loads by default',
  capabilities: HTTP_ONLY,
  grounding: DECLARED,
  hybrid: true,
  scope: PAGE_SCOPE,
  citation: UA_CITATION,
  run(ctx) {
    const inapplicable = defaultLoadingInapplicable(ctx);
    if (inapplicable !== null) return notApplicable(inapplicable);
    if (ukrainianDeclarations(ctx.page.document).length === 0) {
      return notApplicable(cutListReason([ctx.page], UKRAINIAN_CARRIERS) ?? NO_UK_DECLARED);
    }

    const served = servedLanguage(ctx.page, ctx.classify);
    if (served === null) return notApplicable(NO_DEFAULT_LANGUAGE_DETERMINABLE);
    if (served.language === UK) return pass();
    if (served.via === DECLARED) {
      return findings([
        notDefaultUkrainianFail(
          ctx.page,
          ctx.probes,
          `The page declares a Ukrainian version, but <html lang="${quoted(served.tag)}"> is what loads by default. ${UA_DEFAULT_LOADING_CLAUSE}.`,
        ),
      ]);
    }
    return findings([
      {
        grounding: DECLARED,
        verdict: FAIL,
        via: served.via,
        denominator: served.denominator,
        subject: subjectOf(ctx.page),
        evidence: [pageRef(ctx.page)],
        summary:
          `The page declares a Ukrainian version, but its default text classifies as ${quoted(served.language)} ` +
          `(${served.denominator.matched} of ${served.denominator.examined} text nodes) rather than Ukrainian. ${UA_DEFAULT_LOADING_CLAUSE}.`,
      },
    ]);
  },
};

// --- ua/state-language-not-default-by-ip --------------------------------------

/**
 * Each URL's default responses, one reading per vantage. Keyed by the URL that
 * was **asked for**: a site that redirects each vantage to a different language
 * gives them different final URLs, and those are still answers to one question.
 */
function defaultsByUrl(
  pages: readonly PageEvidence[],
  probes: readonly ProbeEvidence[],
): ReadonlyMap<string, readonly DeclaredReading[]> {
  const defaults = readResponses(pages, probes.filter(isDefaultRequest));
  const urls = new Set(defaults.map((reading) => reading.probe.url));
  return new Map(
    [...urls].map((url) => [
      url,
      declaredByVantage(defaults.filter((reading) => reading.probe.url === url)),
    ]),
  );
}

/**
 * Names a vantage for the report without ever presenting its claimed
 * country as an observed fact — `Vantage.country` is `{ claimed, verified? }`
 * by design (see evidence.ts).
 */
function vantageLabel(vantage: Vantage): string {
  const claimed = vantage.country?.claimed;
  return claimed === undefined
    ? `the vantage "${vantage.id}"`
    : `the vantage claiming country ${claimed} ("${vantage.id}")`;
}

function describeVantageSplit(readings: readonly DeclaredReading[]): string {
  const parts = readings.map(
    ({ probe, declared }) =>
      `${vantageLabel(probe.vantage)} received a page declaring ${quoted(declared.language)} by default`,
  );
  return `${parts.join('; ')}. ${UA_DEFAULT_LOADING_CLAUSE}.`;
}

function vantageSplitFinding(
  url: string,
  readings: readonly DeclaredReading[],
): FindingDraft | null {
  const sawUk = readings.some(({ declared }) => declared.language === UK);
  const sawNonUk = readings.some(({ declared }) => declared.language !== UK);
  if (!sawUk || !sawNonUk) return null;
  return {
    grounding: DECLARED,
    verdict: FAIL,
    subject: { url },
    // The probe too: two vantages can share one page, and only the probe says which is which.
    evidence: [
      ...probeRefs(readings.map(({ probe }) => probe)),
      ...[...new Set(readings.map(({ page }) => page))].map((page) => pageRef(page)),
    ],
    summary: describeVantageSplit(readings),
  };
}

const stateLanguageNotDefaultByIp: PackRule<'site'> = {
  id: 'ua/state-language-not-default-by-ip',
  title: 'Ukrainian loads by default from some vantages but not others',
  capabilities: MULTI_VANTAGE_ONLY,
  grounding: DECLARED,
  scope: SITE_SCOPE,
  citation: UA_CITATION,
  run(ctx) {
    if (!marketAppliesSitewide(ctx.pages)) return notApplicable(MARKET_NOT_DETERMINED);

    // A site may send a Kyiv reader of `/en/` to the Ukrainian page and serve
    // Berlin the English it asked for: a split behind a link is not one of defaults.
    const audited = auditedProbes(ctx.evidence.source, ctx.probes);
    const comparable = [...defaultsByUrl(ctx.pages, audited)].filter(
      ([, readings]) => readings.length >= MIN_COMPARABLE_VANTAGES,
    );
    if (comparable.length === 0) return notApplicable(NO_COMPARABLE_VANTAGE);
    const drafts = comparable.flatMap(
      ([url, readings]) => vantageSplitFinding(url, readings) ?? [],
    );
    return drafts.length > 0 ? findings(drafts) : pass();
  },
};

// --- ua/state-language-version-lesser -----------------------------------------

// **What the count half counts, and why the two sides are counted differently.**
//
// To say the Ukrainian version is lesser you need a *lower* bound on the other
// language's version count and an *upper* bound on Ukrainian's. Those bounds
// point in opposite directions, so the two sides cannot be counted the same way:
//
//   - **Other languages are counted by version.** A page count is a property of
//     the crawl, not of the site: `/` copied from `/en/` is one version
//     enumerated at two paths, and one URL observed from two vantages is one
//     version observed twice. Counting either as two reported `en: 2, uk: 1` on
//     a build with exact 1:1 parity, with Law 2704-VIII stamped on it (#441).
//     Merging only ever shrinks this side, which is the safe direction here.
//   - **Ukrainian is counted by collected page, end to end** — `served` and
//     `credited` alike, never merged. A partial collection cannot upper-bound
//     how many Ukrainian pages a site has, so the most generous count the
//     evidence permits is the only honest one.
//
// Counting either Ukrainian term by version would be symmetric and wrong.
// Three Ukrainian pages that each declare `hreflang="uk" href="/uk/"` — the
// widespread "alternates name the language homepages" pattern — merge into a
// single version and manufacture a deficit against three Russian pages that
// declare nothing. The same reaches Ukrainian through the *credit* when the
// sloppy hreflang sits on the other-language pages: three English pages naming
// one another collapse to one version and drag three credited Ukrainian
// counterparts down to one, while the Russian count stands still.
//
// So the safety property is not "merging only joins" — that is false — and not
// "merging is barred from the Ukrainian side", which was believed once while
// `credited` quietly iterated versions. It is that **every term of the
// Ukrainian side is page-counted**. A merge can move the other-language side
// only, in the direction that weakens the accusation.

/**
 * A page's own location, as a comparable key. Falls back to the page id when
 * the page carries neither a URL nor a build path, so an unlocatable page is
 * its own version rather than silently merging with every other one.
 */
function locationKey(page: PageEvidence): string {
  const locator = locatorOf(page);
  return locator === null ? `id:${page.id}` : `at:${locator.host ?? ''}:${locator.path}`;
}

function rootKey(parents: Map<string, string>, key: string): string {
  let current = key;
  let parent = parents.get(current);
  while (parent !== undefined && parent !== current) {
    current = parent;
    parent = parents.get(current);
  }
  return current;
}

function mergeKeys(parents: Map<string, string>, one: string, other: string): void {
  const left = rootKey(parents, one);
  const right = rootKey(parents, other);
  if (left !== right) parents.set(right, left);
}

/**
 * Merges this page's location with every alternate it declares that names a
 * language *and* resolves to a collected page.
 *
 * `x-default` and a blank `hreflang` are skipped — {@link alternateLanguage}
 * returns `null` for both. They are routing declarations, and while they never
 * decide a *language* here, cluster membership feeds a per-language count, so
 * letting them merge would let a routing hint decide which language is
 * deficient: three Ukrainian pages declaring `x-default` and three Russian
 * pages declaring nothing became a Law 2704-VIII finding on exact 3-versus-3
 * parity. Nothing needs them — the duplicated root of #441 is unified with
 * `/en/` by its own `hreflang="en"`.
 */
function mergeDeclaredCluster(
  parents: Map<string, string>,
  pages: readonly PageEvidence[],
  probes: readonly ProbeEvidence[],
  page: PageEvidence,
): void {
  for (const alternate of page.document.alternates) {
    const language = alternateLanguage(alternate);
    if (language === null) continue;
    const target =
      language === UK
        ? ukrainianTarget(pages, probes, page, alternate.href)
        : resolveTargetPage(pages, page, alternate.href);
    if (target !== null) mergeKeys(parents, locationKey(page), locationKey(target));
  }
}

/**
 * The collected pages, grouped into versions: same location, or joined by an
 * hreflang alternate one of them declares. Used for the **other-language** side
 * of the comparison only — see the note at the top of this section for why
 * merging the Ukrainian side manufactures deficits instead of preventing them.
 */
function versionsOf(
  pages: readonly PageEvidence[],
  probes: readonly ProbeEvidence[],
): readonly (readonly PageEvidence[])[] {
  const parents = new Map<string, string>();
  for (const page of pages) parents.set(locationKey(page), locationKey(page));
  for (const page of pages) mergeDeclaredCluster(parents, pages, probes, page);
  const versions = new Map<string, PageEvidence[]>();
  for (const page of pages) {
    const root = rootKey(parents, locationKey(page));
    const members = versions.get(root) ?? [];
    members.push(page);
    versions.set(root, members);
  }
  return [...versions.values()];
}

/**
 * The collected page a declared Ukrainian target names, or `null`. A redirect
 * counts only when it ends on Ukrainian: anywhere else, the run still did not
 * collect the Ukrainian version.
 */
function ukrainianTarget(
  pages: readonly PageEvidence[],
  probes: readonly ProbeEvidence[],
  page: PageEvidence,
  href: string,
): PageEvidence | null {
  return (
    resolveTargetPage(pages, page, href) ??
    pagesReachedBehindLink(pages, probes, page, href).find((target) => servesUkrainian(target)) ??
    null
  );
}

/**
 * The Ukrainian counterparts this page declares whose targets the run did not
 * collect, as the hrefs it declares.
 *
 * The href must **parse to a locator**. `href="#"` and `href=""` declare no
 * target at all — `declaredLocator`'s own doc says so — and reading that `null`
 * as "the counterpart exists, we just did not fetch it" let markup asserting
 * nothing silence a statutory check.
 *
 * Where it does parse, the absence is a fact about the crawl — a budget, a
 * `--follow` that was not passed — and the site's own markup
 * asserts the version exists. Probing the href to check is precisely what this
 * pack may not do, so the claim is credited rather than counted against the
 * site. Deliberately narrower than {@link ukrainianDeclarations}: an
 * hreflang alternate declares *this page's* counterpart, while a picker option
 * is site-wide chrome that would credit every version on any site with a
 * language menu.
 *
 * **The credit is reported, not silent.** Where it is what keeps a rule from
 * failing — here, and in `ua/state-language-absent`, which passes on a declared
 * Ukrainian version for the same reason — the rule reads `pass` and carries an
 * `info` naming what was credited and not checked.
 *
 * **Why the dangling href itself may go unreported on an ordinary network run.**
 * `core/hreflang-target-unresolvable` needs `traversal`, which network evidence
 * only carries when some page was reached as a declared target — so a run whose
 * declared targets all dangle, or which never followed them at all, produces no
 * such page and that rule reads `not-collected`. *One* target that resolves
 * lifts the gate for the whole bundle, and the ubiquitous self-referential
 * `<link rel="alternate" hreflang="en" href="/">` is one, so the hole is
 * narrower than it looks — but it is not closed, and a fabricated `uk`
 * alternate on a page that declares nothing else draws no `fail` — only the
 * `info`. That is a deliberate, documented cost: the alternative is failing every site whose
 * Ukrainian pages merely fell outside the crawl budget, and a missed violation
 * is recoverable where a false accusation carrying a statute is not.
 *
 * A target that answers **404** dangles in exactly that sense — but only since
 * `createPageSet` began refusing an error document on its status. While the
 * 404's own template was digested as a page, a fabricated alternate resolved to
 * that stub, lifted the `traversal` gate by itself, and
 * `core/hreflang-target-unresolvable` published `pass`: the hole plugged by a
 * false statement rather than left open by a missing capability. It is now the
 * open hole described above, and one the ordinary case closes — where any other
 * target resolves, and a self-referential alternate usually does, that rule
 * reports the fabrication as a `fail` reading "returned a 404 response".
 */
function uncollectedUkrainianHrefs(
  page: PageEvidence,
  pages: readonly PageEvidence[],
  probes: readonly ProbeEvidence[],
): readonly string[] {
  return page.document.alternates
    .filter(
      (alternate) =>
        alternateLanguage(alternate) === UK &&
        declaredLocator(page, alternate.href) !== null &&
        ukrainianTarget(pages, probes, page, alternate.href) === null,
    )
    .map((alternate) => alternate.href);
}

function servesUkrainian(page: PageEvidence): boolean {
  return declaredPageLanguage(page)?.language === UK;
}

/** How many versions this language covers — each version counted once, however many pages it holds. */
function countOtherLanguageVersions(
  versions: readonly (readonly PageEvidence[])[],
): Map<string, number> {
  const counts = new Map<string, number>();
  for (const version of versions) {
    const languages = new Set<string>();
    for (const page of version) {
      const language = declaredPageLanguage(page)?.language;
      if (language !== undefined && language !== UK) languages.add(language);
    }
    for (const language of languages) counts.set(language, (counts.get(language) ?? 0) + 1);
  }
  return counts;
}

/**
 * The Ukrainian side of the comparison, kept as generous as the evidence
 * permits: every collected page that serves Ukrainian, plus every collected
 * page that serves another language while naming an uncollected Ukrainian
 * counterpart.
 *
 * **Both terms are page-counted, and that is the safety property** — not
 * "merging only joins", which is false, and not "merging is barred from the
 * Ukrainian side", which was believed once while `credited` quietly iterated
 * versions. Version-counting is safe on the side that needs a *lower* bound
 * and unsafe on the side that needs an *upper* one; every merge that joined
 * two credited versions removed a unit from Ukrainian's side while the
 * other-language counts stood still, so three English pages using the
 * "alternates name the language homepages" pattern manufactured a deficit
 * against Ukrainian pages the site had declared at exact parity. Nothing here
 * may consult {@link versionsOf}.
 */
interface UkrainianCoverage {
  readonly served: number;
  readonly credited: number;
  readonly total: number;
  /** The pages `credited` counts, and the uncollected targets they name. */
  readonly creditedPages: readonly PageEvidence[];
  readonly creditedHrefs: readonly string[];
}

function ukrainianCoverage(
  pages: readonly PageEvidence[],
  probes: readonly ProbeEvidence[],
): UkrainianCoverage {
  const served = pages.filter((page) => servesUkrainian(page)).length;
  const claims = pages
    .filter((page) => !servesUkrainian(page))
    .map((page) => ({ page, hrefs: uncollectedUkrainianHrefs(page, pages, probes) }))
    .filter((claim) => claim.hrefs.length > 0);
  const credited = claims.length;
  return {
    served,
    credited,
    total: served + credited,
    creditedPages: claims.map((claim) => claim.page),
    creditedHrefs: [...new Set(claims.flatMap((claim) => claim.hrefs))],
  };
}

/** Names the Ukrainian side by what it actually rests on — collected pages, and credited claims. */
function describeUkrainianCoverage(coverage: UkrainianCoverage): string {
  const servedClause = `${coverage.served} collected page(s) declaring Ukrainian`;
  return coverage.credited === 0
    ? servedClause
    : `${servedClause} and ${coverage.credited} page(s) naming a Ukrainian counterpart this run did not collect`;
}

/**
 * The `info` for the languages whose version count passes only because of the
 * credit: one for the site, however many languages that covers.
 */
function creditedCoverageInfo(
  languages: readonly string[],
  coverage: UkrainianCoverage,
): FindingDraft {
  return {
    grounding: DECLARED,
    verdict: INFO,
    subject: {},
    evidence: coverage.creditedPages.map((page) => pageRef(page)),
    summary:
      `This run did not collect the Ukrainian version that ${coverage.credited} page(s) declare, ` +
      `so it was not checked. The version count against ${quotedList(languages)} passes only by ` +
      `crediting these declared targets: ${quotedUrlList(coverage.creditedHrefs)}.`,
  };
}

/** The count half's `info` when it could not be measured at all. */
function countNotMeasuredInfo(cutPages: readonly PageEvidence[]): FindingDraft {
  return {
    grounding: DECLARED,
    verdict: INFO,
    subject: {},
    evidence: cutPages.slice(0, MAX_CITED_CUT_PAGES).map((page) => pageRef(page)),
    summary:
      `Version counts were not measured: the collector kept only part of the hreflang alternates ` +
      `on ${cutPages.length} page(s), so versions could not be told apart. ` +
      `${UA_VOLUME_PARITY_CLAUSE}; the site was not assessed against that requirement by count.`,
  };
}

/** Evidence bound for {@link countNotMeasuredInfo}; its count stays exact. */
const MAX_CITED_CUT_PAGES = 5;

/** Sitewide: does the state-language version cover fewer of the collected versions than some other language? */
function versionCountFindings(
  pages: readonly PageEvidence[],
  probes: readonly ProbeEvidence[],
): readonly FindingDraft[] {
  const versions = versionsOf(pages, probes);
  const counts = countOtherLanguageVersions(versions);
  const coverage = ukrainianCoverage(pages, probes);
  const drafts: FindingDraft[] = [];
  const passedOnCredit: string[] = [];
  // A cut alternates list merges and credits less than the page declares, which
  // would overstate every other language: no count is compared then.
  const cutPages = pages.filter((page) => listWasCut(page, 'alternates'));
  if (cutPages.length > 0) return [countNotMeasuredInfo(cutPages)];
  for (const [language, count] of counts) {
    if (coverage.total >= count) {
      if (coverage.served < count) passedOnCredit.push(language);
      continue;
    }
    drafts.push({
      grounding: DECLARED,
      verdict: FAIL,
      subject: {},
      evidence: pages
        .filter((page) => {
          const declared = declaredPageLanguage(page)?.language;
          return declared === UK || declared === language;
        })
        .map((page) => pageRef(page)),
      summary:
        `The ${pages.length} collected pages resolve to ${count} version(s) declaring ${quoted(language)} — pages ` +
        `joined by an hreflang alternate, or sharing one location, counted once — against ` +
        `${describeUkrainianCoverage(coverage)}. ${UA_VOLUME_PARITY_CLAUSE}.`,
    });
  }
  if (passedOnCredit.length > 0) drafts.push(creditedCoverageInfo(passedOnCredit, coverage));
  return drafts;
}

/**
 * Sum of sampled text length — a digest proxy for a page's content volume.
 *
 * A *sampled* sum, and therefore only ever comparable with another untruncated
 * one: above the collector's node cap every page measures the same, so two
 * capped pages of wildly different size read as exact parity. See
 * {@link truncationDetail}, the gate this number goes through.
 */
function contentVolume(page: PageEvidence): number {
  let total = 0;
  for (const node of page.document.textNodes) total += node.text.trim().length;
  return total;
}

/**
 * *"…/uk/ (1500 of 4000 examined text nodes)"* when the collector truncated
 * this page's text sample, `null` when the sample is all there was.
 *
 * The flag is the **presence of `textSampling.cappedAt`** — never `examined >
 * sampled`, and never the sample length measured against a ceiling this module
 * would have to hard-code. `MAX_TEXT_NODE_SAMPLES` is the collector's number,
 * and the kernel adjudicates bundles written by collectors it has never seen.
 *
 * A bundle collected before `schemaVersion` 3 carries no report at all and is
 * read as untruncated. That is the only reading available to it, it is exactly
 * how such a bundle was always compared, and reading an unknown as a truncation
 * would silence the rule on every stored bundle — including the small pages the
 * cap never came near.
 */
function truncationDetail(page: PageEvidence, locator: string): string | null {
  const sampling = page.document.textSampling;
  if (sampling?.cappedAt === undefined) return null;
  return `${locator} (${sampling.sampled} of ${sampling.examined} examined text nodes)`;
}

interface Counterpart {
  /** The pages the alternate may lead to; see `pagesBehindLink`. Never empty. */
  readonly candidates: readonly PageEvidence[];
  readonly language: string;
}

/**
 * The other-language pages this Ukrainian page's own hreflang alternates
 * declare.
 *
 * Goes through {@link alternateLanguage}, not `declaredLanguageOf`, so an
 * `x-default` alternate is skipped rather than becoming a phantom `x`
 * language: it is a routing declaration, and the page it points at is
 * conventionally the largest one on the site, so counting it would report the
 * Ukrainian version deficient against "its x counterpart" — with the statute
 * cited on it.
 */
function counterpartsOf(
  page: PageEvidence,
  pages: readonly PageEvidence[],
  probes: readonly ProbeEvidence[],
): readonly Counterpart[] {
  const result: Counterpart[] = [];
  for (const alternate of page.document.alternates) {
    const language = alternateLanguage(alternate);
    if (language === null || language === UK) continue;
    const candidates = pagesBehindLink(pages, probes, page, alternate.href);
    if (candidates.length > 0) result.push({ candidates, language });
  }
  return result;
}

function volumeFindingForPair(
  ukPage: PageEvidence,
  counterpart: PageEvidence,
  otherLanguage: string,
): FindingDraft | null {
  const ukLocator = quotedUrl(locatorText(ukPage) ?? 'the Ukrainian page');
  const otherLocator = quotedUrl(locatorText(counterpart) ?? 'its counterpart');

  // The sampling cap first: two sampled sums are only each other's units when
  // neither sample was truncated. A truncated pair is silently comparable in
  // both directions at once — a Ukrainian version genuinely a third the size of
  // its counterpart reads as parity if both sides overflowed, and a pair
  // straddling the cap reports a deficit that belongs to the collector rather
  // than to the site. Neither may carry a statute citation, so the pair is
  // reported as unmeasured instead of measured wrong.
  const truncated = [
    truncationDetail(ukPage, ukLocator),
    truncationDetail(counterpart, otherLocator),
  ].filter((detail): detail is string => detail !== null);
  if (truncated.length > 0) {
    return {
      grounding: DECLARED,
      verdict: INFO,
      subject: subjectOf(ukPage),
      evidence: [pageRef(ukPage), pageRef(counterpart)],
      summary:
        `Content volume was not measured between ${ukLocator} and its ${quoted(otherLanguage)} counterpart ` +
        `at ${otherLocator}: the collector's text-sampling cap truncated ${truncated.join(' and ')}, ` +
        `so comparing their sampled character counts would measure that cap rather than these pages. ` +
        `${UA_VOLUME_PARITY_CLAUSE}; this pair was not assessed against that requirement.`,
    };
  }

  const ukVolume = contentVolume(ukPage);
  const otherVolume = contentVolume(counterpart);
  if (otherVolume === 0) return null;
  const deficit = (otherVolume - ukVolume) / otherVolume;
  if (deficit <= UA_VERSION_VOLUME_DELTA_THRESHOLD) return null;
  const percent = Math.round(deficit * PERCENT_SCALE);
  return {
    grounding: DECLARED,
    verdict: FAIL,
    subject: subjectOf(ukPage),
    evidence: [pageRef(ukPage), pageRef(counterpart)],
    summary:
      `${ukLocator} carries ${ukVolume} sampled content characters against ${otherVolume} for its ` +
      `${quoted(otherLanguage)} counterpart at ${otherLocator} (${percent}% less). ${UA_VOLUME_PARITY_CLAUSE}.`,
  };
}

/** Per-page content volume compared across each Ukrainian page's declared hreflang pairs. */
function volumePairFindings(
  pages: readonly PageEvidence[],
  probes: readonly ProbeEvidence[],
): readonly FindingDraft[] {
  const drafts: FindingDraft[] = [];
  const ukPages = pages.filter((page) => servesUkrainian(page));
  for (const ukPage of ukPages) {
    for (const { candidates, language } of counterpartsOf(ukPage, pages, probes)) {
      const draft = findingForEvery(candidates, (counterpart) =>
        volumeFindingForPair(ukPage, counterpart, language),
      );
      if (draft !== null) drafts.push(draft);
    }
  }
  return drafts;
}

const stateLanguageVersionLesser: PackRule<'site'> = {
  id: 'ua/state-language-version-lesser',
  title: 'The Ukrainian version is smaller in volume or content than another',
  capabilities: SITE_ONLY,
  grounding: DECLARED,
  scope: SITE_SCOPE,
  citation: UA_CITATION,
  run(ctx) {
    if (!marketAppliesSitewide(ctx.pages)) return notApplicable(MARKET_NOT_DETERMINED);
    const drafts = [
      ...versionCountFindings(ctx.pages, ctx.probes),
      ...volumePairFindings(ctx.pages, ctx.probes),
    ];
    return drafts.length > 0 ? findings(drafts) : pass();
  },
};

// --- ua/state-language-interface-elements -------------------------------------
//
// Deliberately NOT hybrid (not marked so in the catalogue) — this rule never
// touches the classifier. It only catches interface chrome the site's own
// markup explicitly declares in another language (TextNodeSample.inheritedLang),
// on a page that itself declares Ukrainian. Chrome text with NO declared lang
// at all is core/lang-part-unmarked's territory (classifier-gated), not this
// rule's.

const CHROME_REGIONS: ReadonlySet<string> = new Set(['nav', 'footer', 'header']);

function chromeTextNodes(doc: DocumentEvidence): readonly TextNodeSample[] {
  return doc.textNodes.filter(
    (node) => node.region !== undefined && CHROME_REGIONS.has(node.region),
  );
}

interface ChromeLanguageMismatch {
  readonly node: TextNodeSample;
  readonly rawLang: string;
  readonly declaredLang: string;
}

function chromeLanguageMismatches(
  nodes: readonly TextNodeSample[],
): readonly ChromeLanguageMismatch[] {
  const mismatches: ChromeLanguageMismatch[] = [];
  for (const node of nodes) {
    const rawLang = node.inheritedLang;
    if (rawLang === null) continue;
    const declaredLang = declaredLanguageOf(rawLang);
    if (declaredLang !== UK) mismatches.push({ node, rawLang, declaredLang });
  }
  return mismatches;
}

const stateLanguageInterfaceElements: PackRule<'page'> = {
  id: 'ua/state-language-interface-elements',
  title: 'Interface chrome is not in Ukrainian on a Ukrainian-serving page',
  capabilities: STATIC_ONLY,
  grounding: DECLARED,
  scope: PAGE_SCOPE,
  citation: UA_CITATION,
  run(ctx) {
    const signals = determineMarket(ctx.page);
    if (signals.length === 0) return notApplicable(MARKET_NOT_DETERMINED);

    const declared = declaredPageLanguage(ctx.page);
    if (declared?.language !== UK) return notApplicable(PAGE_NOT_UK_SERVING);

    const chrome = chromeTextNodes(ctx.page.document);
    if (chrome.length === 0) return notApplicable(NO_CHROME_TEXT_SAMPLED);

    const mismatches = chromeLanguageMismatches(chrome);
    if (mismatches.length === 0) return pass();

    const drafts: FindingDraft[] = mismatches.map(({ node, rawLang }) => ({
      grounding: DECLARED,
      verdict: WARN,
      subject: subjectOf(ctx.page, node.nodePath),
      evidence: [nodeRef(ctx.page, node.nodePath)],
      summary:
        `The page declares Ukrainian (<html lang="${quoted(declared.tag)}">), but its ${node.region ?? 'interface chrome'} ` +
        `explicitly declares lang="${quoted(rawLang)}" — the interface chrome does not match the page's own ` +
        `Ukrainian declaration (${UA_SERVICE_OBLIGATION_CLAUSE}).`,
    }));
    return findings(drafts);
  },
};

/** Family F — the six `ua` jurisdiction-pack rules. */
export const uaPackFamily: RuleFamily = {
  id: 'F. ua jurisdiction pack',
  title: "Ukraine's Law 2704-VIII Art. 27 §6 — state-language default-loading and version parity",
  rules: [
    marketDetermination,
    stateLanguageAbsent,
    stateLanguageNotDefault,
    stateLanguageNotDefaultByIp,
    stateLanguageVersionLesser,
    stateLanguageInterfaceElements,
  ],
};
