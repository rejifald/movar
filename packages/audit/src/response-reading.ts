/**
 * "What did this URL serve, and asked how?"
 *
 * A **response reading** is one response together with the request that asked
 * for it. The two are stored apart: a run asks one URL several times, keeps
 * every distinct body as its own page, and only the probe knows which request
 * a page answered. A rule that reads the page alone takes a page the site
 * served because it was asked for English as what the site serves by default.
 *
 * The served language is read in a fixed order, and the order is the hybrid
 * contract: **the response's own declaration wins, and the classifier answers
 * only when there is no declaration.** A finding built on a declaration is
 * `via: 'declared'` and may fail, because the site's own markup is the witness;
 * one built on the classifier is `via: 'classified'` and the kernel strips its
 * failing power. Answering it differently per family would grade one page
 * `fail` in one rule and `observation` in another.
 */

import { declaredLanguageOf, presentLang } from './bcp47';
import type { Classifier } from './classifier';
import type { EvidenceSource, PageEvidence, ProbeEvidence } from './evidence';
import type { Denominator, FindingDraft, Via } from './finding';
import {
  declaredLocator,
  locatorOf,
  locatorText,
  parseLocator,
  sameLocation,
  targetPages,
  tryUrl,
} from './locator';
import { X_DEFAULT } from './inventory';
import { quotedUrl } from './quote';
import { dominantSampleLanguage } from './text-samples';
import { normalizeBCP47 } from '@movar/lang-detect';
import type { LanguageCode } from '@movar/lang-detect';

const CLASSIFIED = 'classified' as const;
const DECLARED = 'declared' as const;
const FAIL = 'fail' as const;

/* -------------------------------------------------------------------------- */
/* What language a page is in                                                  */
/* -------------------------------------------------------------------------- */

/** A page's own `<html lang>`: as written, for quoting, and normalized, for comparing. */
export interface DeclaredLanguage {
  readonly tag: string;
  readonly language: string;
}

/** What the page's own `<html lang>` declares, or `null` when it is absent or blank. */
export function declaredPageLanguage(page: PageEvidence): DeclaredLanguage | null {
  const tag = presentLang(page.document.htmlLang);
  return tag === null ? null : { tag, language: declaredLanguageOf(tag) };
}

/** A language, plus who decided it: the page's own tag, or the classifier and its evidence. */
export type Determination =
  | (DeclaredLanguage & { readonly via: 'declared' })
  | {
      readonly language: string;
      readonly via: 'classified';
      /** Mandatory on any finding that rests on this. */
      readonly denominator: Denominator;
    };

/** The language a page was served in. Declaration first, classifier only as a fallback. */
export function servedLanguage(
  page: PageEvidence | null,
  classify: Classifier,
): Determination | null {
  if (page === null) return null;
  const declared = declaredPageLanguage(page);
  if (declared !== null) return { ...declared, via: DECLARED };
  const dominant = dominantSampleLanguage(classify, page);
  if (dominant === null) return null;
  return { language: dominant.language, via: CLASSIFIED, denominator: dominant.denominator };
}

/** A finding is only as strong as its weakest determination. */
export function weakestVia(determinations: readonly Determination[]): Via {
  return determinations.some((one) => one.via === CLASSIFIED) ? CLASSIFIED : DECLARED;
}

/** *"3 of 340 text nodes"* — summed across every classified determination cited. */
export function mergedDenominator(
  determinations: readonly Determination[],
): Denominator | undefined {
  const counts = determinations.flatMap((one) => (one.via === CLASSIFIED ? [one.denominator] : []));
  if (counts.length === 0) return undefined;
  return {
    examined: counts.reduce((sum, { examined }) => sum + examined, 0),
    matched: counts.reduce((sum, { matched }) => sum + matched, 0),
  };
}

/* -------------------------------------------------------------------------- */
/* One response, with the request that asked for it                            */
/* -------------------------------------------------------------------------- */

export interface ResponseReading {
  readonly probe: ProbeEvidence;
  /** The document the response carried, or `null` when it carried none. */
  readonly page: PageEvidence | null;
  /** The language the request asked for, or `null` when it named none Movar knows. */
  readonly requested: LanguageCode | null;
  readonly declared: DeclaredLanguage | null;
}

/** A reading whose page declares its own language. */
export interface DeclaredReading extends ResponseReading {
  readonly page: PageEvidence;
  readonly declared: DeclaredLanguage;
}

/**
 * `Accept-Language` is a q-list; only the leading tag is a preference the site
 * can be held to.
 */
function requestedLanguage(probe: ProbeEvidence): LanguageCode | null {
  const leading = probe.acceptLanguage?.split(',')[0]?.split(';')[0]?.trim() ?? '';
  return leading === '' ? null : normalizeBCP47(leading);
}

/** Every probe joined to the page it produced, in probe order. */
export function readResponses(
  pages: readonly PageEvidence[],
  probes: readonly ProbeEvidence[],
): readonly ResponseReading[] {
  const byId = new Map(pages.map((page) => [page.id, page]));
  return probes.map((probe) => {
    const page = probe.pageId === undefined ? null : (byId.get(probe.pageId) ?? null);
    return {
      probe,
      page,
      requested: requestedLanguage(probe),
      declared: page === null ? null : declaredPageLanguage(page),
    };
  });
}

export function isDeclaredReading(reading: ResponseReading): reading is DeclaredReading {
  return reading.declared !== null;
}

/** One reading per vantage: the first there whose page declares its language. */
export function declaredByVantage(
  readings: readonly ResponseReading[],
): readonly DeclaredReading[] {
  const byVantage = new Map<string, DeclaredReading>();
  for (const reading of readings) {
    if (!isDeclaredReading(reading) || byVantage.has(reading.probe.vantage.id)) continue;
    byVantage.set(reading.probe.vantage.id, reading);
  }
  return [...byVantage.values()];
}

/* -------------------------------------------------------------------------- */
/* What loads by default                                                       */
/* -------------------------------------------------------------------------- */

/**
 * Did this request leave the choice of language to the site? Only then is the
 * response the site's **default**: a stated preference or a stored cookie may
 * be what the site answered instead.
 */
export function isDefaultRequest(probe: ProbeEvidence): boolean {
  return probe.acceptLanguage === null && probe.cookieState === 'cold';
}

/**
 * How a page came to be served.
 *
 * - `default` — at least one request that left the choice to the site got it.
 * - `conditional` — every request that got it stated a preference or carried cookies.
 * - `unknown` — no adjudicable probe names it, so nothing says how it was asked for.
 */
export type ServingConditions = 'default' | 'conditional' | 'unknown';

/** One body can answer several requests, so every probe naming the page is asked. */
export function servingConditions(
  page: PageEvidence,
  probes: readonly ProbeEvidence[],
): ServingConditions {
  const answered = probes.filter((probe) => probe.pageId === page.id);
  if (answered.length === 0) return 'unknown';
  return answered.some((probe) => isDefaultRequest(probe)) ? 'default' : 'conditional';
}

/** One spelling per request. The query stays, since `?lang=en` asks for another page. */
function requestUrl(value: string): string {
  const url = tryUrl(value);
  if (url === null) return value;
  url.hash = '';
  return url.href;
}

/**
 * The probes that asked for a URL the run was told to audit, rather than for
 * one it found by following a declared link. Only these can show what **loads
 * by default**: following the link to `/en/` states no preference either, and
 * rightly gives English.
 *
 * Matched on the URL asked for, so a homepage that redirects still counts. A
 * bundle that does not record its requested URLs gives every probe.
 */
export function auditedProbes(
  source: EvidenceSource,
  probes: readonly ProbeEvidence[],
): readonly ProbeEvidence[] {
  if (source.kind !== 'network' || source.requestedUrls === undefined) return probes;
  const requested = new Set(source.requestedUrls.map((url) => requestUrl(url)));
  return probes.filter((probe) => requested.has(requestUrl(probe.url)));
}

/* -------------------------------------------------------------------------- */
/* What following a declared link gives                                        */
/* -------------------------------------------------------------------------- */

/**
 * The collected pages a declared href may lead to: the default responses at its
 * location, or every page there when the run collected no default one.
 *
 * Collection order must not choose between them. A URL that negotiates holds
 * one page per answer, and a run that sent `Accept-Language: en` first — or
 * whose no-preference request failed — holds the English one first.
 *
 * Takes every probe, not {@link auditedProbes}: the request that followed the
 * link is exactly the one that shows where it leads.
 */
export function pagesBehindLink(
  pages: readonly PageEvidence[],
  probes: readonly ProbeEvidence[],
  from: PageEvidence,
  href: string,
): readonly PageEvidence[] {
  const there = targetPages(pages, from, href);
  const defaults = there.filter((page) => servingConditions(page, probes) === 'default');
  return defaults.length > 0 ? defaults : there;
}

/**
 * The probes that asked for a declared href's location, chosen as
 * {@link pagesBehindLink} chooses pages: the default requests there, or every
 * request there when the run holds no default one.
 *
 * For a rule that reads what the request met on the way (a redirect chain, a
 * status), which a probe that produced no page still shows.
 *
 * A location leaves the query out, and `/switch?lang=ru` is not answered by
 * what `/switch?lang=uk` did. So the probes that asked for the href's exact URL
 * speak for it; failing those, only another spelling with the same query does.
 */
export function probesBehindLink(
  probes: readonly ProbeEvidence[],
  from: PageEvidence,
  href: string,
): readonly ProbeEvidence[] {
  const target = declaredLocator(from, href);
  if (target === null) return [];
  const asked = tryUrl(href.trim(), from.url);
  const atLocation = probes.filter((probe) => {
    const locator = parseLocator(probe.url);
    return (
      locator !== null &&
      sameLocation(locator, target) &&
      // Off disk a relative href has no URL, so there is no query to compare.
      (asked === null || tryUrl(probe.url)?.search === asked.search)
    );
  });
  const exact =
    asked === null
      ? []
      : atLocation.filter((probe) => requestUrl(probe.url) === requestUrl(asked.href));
  const there = exact.length > 0 ? exact : atLocation;
  const defaults = there.filter((probe) => isDefaultRequest(probe));
  return defaults.length > 0 ? defaults : there;
}

/**
 * Did the collector leave what a declared href serves unread? A destination it
 * refused as non-public, a body over its size ceiling, a redirect chain it
 * stopped following, or a target past its cap. None of those says the target is
 * unreachable.
 */
export function targetLeftUnread(
  source: EvidenceSource,
  from: PageEvidence,
  href: string,
): boolean {
  if (source.kind !== 'network') return false;
  const asked = probesBehindLink(source.probes, from, href);
  if (asked.length === 0) return source.declaredTargetsCut !== undefined;
  return asked.some(
    (probe) =>
      probe.refused === 'non-public-address' ||
      probe.bodyTruncated === true ||
      probe.redirectChainTruncated === true,
  );
}

/**
 * {@link targetLeftUnread}, or never requested by a run that set out to follow
 * targets: one that records no `robots.txt` posture requests none by design,
 * and a bundle that does not record its requested URLs is judged as before.
 *
 * For a rule about to pass, not for one about to say a target was not reached.
 */
export function targetUnchecked(source: EvidenceSource, from: PageEvidence, href: string): boolean {
  if (targetLeftUnread(source, from, href)) return true;
  if (source.kind !== 'network' || source.requestedUrls === undefined) return false;
  const protocol = tryUrl(href, from.url)?.protocol;
  if (protocol !== 'http:' && protocol !== 'https:') return false;
  return (
    source.robots !== 'not-applicable' && probesBehindLink(source.probes, from, href).length === 0
  );
}

/** The collected pages the requests for a declared href ended on. */
function pagesEndedOn(
  pages: readonly PageEvidence[],
  probes: readonly ProbeEvidence[],
  from: PageEvidence,
  href: string,
): readonly PageEvidence[] {
  const ended = new Set(probesBehindLink(probes, from, href).map((probe) => probe.pageId));
  return pages.filter((page) => ended.has(page.id));
}

/** Is this page at the declaring page's own address? */
function isAtAddressOf(page: PageEvidence, from: PageEvidence): boolean {
  const locator = locatorOf(page);
  const own = locatorOf(from);
  return own !== null && locator !== null && sameLocation(locator, own);
}

/**
 * The collected pages at a declared href, or, when it redirected, the pages its
 * requests ended on; empty when the run holds neither. A collected page is named
 * by its final URL, so a target that moved is found only through its probe.
 *
 * For a rule about to say a target was never reached. One that reads what the
 * target says asks {@link pagesBehindLink}.
 *
 * A redirect back to the declaring page's own address reaches no other version,
 * so it does not count. Where the link promises the page's own language that is
 * no fault: see {@link isTargetReached}.
 */
export function pagesReachedBehindLink(
  pages: readonly PageEvidence[],
  probes: readonly ProbeEvidence[],
  from: PageEvidence,
  href: string,
): readonly PageEvidence[] {
  const there = targetPages(pages, from, href);
  if (there.length > 0) return there;
  return pagesEndedOn(pages, probes, from, href).filter((page) => !isAtAddressOf(page, from));
}

/**
 * Does a declared href redirect back to the declaring page, and is that where it
 * should lead? It is for a link in the page's own declared language, and for
 * `x-default`: a working self-reference through an address that redirects. A link
 * that promises another language and comes back never reached it.
 *
 * `promised` is a language code, `x-default`, or `null` when the link names no
 * language Movar can read.
 */
function leadsBackAsPromised(
  pages: readonly PageEvidence[],
  probes: readonly ProbeEvidence[],
  from: PageEvidence,
  href: string,
  promised: string | null,
): boolean {
  if (promised === null) return false;
  if (promised !== X_DEFAULT && promised !== declaredPageLanguage(from)?.language) return false;
  return pagesEndedOn(pages, probes, from, href).some((page) => isAtAddressOf(page, from));
}

/**
 * Did a declared href lead where it promises: to another collected page, or, for
 * a self-reference, back to the declaring one?
 */
export function isTargetReached(
  pages: readonly PageEvidence[],
  probes: readonly ProbeEvidence[],
  from: PageEvidence,
  href: string,
  promised: string | null,
): boolean {
  return (
    pagesReachedBehindLink(pages, probes, from, href).length > 0 ||
    leadsBackAsPromised(pages, probes, from, href, promised)
  );
}

/**
 * The pages a rule about what a declared target **says** judges:
 * {@link pagesBehindLink}, or, when the target redirected, the pages it ended on
 * ({@link pagesReachedBehindLink}).
 */
export function pagesToJudgeBehindLink(
  pages: readonly PageEvidence[],
  probes: readonly ProbeEvidence[],
  from: PageEvidence,
  href: string,
): readonly PageEvidence[] {
  const there = pagesBehindLink(pages, probes, from, href);
  return there.length > 0 ? there : pagesReachedBehindLink(pages, probes, from, href);
}

/**
 * A finding about `target`, saying so when the declared href only redirects
 * there: the summary then names both addresses and the evidence cites the chain.
 * Unchanged for a target collected at the declared address.
 */
export function throughRedirect<Draft extends FindingDraft>(
  draft: Draft,
  probes: readonly ProbeEvidence[],
  from: PageEvidence,
  href: string,
  target: PageEvidence,
): Draft {
  if (targetPages([target], from, href).length > 0) return draft;
  const probe = probesBehindLink(probes, from, href).find((each) => each.pageId === target.id);
  if (probe === undefined) return draft;
  return {
    ...draft,
    evidence: [...draft.evidence, { kind: 'redirect-chain', probeId: probe.id }],
    summary: `${draft.summary} The declared address ${quotedUrl(href)} redirects to ${quotedUrl(locatorText(target) ?? 'that page')}.`,
  };
}

/** Would the kernel let this draft fail? */
function mayFail(draft: FindingDraft): boolean {
  return draft.verdict === FAIL && draft.via !== CLASSIFIED;
}

/**
 * The finding every candidate page supports, or `null` when one of them does
 * not. A link that may lead to several pages is only at fault if each would be.
 * The weakest draft speaks for all of them, so an undecided candidate never
 * lends its finding the failing power of a decided one.
 */
export function findingForEvery<Draft extends FindingDraft>(
  candidates: readonly PageEvidence[],
  draftFor: (page: PageEvidence) => Draft | null,
): Draft | null {
  const drafts: Draft[] = [];
  for (const page of candidates) {
    const draft = draftFor(page);
    if (draft === null) return null;
    drafts.push(draft);
  }
  return drafts.find((draft) => !mayFail(draft)) ?? drafts[0] ?? null;
}
