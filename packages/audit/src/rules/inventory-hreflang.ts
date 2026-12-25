/**
 * **Family B — the hreflang mechanism.** Eight of the family's fifteen rules:
 * whether a page's own `hreflang` set is internally consistent, reciprocated
 * across the site, and resolves to real, correctly-served pages. The
 * remaining seven (`core/inventory-*`, `core/picker-*`) live in a sibling
 * file this one has no contact with.
 *
 * All eight are `declared`-grounded. `core/hreflang-target-wrong-language` is
 * the family's one hybrid: it prefers the target page's own `<html lang>`,
 * asking the classifier only when that is absent, and its classifier-answered
 * findings carry `via: 'classified'` so the kernel strips their failing power.
 *
 * Target resolution never fetches. A declared `href` is matched against
 * {@link RuleContext.pages} — the page set the collector already produced,
 * whether that came free from a filesystem build or from following a
 * declared target over the network (`traversal`). A target matching nothing
 * in that set is unresolvable; that is a finding, never a probe.
 *
 * @see ../../../../docs/movar-audit-rules.md — family B
 */

import { declaredLanguageOf, isWellFormedBCP47, presentLang } from '../bcp47';
import { STATIC_ONLY, SITE_ONLY, TRAVERSAL_ONLY } from '../capability';
import type { Classifier } from '../classifier';
import type { AlternateLink, EvidenceSource, PageEvidence, ProbeEvidence } from '../evidence';
import type { EvidenceRef, FindingSubject, GroundedFindingDraft } from '../finding';
import { nodeRef, pageRef, subjectOf } from '../finding';
import { alternateLanguage, X_DEFAULT } from '../inventory';
import type { Locator } from '../locator';
import { declaredLocator, locatorOf, sameLocation, tryUrl } from '../locator';
import { listWasCut } from '../list-cut';
import { quoted, quotedUrl, quotedUrlList } from '../quote';
import {
  findingForEvery,
  isTargetReached,
  pagesReachedBehindLink,
  pagesToJudgeBehindLink,
  probesBehindLink,
  targetLeftUnread,
  throughRedirect,
} from '../response-reading';
import type { CoreRule, Rule, RuleContext, RuleOutcome } from '../rule';
import { findings, notApplicable, pass } from '../rule';
import type { DominantLanguage } from '../text-samples';
import {
  classifiablePageLanguage,
  dominantSampleLanguage,
  MAX_CITED_PASSAGES,
} from '../text-samples';

const DECLARED = 'declared' as const;
const PAGE = 'page' as const;
const SITE = 'site' as const;
const FAIL = 'fail' as const;
const WARN = 'warn' as const;

const NO_ALTERNATES = 'the page declares no hreflang alternates';
const ALTERNATES_CUT =
  "the collector kept only part of this page's alternates, so none can be called missing";
const CHAIN_NEVER_FINISHED =
  'the collector did not request or read a declared target, or stopped following its redirects ' +
  'at a ceiling of its own, so whether it resolves was never observed';
const HTTP_STATUS_NOT_FOUND = 404;

/**
 * Resolution is the kernel's (`../locator`), not this file's: three other
 * families follow declared targets and all four must agree on what "the same
 * page" means. A local copy here missed directory-index normalization, so
 * `/uk/index.html` did not match a declared `/uk/` on filesystem evidence.
 *
 * The **base** a declared href resolves against is the kernel's for the same
 * reason (`declaredLocator`): a wrapper here passed `page.url`, which a page
 * read off disk does not have, so every relative alternate on a build fell
 * back to the site-root reading this file already had fixed for network
 * evidence.
 *
 * These wrappers only tolerate `null` — a fragment-only or empty href declares
 * no target — so the call sites below stay readable.
 */
function sameLocator(one: Locator | null, other: Locator | null): boolean {
  return one !== null && other !== null && sameLocation(one, other);
}

function ownLocator(page: PageEvidence): Locator | null {
  return locatorOf(page);
}

function locatorLabel(page: PageEvidence): string {
  return quotedUrl(page.url ?? page.path ?? 'this page');
}

function subjectAndEvidence(
  page: PageEvidence,
  alt: AlternateLink,
): { readonly subject: FindingSubject; readonly evidence: readonly EvidenceRef[] } {
  return {
    subject: subjectOf(page, alt.nodePath),
    evidence: alt.nodePath === undefined ? [pageRef(page)] : [nodeRef(page, alt.nodePath)],
  };
}

/**
 * The warning that a page's alternates lack an entry, unless the collector kept
 * only part of them.
 */
function missingAlternate(page: PageEvidence, summary: string): RuleOutcome {
  if (listWasCut(page, 'alternates')) return notApplicable(ALTERNATES_CUT);
  return findings([
    {
      grounding: DECLARED,
      verdict: WARN,
      subject: subjectOf(page),
      evidence: [pageRef(page)],
      summary,
    },
  ]);
}

const hreflangSelfMissing: CoreRule<'page'> = {
  id: 'core/hreflang-self-missing',
  title: 'No self-referential hreflang on a page that declares alternates',
  capabilities: STATIC_ONLY,
  grounding: DECLARED,
  scope: PAGE,
  run(ctx) {
    const { alternates } = ctx.page.document;
    if (alternates.length === 0) return notApplicable(NO_ALTERNATES);
    const own = ownLocator(ctx.page);
    if (own === null) return notApplicable('the page carries neither a URL nor a build path');
    const selfReferenced = alternates.some((alt) =>
      sameLocator(declaredLocator(ctx.page, alt.href), own),
    );
    if (selfReferenced) return pass();
    return missingAlternate(
      ctx.page,
      'This page declares hreflang alternates for other languages but none of them links back to this page itself, so it is missing from its own translation set.',
    );
  },
};

/** Does `page` declare the page at `locator`, at that address or at one that redirects there? */
function declaresLocator(ctx: RuleContext<'site'>, page: PageEvidence, locator: Locator): boolean {
  return page.document.alternates.some(
    (alt) =>
      sameLocator(declaredLocator(page, alt.href), locator) ||
      pagesReachedBehindLink(ctx.pages, ctx.probes, page, alt.href).some((reached) =>
        sameLocator(ownLocator(reached), locator),
      ),
  );
}

function notReciprocalDraft(source: PageEvidence, target: PageEvidence): GroundedFindingDraft {
  return {
    grounding: DECLARED,
    verdict: FAIL,
    subject: subjectOf(source),
    evidence: [pageRef(source), pageRef(target)],
    summary: `${locatorLabel(source)} declares an hreflang alternate to ${locatorLabel(target)}, but ${locatorLabel(target)} does not declare one back, so the pair is not reciprocal.`,
  };
}

/**
 * Whether a target declares `own` back, answered once per target: a set may name
 * the same page many times over. A cut list cannot show the link is missing.
 */
function returnLinkCheck(
  ctx: RuleContext<'site'>,
  own: Locator,
): (target: PageEvidence) => boolean {
  const answers = new Map<PageEvidence, boolean>();
  return (target) => {
    const known = answers.get(target);
    if (known !== undefined) return known;
    // The cut list first: it answers without following any of the target's links.
    const answer = listWasCut(target, 'alternates') || declaresLocator(ctx, target, own);
    answers.set(target, answer);
    return answer;
  };
}

const hreflangNotReciprocal: CoreRule<'site'> = {
  id: 'core/hreflang-not-reciprocal',
  title: 'An hreflang alternate is not declared back by its target',
  capabilities: SITE_ONLY,
  grounding: DECLARED,
  followsTargets: true,
  reads: ['alternates'],
  scope: SITE,
  run(ctx) {
    const drafts: GroundedFindingDraft[] = [];
    for (const source of ctx.pages) {
      const own = ownLocator(source);
      if (own === null) continue;
      const isDeclaredBack = returnLinkCheck(ctx, own);
      for (const alt of source.document.alternates) {
        const targetLocator = declaredLocator(source, alt.href);
        if (sameLocator(targetLocator, own)) continue; // a self-reference is trivially reciprocal
        const draft = findingForEvery(
          pagesToJudgeBehindLink(ctx.pages, ctx.probes, source, alt.href),
          (target) =>
            isDeclaredBack(target)
              ? null
              : throughRedirect(
                  notReciprocalDraft(source, target),
                  ctx.probes,
                  source,
                  alt.href,
                  target,
                ),
        );
        if (draft !== null) drafts.push(draft);
      }
    }
    return drafts.length === 0 ? pass() : findings(drafts);
  },
};

/** Groups by the *declared language*, not the literal string — `uk` and `uk-UA` name one code. */
function hreflangGroupKey(value: string): string {
  const trimmed = value.trim();
  return trimmed.toLowerCase() === X_DEFAULT ? X_DEFAULT : declaredLanguageOf(trimmed);
}

/** A stable dedup key. `null` — no declared target — is its own bucket. */
function locatorKey(locator: Locator | null): string {
  return locator === null ? 'none' : JSON.stringify([locator.host, locator.path]);
}

function groupByCode(
  alternates: readonly AlternateLink[],
): ReadonlyMap<string, readonly AlternateLink[]> {
  const byCode = new Map<string, AlternateLink[]>();
  for (const alt of alternates) {
    const key = hreflangGroupKey(alt.hreflang);
    const entries = byCode.get(key) ?? [];
    entries.push(alt);
    byCode.set(key, entries);
  }
  return byCode;
}

/** The distinct hrefs a code resolves to, de-duplicated by locator so a repeated identical link is not a conflict. */
function distinctTargets(page: PageEvidence, entries: readonly AlternateLink[]): readonly string[] {
  const seen = new Set<string>();
  const distinct: string[] = [];
  for (const entry of entries) {
    const key = locatorKey(declaredLocator(page, entry.href));
    if (seen.has(key)) continue;
    seen.add(key);
    distinct.push(entry.href);
  }
  return distinct;
}

function duplicateDraft(
  page: PageEvidence,
  code: string,
  entries: readonly AlternateLink[],
  targets: readonly string[],
): GroundedFindingDraft {
  const evidence: EvidenceRef[] = [pageRef(page)];
  for (const entry of entries.slice(0, MAX_CITED_PASSAGES)) {
    if (entry.nodePath !== undefined) evidence.push(nodeRef(page, entry.nodePath));
  }
  return {
    grounding: DECLARED,
    verdict: FAIL,
    subject: subjectOf(page),
    evidence,
    summary: `hreflang="${quoted(code)}" is declared ${entries.length} times on this page with different targets (${quotedUrlList(targets)}), so user agents cannot resolve which one is correct.`,
  };
}

const hreflangDuplicate: CoreRule<'page'> = {
  id: 'core/hreflang-duplicate',
  title: 'The same hreflang code is declared twice with different targets',
  capabilities: STATIC_ONLY,
  grounding: DECLARED,
  reads: ['alternates'],
  scope: PAGE,
  run(ctx) {
    const drafts: GroundedFindingDraft[] = [];
    for (const [code, entries] of groupByCode(ctx.page.document.alternates)) {
      const targets = distinctTargets(ctx.page, entries);
      if (targets.length > 1) drafts.push(duplicateDraft(ctx.page, code, entries, targets));
    }
    return drafts.length === 0 ? pass() : findings(drafts);
  },
};

function isMalformedHreflang(value: string): boolean {
  const trimmed = value.trim();
  return trimmed.toLowerCase() === X_DEFAULT ? false : !isWellFormedBCP47(trimmed);
}

const hreflangMalformed: CoreRule<'page'> = {
  id: 'core/hreflang-malformed',
  title: 'hreflang value is not a well-formed BCP-47 tag or x-default',
  capabilities: STATIC_ONLY,
  grounding: DECLARED,
  reads: ['alternates'],
  scope: PAGE,
  run(ctx) {
    const malformed = ctx.page.document.alternates.filter((alt) =>
      isMalformedHreflang(alt.hreflang),
    );
    if (malformed.length === 0) return pass();
    return findings(
      malformed.map((alt): GroundedFindingDraft => {
        const { subject, evidence } = subjectAndEvidence(ctx.page, alt);
        return {
          grounding: DECLARED,
          verdict: FAIL,
          subject,
          evidence,
          summary: `hreflang="${quoted(alt.hreflang)}" is not a well-formed BCP-47 language tag or "x-default", so user agents cannot resolve which language it declares.`,
        };
      }),
    );
  },
};

function isAbsoluteUrl(href: string): boolean {
  return tryUrl(href) !== null;
}

const hreflangTargetRelative: CoreRule<'page'> = {
  id: 'core/hreflang-target-relative',
  title: 'An hreflang target is not an absolute URL',
  capabilities: STATIC_ONLY,
  grounding: DECLARED,
  reads: ['alternates'],
  scope: PAGE,
  run(ctx) {
    const relative = ctx.page.document.alternates.filter((alt) => !isAbsoluteUrl(alt.href));
    if (relative.length === 0) return pass();
    return findings(
      relative.map((alt): GroundedFindingDraft => {
        const { subject, evidence } = subjectAndEvidence(ctx.page, alt);
        return {
          grounding: DECLARED,
          verdict: WARN,
          subject,
          evidence,
          summary: `The hreflang="${quoted(alt.hreflang)}" target "${quotedUrl(alt.href)}" is not an absolute URL, so search engines may fail to resolve it.`,
        };
      }),
    );
  },
};

function declaredLanguageCount(alternates: readonly AlternateLink[]): number {
  const codes = new Set<string>();
  for (const alt of alternates) {
    const language = alternateLanguage(alt);
    if (language !== null) codes.add(language);
  }
  return codes.size;
}

function hasXDefault(alternates: readonly AlternateLink[]): boolean {
  return alternates.some((alt) => alt.hreflang.trim().toLowerCase() === X_DEFAULT);
}

const hreflangXDefaultMissing: CoreRule<'page'> = {
  id: 'core/hreflang-x-default-missing',
  title: 'A multi-language page declares no x-default',
  capabilities: STATIC_ONLY,
  grounding: DECLARED,
  scope: PAGE,
  run(ctx) {
    const { alternates } = ctx.page.document;
    const languageCount = declaredLanguageCount(alternates);
    if (languageCount < 2 && listWasCut(ctx.page, 'alternates')) {
      return notApplicable(ALTERNATES_CUT);
    }
    if (languageCount < 2)
      return notApplicable('the page declares fewer than two hreflang languages');
    if (hasXDefault(alternates)) return pass();
    return missingAlternate(
      ctx.page,
      `This page declares hreflang for ${languageCount} languages but no x-default fallback, so a visitor whose language matches none of them has no defined destination.`,
    );
  },
};

function unresolvableDraft(
  page: PageEvidence,
  alt: AlternateLink,
  probe: ProbeEvidence | null,
): GroundedFindingDraft {
  const { subject, evidence } = subjectAndEvidence(page, alt);
  const probeRef: EvidenceRef[] = probe === null ? [] : [{ kind: 'probe', probeId: probe.id }];
  const detail =
    probe?.status === HTTP_STATUS_NOT_FOUND
      ? 'returned a 404 response'
      : 'is absent from the collected page set';
  return {
    grounding: DECLARED,
    verdict: FAIL,
    subject,
    evidence: [...evidence, ...probeRef],
    summary: `The hreflang="${quoted(alt.hreflang)}" target "${quotedUrl(alt.href)}" ${detail}, so the declared alternate cannot be reached.`,
  };
}

/**
 * A target the collector followed but never saw the end of.
 *
 * `redirectChainTruncated` marks a walk that stopped at a ceiling of the
 * collector's own — the hop cap, or the request budget running out mid-chain.
 * **One check covers both**, deliberately: the two ceilings share the one flag
 * precisely so a reader asks once, and a reader that asked about only one of
 * them would still accuse on the other. The target produced no page for the
 * same reason either way — nobody fetched the URL the last hop pointed at — so
 * "absent from the collected page set" would be a `declared` **fail** naming a
 * site for the operator's `--budget` or the collector's `maxHops`.
 *
 * `core/switch-bounces` already publishes that chain as an `observed` `warn`
 * naming the hops it did see, which is the honest statement; a `fail` beside it
 * is the same report contradicting itself, with the accusing half winning.
 */
function chainNeverFinished(probe: ProbeEvidence): boolean {
  return probe.redirectChainTruncated === true;
}

/**
 * The finding for a target with no collected page, or `null` when it was never
 * followed to its end, or the collector chose not to read it.
 */
function unreachedDraft(
  page: PageEvidence,
  alt: AlternateLink,
  allProbes: readonly ProbeEvidence[],
  source: EvidenceSource,
): GroundedFindingDraft | null {
  if (targetLeftUnread(source, page, alt.href)) return null;
  const probes = probesBehindLink(allProbes, page, alt.href);
  if (probes.some((probe) => chainNeverFinished(probe))) return null;
  // A 404 is quoted only from a request that got one.
  const notFound = probes.find((probe) => probe.status === HTTP_STATUS_NOT_FOUND);
  return unresolvableDraft(page, alt, notFound ?? probes[0] ?? null);
}

const hreflangTargetUnresolvable: CoreRule<'page'> = {
  id: 'core/hreflang-target-unresolvable',
  title: 'An hreflang target is absent from the collected page set',
  capabilities: TRAVERSAL_ONLY,
  grounding: DECLARED,
  reads: ['alternates'],
  scope: PAGE,
  run(ctx) {
    const { alternates } = ctx.page.document;
    if (alternates.length === 0) return notApplicable(NO_ALTERNATES);
    const own = ownLocator(ctx.page);
    const drafts: GroundedFindingDraft[] = [];
    let withheld = false;
    for (const alt of alternates) {
      if (own !== null && sameLocator(declaredLocator(ctx.page, alt.href), own)) continue;
      const promised = hreflangGroupKey(alt.hreflang);
      if (isTargetReached(ctx.pages, ctx.probes, ctx.page, alt.href, promised)) continue;
      const draft = unreachedDraft(ctx.page, alt, ctx.probes, ctx.evidence.source);
      if (draft === null) withheld = true;
      else drafts.push(draft);
    }
    if (drafts.length > 0) return findings(drafts);
    // Withholding must not become `pass`: that would say every declared target
    // resolves, of a page where one of them was never followed to its end.
    // `not-collected` is the kernel's word and no rule may speak it (see
    // `../rule.ts`), so the page reports what is true of it — there was nothing
    // here this rule could adjudicate — and the kernel folds that into
    // `pagesNotApplicable` rather than into a verdict about the site.
    return withheld ? notApplicable(CHAIN_NEVER_FINISHED) : pass();
  },
};

function declaredMismatchDraft(
  page: PageEvidence,
  alt: AlternateLink,
  target: PageEvidence,
  declared: string,
  served: string,
): GroundedFindingDraft {
  const { subject, evidence } = subjectAndEvidence(page, alt);
  return {
    grounding: DECLARED,
    verdict: FAIL,
    subject,
    evidence: [...evidence, pageRef(target)],
    summary: `The hreflang="${quoted(alt.hreflang)}" target declares <html lang> as ${quoted(served)}, not the ${quoted(declared)} the alternate promises, so it serves the wrong language.`,
  };
}

function classifiedMismatchDraft(
  page: PageEvidence,
  alt: AlternateLink,
  target: PageEvidence,
  declared: string,
  dominant: DominantLanguage,
): GroundedFindingDraft {
  const { subject, evidence } = subjectAndEvidence(page, alt);
  return {
    grounding: DECLARED,
    via: 'classified',
    verdict: FAIL,
    subject,
    evidence: [...evidence, pageRef(target)],
    summary: `The hreflang="${quoted(alt.hreflang)}" target carries no usable <html lang>; ${dominant.denominator.matched} of ${dominant.denominator.examined} text nodes on that page classified ${dominant.language}, not the declared ${declared}.`,
    denominator: dominant.denominator,
  };
}

/**
 * The hybrid: prefers the target's own declaration, asks the classifier only
 * when that is absent.
 *
 * `declared` (via {@link alternateLanguage}) is only for comparing against the
 * target's own declaration. The classifier branch recomputes its own
 * {@link classifiablePageLanguage} instead of reusing it — never compare a
 * declaration to a classifier verdict through the same normalization that
 * compares two declarations (see `bcp47.ts`).
 */
function wrongLanguageDraft(
  page: PageEvidence,
  classify: Classifier,
  alt: AlternateLink,
  target: PageEvidence,
  declared: string,
): GroundedFindingDraft | null {
  const tag = presentLang(target.document.htmlLang);
  if (tag !== null && isWellFormedBCP47(tag)) {
    const served = declaredLanguageOf(tag);
    return served === declared ? null : declaredMismatchDraft(page, alt, target, declared, served);
  }
  const declaredCode = classifiablePageLanguage(alt.hreflang);
  if (declaredCode === null) return null; // Movar ships no profile for this language — no evidence either way
  const dominant = dominantSampleLanguage(classify, target);
  if (dominant === null || dominant.language === declaredCode) return null;
  return classifiedMismatchDraft(page, alt, target, declaredCode, dominant);
}

const hreflangTargetWrongLanguage: CoreRule<'page'> = {
  id: 'core/hreflang-target-wrong-language',
  title: 'An hreflang target serves a language other than declared',
  capabilities: TRAVERSAL_ONLY,
  grounding: DECLARED,
  hybrid: true,
  followsTargets: true,
  reads: ['alternates'],
  scope: PAGE,
  run(ctx) {
    const { alternates } = ctx.page.document;
    if (alternates.length === 0) return notApplicable(NO_ALTERNATES);
    const drafts: GroundedFindingDraft[] = [];
    for (const alt of alternates) {
      const declared = alternateLanguage(alt);
      if (declared === null) continue; // x-default is routing, not a language
      // No page there at all is core/hreflang-target-unresolvable's job.
      const draft = findingForEvery(
        pagesToJudgeBehindLink(ctx.pages, ctx.probes, ctx.page, alt.href),
        (target) => {
          const found = wrongLanguageDraft(ctx.page, ctx.classify, alt, target, declared);
          return found === null
            ? null
            : throughRedirect(found, ctx.probes, ctx.page, alt.href, target);
        },
      );
      if (draft !== null) drafts.push(draft);
    }
    return drafts.length === 0 ? pass() : findings(drafts);
  },
};

/** Family B's hreflang-mechanism rules, in catalogue order. The caller assembles family B from this array plus the sibling inventory/picker rules. */
export const hreflangRules: readonly Rule[] = [
  hreflangSelfMissing,
  hreflangNotReciprocal,
  hreflangDuplicate,
  hreflangMalformed,
  hreflangTargetRelative,
  hreflangXDefaultMissing,
  hreflangTargetUnresolvable,
  hreflangTargetWrongLanguage,
];
