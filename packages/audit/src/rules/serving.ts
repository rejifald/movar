/**
 * **Family C — serving behaviour.** The response matrix: the same URL fetched N
 * times varying only `Accept-Language`, everything else identical. This family
 * cannot run on static evidence at all, and says so rather than passing.
 *
 * Every rule here is `observed`-grounded: the witness is an HTTP fact — byte
 * identity, a response header, a per-vantage difference — never a judgement
 * about prose. Two of them (`core/serving-header-partial`,
 * `core/serving-declared-never-served`) must additionally answer "what language
 * was this response in?", so they are **hybrid**: they prefer the response's own
 * `<html lang>` and record `via: 'declared'`, and fall back to the classifier
 * with `via: 'classified'` plus a denominator, which the kernel then strips of
 * failing power.
 *
 * Three invariants are load-bearing here:
 *
 * 1. **`core/serving-header-ignored` needs no language determination at all.**
 *    Byte identity across ≥2 `Accept-Language` values is a fact the site cannot
 *    dispute. It touches neither `<html lang>` nor the classifier, and that is
 *    what makes it the most defensible finding the tool produces.
 * 2. **A leg is (url, vantage, cookieState).** That is exactly how
 *    `matrixLegKey` in `capability.ts` decided this evidence *has* a matrix, and
 *    re-deriving it differently would let a rule adjudicate a group the
 *    capability never admitted.
 * 3. **A vantage's country is a claim.** `core/serving-decided-by-ip` words
 *    every finding so an unverified claim reads as a claim — `Vantage.country`
 *    is `{ claimed, verified? }` by design.
 *
 * @see ../../../../docs/movar-audit-rules.md
 */

import type { Capability } from '../capability';
import type { DeclaredReading, Determination, ResponseReading } from '../response-reading';
import {
  declaredByVantage,
  isDeclaredReading,
  mergedDenominator,
  readResponses,
  servedLanguage,
  weakestVia,
} from '../response-reading';
import { matrixLegKey, NO_PREFERENCE_KEY } from '../capability';
import { INVENTORY_LISTS } from '../list-cut';
import type { Classifier } from '../classifier';
import type { Evidence, PageEvidence, ProbeEvidence, Vantage } from '../evidence';
import { BODY_CEILING_MIB } from '../evidence';
import { siteInventory } from '../inventory';
import type { EvidenceRef, FindingDraft, GroundedFindingDraft, Via } from '../finding';
import { pageRef } from '../finding';
import { quoted, quotedList, quotedUrl } from '../quote';
import type { CoreRule, RuleFamily, RuleOutcome } from '../rule';
import { findings, notApplicable, pass } from '../rule';

const HTTP_ONLY: readonly Capability[] = ['http'];
const MATRIX_ONLY: readonly Capability[] = ['matrix'];
const MULTI_VANTAGE_ONLY: readonly Capability[] = ['multi-vantage'];

const OBSERVED = 'observed' as const;
const SITE = 'site' as const;
/** Findings name one URL, even though the matrix rules run once for the run. */
const PAGE_SCOPE = 'page' as const;
const FAIL = 'fail' as const;
const WARN = 'warn' as const;
const INFO = 'info' as const;
const CLASSIFIED = 'classified' as const;

/** ≥2 of anything is what every differential question needs. */
const DIFFERENTIAL_MINIMUM = 2;

const VARY_HEADER = 'vary';
const ACCEPT_LANGUAGE_FIELD = 'accept-language';
const ANY_FIELD = '*';

const NO_HASHES =
  'the collector recorded no response body hashes, so byte identity cannot be asserted';

/* -------------------------------------------------------------------------- */
/* Evidence plumbing                                                          */
/* -------------------------------------------------------------------------- */

function probeRef(probe: ProbeEvidence): EvidenceRef {
  return { kind: 'probe', probeId: probe.id };
}

/* -------------------------------------------------------------------------- */
/* Grouping — the matrix leg, exactly as `capability.ts` defines it            */
/* -------------------------------------------------------------------------- */

/**
 * Everything a matrix leg holds identical while `Accept-Language` varies.
 * The kernel's own definition, imported rather than mirrored: a rule that
 * grouped probes any other way would adjudicate a set `matrix` never admitted.
 */
const legKey = matrixLegKey;

/** Everything held identical while the *vantage* varies. The geo mirror of {@link legKey}. */
function vantageLegKey(probe: ProbeEvidence): string {
  return `${probe.url} ${headerKey(probe)} ${probe.cookieState}`;
}

/** The no-preference leg needs a key of its own; `capability.ts` uses the same sentinel. */
function headerKey(probe: ProbeEvidence): string {
  return probe.acceptLanguage ?? NO_PREFERENCE_KEY;
}

/** How the report says what a probe asked for. */
function headerLabel(probe: ProbeEvidence): string {
  return probe.acceptLanguage === null
    ? 'no Accept-Language'
    : `Accept-Language: ${probe.acceptLanguage}`;
}

function groupProbes(
  probes: readonly ProbeEvidence[],
  key: (probe: ProbeEvidence) => string,
): readonly (readonly ProbeEvidence[])[] {
  const groups = new Map<string, ProbeEvidence[]>();
  for (const probe of probes) {
    const group = groups.get(key(probe));
    if (group === undefined) groups.set(key(probe), [probe]);
    else group.push(probe);
  }
  return [...groups.values()];
}

function distinct(values: readonly string[]): readonly string[] {
  return [...new Set(values)];
}

/** The groups that actually are a matrix: one leg, ≥2 different header values. */
function matrixLegs(probes: readonly ProbeEvidence[]): readonly (readonly ProbeEvidence[])[] {
  return groupProbes(probes, legKey).filter(
    (leg) => distinct(leg.map(headerKey)).length >= DIFFERENTIAL_MINIMUM,
  );
}

/** The URL a leg is about. Every probe in a leg shares it by construction. */
function legUrl(leg: readonly ProbeEvidence[]): string {
  return leg[0]?.url ?? '';
}

/* -------------------------------------------------------------------------- */
/* The declared inventory                                                     */
/* -------------------------------------------------------------------------- */

/**
 * The language inventory, per the catalogue's definition: the union of what the
 * site **declares**. The derivation lives in `../inventory` because family B
 * adjudicates it and family F turns on it — one definition, or three families
 * answer "what did this site promise?" differently.
 */
function declaredInventory(pages: readonly PageEvidence[]): ReadonlySet<string> {
  return siteInventory(pages).languages;
}

/* -------------------------------------------------------------------------- */
/* The hybrid seam: what language did this response serve?                    */
/* -------------------------------------------------------------------------- */

/** The parenthetical that keeps a classified summary honest about its source. */
function viaNote(via: Via): string {
  return via === CLASSIFIED
    ? ' (served language read from sampled text — the response declares none)'
    : '';
}

/** A response reading with its served language decided, by the classifier where it must. */
interface ProbeReading extends ResponseReading {
  readonly served: Determination | null;
}

function readLeg(
  leg: readonly ProbeEvidence[],
  pages: readonly PageEvidence[],
  classify: Classifier,
): readonly ProbeReading[] {
  return readResponses(pages, leg).map((reading) => ({
    ...reading,
    served: servedLanguage(reading.page, classify),
  }));
}

/** The readings that asked for a language the site declared, and got an answer. */
function adjudicableReadings(
  readings: readonly ProbeReading[],
  inventory: ReadonlySet<string>,
): readonly ProbeReading[] {
  return readings.filter(
    (reading) =>
      reading.requested !== null && inventory.has(reading.requested) && reading.served !== null,
  );
}

function readingRefs(readings: readonly ResponseReading[]): readonly EvidenceRef[] {
  return readings.flatMap((reading) => [
    probeRef(reading.probe),
    ...(reading.page === null ? [] : [pageRef(reading.page)]),
  ]);
}

function determinationsOf(readings: readonly ProbeReading[]): readonly Determination[] {
  return readings.flatMap((reading) => (reading.served === null ? [] : [reading.served]));
}

/** Everything a hybrid finding carries except the grounding fields the seam owns. */
type HybridBase = Omit<GroundedFindingDraft, 'grounding' | 'via' | 'denominator'>;

/** Assemble a hybrid draft, attaching the denominator the kernel will demand. */
function hybridDraft(base: HybridBase, determinations: readonly Determination[]): FindingDraft {
  const via = weakestVia(determinations);
  const denominator = mergedDenominator(determinations);
  return {
    ...base,
    grounding: OBSERVED,
    via,
    ...(denominator === undefined ? {} : { denominator }),
  };
}

/* -------------------------------------------------------------------------- */
/* C1 — core/serving-default-language                                         */
/* -------------------------------------------------------------------------- */

/**
 * Why the collector holds no document for this request through its own choice,
 * or `null` when what the response carried was read.
 */
function leftUnread(probe: ProbeEvidence): string | null {
  if (probe.bodyTruncated === true) {
    return `answered ${probe.status} with a body over the ${BODY_CEILING_MIB} MiB the collector reads, so it was not read`;
  }
  if (probe.refused !== undefined) {
    return 'led to a destination the collector does not request, so no page was read';
  }
  return probe.redirectChainTruncated === true
    ? 'led to a redirect chain the collector stopped following, so no page was read'
    : null;
}

function defaultLanguageSummary({ probe, declared }: ResponseReading): string {
  const asked = `With no Accept-Language stated, ${quotedUrl(probe.url)}`;
  if (declared !== null) {
    return `${asked} answered ${probe.status} and declared <html lang="${quoted(declared.tag)}"> (${quoted(declared.language)}) — the default every other serving finding reads against.`;
  }
  const unread = leftUnread(probe);
  return unread === null
    ? `${asked} answered ${probe.status} with a response that declares no page language, so the default cannot be read from the site's own markup.`
    : `${asked} ${unread}: the default was not observed.`;
}

function defaultLanguageFinding(reading: ResponseReading): FindingDraft {
  const { probe } = reading;
  return {
    grounding: OBSERVED,
    verdict: INFO,
    scope: PAGE_SCOPE,
    subject: { url: probe.url },
    evidence: readingRefs([reading]),
    summary: defaultLanguageSummary(reading),
  };
}

const servingDefaultLanguage: CoreRule<'site'> = {
  id: 'core/serving-default-language',
  title: 'What language loads with no stated preference',
  capabilities: HTTP_ONLY,
  grounding: OBSERVED,
  scope: SITE,
  run(ctx) {
    const noPreference = ctx.probes.filter((probe) => probe.acceptLanguage === null);
    if (noPreference.length === 0) {
      return notApplicable(
        'every probe stated an Accept-Language, so the run observed no no-preference leg',
      );
    }
    return findings(readResponses(ctx.pages, noPreference).map(defaultLanguageFinding));
  },
};

/* -------------------------------------------------------------------------- */
/* C2 — core/serving-header-ignored                                           */
/* -------------------------------------------------------------------------- */

/** Byte identity is only assertable when every probe in the leg carries a hash. */
function isHashed(leg: readonly ProbeEvidence[]): boolean {
  return leg.every((probe) => probe.bodyHash !== undefined);
}

function bodyHashes(leg: readonly ProbeEvidence[]): readonly string[] {
  return leg.flatMap((probe) => (probe.bodyHash === undefined ? [] : [probe.bodyHash]));
}

function headerIgnoredFinding(
  leg: readonly ProbeEvidence[],
  inventory: ReadonlySet<string>,
): FindingDraft {
  const headers = distinct(leg.map(headerLabel));
  return {
    grounding: OBSERVED,
    verdict: FAIL,
    scope: PAGE_SCOPE,
    subject: { url: legUrl(leg) },
    evidence: leg.map(probeRef),
    summary: `${quotedUrl(legUrl(leg))} returned a byte-identical response body for all ${headers.length} header values tested (${headers.join(', ')}), while the site declares ${inventory.size} languages (${quotedList(inventory)}).`,
  };
}

const servingHeaderIgnored: CoreRule<'site'> = {
  id: 'core/serving-header-ignored',
  title: 'Responses are byte-identical across every header value, with >1 declared',
  capabilities: MATRIX_ONLY,
  grounding: OBSERVED,
  reads: INVENTORY_LISTS,
  scope: SITE,
  run(ctx) {
    const inventory = declaredInventory(ctx.pages);
    if (inventory.size < DIFFERENTIAL_MINIMUM) {
      return notApplicable(
        'the site declares fewer than two languages, so one response body for every header is not a broken promise',
      );
    }
    const legs = matrixLegs(ctx.probes).filter(isHashed);
    if (legs.length === 0) return notApplicable(NO_HASHES);

    const drafts = legs
      .filter((leg) => distinct(bodyHashes(leg)).length === 1)
      .map((leg) => headerIgnoredFinding(leg, inventory));
    return drafts.length === 0 ? pass() : findings(drafts);
  },
};

/**
 * The walk `core/serving-header-partial` and `core/serving-declared-never-served`
 * both do: derive the site's declared inventory once, then
 * visit every matrix leg's raw readings. `adjudicate` returns `null` for a leg
 * that answers neither rule's question, or the (possibly empty) drafts a leg
 * that *is* adjudicable produced — the two counters both rules report against
 * (`adjudicated` legs, cited `drafts`) are accumulated here so neither rule
 * has to restate the loop shape around its own decision.
 */
function walkMatrixLegs(
  pages: readonly PageEvidence[],
  probes: readonly ProbeEvidence[],
  classify: Classifier,
  adjudicate: (
    leg: readonly ProbeEvidence[],
    readings: readonly ProbeReading[],
    inventory: ReadonlySet<string>,
  ) => readonly FindingDraft[] | null,
): { readonly adjudicated: number; readonly drafts: readonly FindingDraft[] } {
  const inventory = declaredInventory(pages);
  const drafts: FindingDraft[] = [];
  let adjudicated = 0;
  for (const leg of matrixLegs(probes)) {
    const readings = readLeg(leg, pages, classify);
    const result = adjudicate(leg, readings, inventory);
    if (result === null) continue;
    adjudicated += 1;
    drafts.push(...result);
  }
  return { adjudicated, drafts };
}

/* -------------------------------------------------------------------------- */
/* C3 — core/serving-header-partial (hybrid)                                  */
/* -------------------------------------------------------------------------- */

function isHonoured(reading: ProbeReading): boolean {
  if (reading.served === null || reading.requested === null) return false;
  return reading.served.language === reading.requested;
}

function requestedList(readings: readonly ProbeReading[]): string {
  return quotedList(distinct(readings.map((reading) => reading.requested ?? '')));
}

function headerPartialFinding(
  leg: readonly ProbeEvidence[],
  honoured: readonly ProbeReading[],
  ignored: readonly ProbeReading[],
): FindingDraft {
  const cited = [...honoured, ...ignored];
  const example = ignored[0];
  const served = example?.served?.language ?? 'another language';
  return hybridDraft(
    {
      verdict: FAIL,
      scope: PAGE_SCOPE,
      subject: { url: legUrl(leg) },
      evidence: readingRefs(cited),
      summary: `At ${quotedUrl(legUrl(leg))} the header was honoured for ${requestedList(honoured)} and ignored for ${requestedList(ignored)} — asking for ${quoted(example?.requested ?? '')} was answered in ${quoted(served)}${viaNote(weakestVia(determinationsOf(cited)))}.`,
    },
    determinationsOf(cited),
  );
}

const RESPONSE_UNREAD =
  'the collector did not read every response of the matrix, so a language it never saw may have been served';

/** Finding nothing is a `pass` only when every response of the matrix was read. */
function matrixOutcome(
  probes: readonly ProbeEvidence[],
  drafts: readonly FindingDraft[],
): RuleOutcome {
  if (drafts.length > 0) return findings(drafts);
  const unread = matrixLegs(probes).some((leg) => leg.some((probe) => leftUnread(probe) !== null));
  return unread ? notApplicable(RESPONSE_UNREAD) : pass();
}

const servingHeaderPartial: CoreRule<'site'> = {
  id: 'core/serving-header-partial',
  title: 'Some declared languages honoured, others silently ignored',
  capabilities: MATRIX_ONLY,
  grounding: OBSERVED,
  hybrid: true,
  reads: INVENTORY_LISTS,
  scope: SITE,
  run(ctx) {
    const { adjudicated, drafts } = walkMatrixLegs(
      ctx.pages,
      ctx.probes,
      ctx.classify,
      (leg, rawReadings, inventory) => {
        const readings = adjudicableReadings(rawReadings, inventory);
        if (readings.length < DIFFERENTIAL_MINIMUM) return null;
        const honoured = readings.filter(isHonoured);
        const ignored = readings.filter((reading) => !isHonoured(reading));
        if (honoured.length === 0 || ignored.length === 0) return [];
        return [headerPartialFinding(leg, honoured, ignored)];
      },
    );

    if (adjudicated === 0) {
      return notApplicable(
        'no leg asked for two or more declared languages and got a language back, so there is no partial split to report',
      );
    }
    return matrixOutcome(ctx.probes, drafts);
  },
};

/* -------------------------------------------------------------------------- */
/* C4 — core/serving-declared-never-served (hybrid)                           */
/* -------------------------------------------------------------------------- */

function neverServedFinding(
  leg: readonly ProbeEvidence[],
  language: string,
  askers: readonly ProbeReading[],
): FindingDraft {
  const determinations = determinationsOf(askers);
  // What the askers got, not what the whole leg served: a language only another
  // request was answered in is not part of this accusation.
  const answers = distinct(determinations.map((determination) => determination.language));
  return hybridDraft(
    {
      verdict: FAIL,
      scope: PAGE_SCOPE,
      subject: { url: legUrl(leg) },
      evidence: readingRefs(askers),
      summary: `The site declares a ${quoted(language)} version, but ${quotedUrl(legUrl(leg))} never served ${quoted(language)} under any header tested: the ${askers.length} request(s) that asked for it were answered in ${quotedList(answers)}${viaNote(weakestVia(determinations))}.`,
    },
    determinations,
  );
}

/** Only a language the matrix actually asked for can be said to be never served. */
function neverServedLanguages(
  readings: readonly ProbeReading[],
  inventory: ReadonlySet<string>,
): readonly string[] {
  // An unread response may have been in the language, so "never" cannot be said.
  if (readings.some((r) => r.probe.bodyTruncated === true)) return [];
  const served = new Set(readings.flatMap((r) => (r.served === null ? [] : [r.served.language])));
  const asked = new Set(readings.flatMap((r) => (r.requested === null ? [] : [r.requested])));
  return [...asked].filter((language) => inventory.has(language) && !served.has(language));
}

const servingDeclaredNeverServed: CoreRule<'site'> = {
  id: 'core/serving-declared-never-served',
  title: 'A declared language is never served under any header',
  capabilities: MATRIX_ONLY,
  grounding: OBSERVED,
  hybrid: true,
  reads: INVENTORY_LISTS,
  scope: SITE,
  run(ctx) {
    const { adjudicated, drafts } = walkMatrixLegs(
      ctx.pages,
      ctx.probes,
      ctx.classify,
      (leg, readings, inventory) => {
        const answered = readings.filter((reading) => reading.served !== null);
        if (answered.length === 0) return null;
        const legDrafts: FindingDraft[] = [];
        for (const language of neverServedLanguages(readings, inventory)) {
          const askers = answered.filter((reading) => reading.requested === language);
          if (askers.length === 0) continue;
          legDrafts.push(neverServedFinding(leg, language, askers));
        }
        return legDrafts;
      },
    );

    if (adjudicated === 0) {
      return notApplicable(
        'no matrix leg produced a response whose language could be determined, so nothing can be said to be never served',
      );
    }
    return matrixOutcome(ctx.probes, drafts);
  },
};

/* -------------------------------------------------------------------------- */
/* C5 — core/serving-vary-missing                                             */
/* -------------------------------------------------------------------------- */

/** HTTP header names are case-insensitive; a collector may record any casing. */
function headerValue(headers: Readonly<Record<string, string>>, name: string): string | null {
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === name) return value;
  }
  return null;
}

function variesOnAcceptLanguage(probe: ProbeEvidence): boolean {
  const vary = headerValue(probe.responseHeaders, VARY_HEADER);
  if (vary === null) return false;
  return vary.split(',').some((field) => {
    const name = field.trim().toLowerCase();
    return name === ACCEPT_LANGUAGE_FIELD || name === ANY_FIELD;
  });
}

function varyMissingFinding(
  leg: readonly ProbeEvidence[],
  uncached: readonly ProbeEvidence[],
): FindingDraft {
  return {
    grounding: OBSERVED,
    verdict: FAIL,
    scope: PAGE_SCOPE,
    subject: { url: legUrl(leg) },
    evidence: uncached.map(probeRef),
    summary: `${quotedUrl(legUrl(leg))} returned ${distinct(bodyHashes(leg)).length} different response bodies across ${leg.length} Accept-Language values, and ${uncached.length} of them carried no Vary: Accept-Language — a shared cache will serve one visitor's language to everyone behind it.`,
  };
}

const servingVaryMissing: CoreRule<'site'> = {
  id: 'core/serving-vary-missing',
  title: 'Response varies by Accept-Language without Vary: Accept-Language',
  capabilities: MATRIX_ONLY,
  grounding: OBSERVED,
  scope: SITE,
  run(ctx) {
    const legs = matrixLegs(ctx.probes).filter(isHashed);
    if (legs.length === 0) return notApplicable(NO_HASHES);

    const varying = legs.filter((leg) => distinct(bodyHashes(leg)).length >= DIFFERENTIAL_MINIMUM);
    if (varying.length === 0) {
      return notApplicable(
        'the response body did not change with Accept-Language, so Vary: Accept-Language is not required',
      );
    }

    const drafts = varying.flatMap((leg) => {
      const uncached = leg.filter((probe) => !variesOnAcceptLanguage(probe));
      return uncached.length === 0 ? [] : [varyMissingFinding(leg, uncached)];
    });
    return drafts.length === 0 ? pass() : findings(drafts);
  },
};

/* -------------------------------------------------------------------------- */
/* C6 — core/serving-decided-by-ip                                            */
/* -------------------------------------------------------------------------- */

/**
 * How the report names a vantage. `Vantage.country` is a **claim**: an
 * unverified one is written as a claim, and a finding never asserts the country
 * a probe egressed from unless the collector confirmed it.
 */
function vantageLabel(vantage: Vantage): string {
  const { country } = vantage;
  if (country === undefined) return `vantage "${vantage.id}" (no country claimed)`;
  if (country.verified === true) {
    return `vantage "${vantage.id}" (egress country verified as ${country.claimed})`;
  }
  return `vantage "${vantage.id}" (claims country ${country.claimed}, unverified)`;
}

/**
 * The first two readings whose **language** differs — the pair that actually
 * demonstrates the claim, which need not be the first two positionally.
 *
 * A leg qualifies because *some* two of its readings disagree; with three or
 * more vantages that pair can sit anywhere. Selecting by position instead let
 * the rule publish a `fail` whose own summary quoted one language twice —
 * accusing a site of geo-routing while showing no difference at all. This is
 * the single gate: nothing else re-derives "does this leg disagree?", so the
 * admission test and the cited pair cannot drift apart again.
 */
function differingPair(
  readings: readonly DeclaredReading[],
): readonly [DeclaredReading, DeclaredReading] | null {
  for (const [index, first] of readings.entries()) {
    const second = readings
      .slice(index + 1)
      .find((other) => other.declared.language !== first.declared.language);
    if (second !== undefined) return [first, second];
  }
  return null;
}

function decidedByIpFinding(readings: readonly DeclaredReading[]): FindingDraft | null {
  const pair = differingPair(readings);
  if (pair === null) return null;
  const [first, second] = pair;
  return {
    grounding: OBSERVED,
    verdict: FAIL,
    scope: PAGE_SCOPE,
    subject: { url: first.probe.url },
    evidence: readings.map((reading) => probeRef(reading.probe)),
    summary: `At ${quotedUrl(first.probe.url)} under an identical ${headerLabel(first.probe)}, ${vantageLabel(first.probe.vantage)} received <html lang="${quoted(first.declared.tag)}"> and ${vantageLabel(second.probe.vantage)} received <html lang="${quoted(second.declared.tag)}"> — the served language follows the network location, not the stated header.`,
  };
}

const servingDecidedByIp: CoreRule<'site'> = {
  id: 'core/serving-decided-by-ip',
  title: 'Identical headers, different languages per vantage',
  capabilities: MULTI_VANTAGE_ONLY,
  grounding: OBSERVED,
  scope: SITE,
  run(ctx) {
    const legs = groupProbes(ctx.probes, vantageLegKey);
    const comparable = legs
      .map((leg) => declaredByVantage(readResponses(ctx.pages, leg)))
      .filter((readings) => readings.length >= DIFFERENTIAL_MINIMUM);
    if (comparable.length === 0) {
      return notApplicable(
        'no URL was fetched from two vantages under one header with a declared language on both responses',
      );
    }

    // A leg with no differing pair yields no draft, so `differingPair` is both
    // the admission test and the citation — never two tests that can disagree.
    const drafts = comparable.flatMap((readings) => {
      const draft = decidedByIpFinding(readings);
      return draft === null ? [] : [draft];
    });
    return drafts.length === 0 ? pass() : findings(drafts);
  },
};

/* -------------------------------------------------------------------------- */
/* C7 — core/serving-cookie-overrides-header                                  */
/* -------------------------------------------------------------------------- */

/** A cold/warm pair of one URL, one vantage, one explicit header. */
function cookiePairKey(probe: ProbeEvidence): string {
  return `${probe.url} ${probe.vantage.id} ${headerKey(probe)}`;
}

function cookieOverrideFinding(
  cold: DeclaredReading,
  warm: DeclaredReading,
  requested: string,
): FindingDraft {
  return {
    grounding: OBSERVED,
    verdict: WARN,
    scope: PAGE_SCOPE,
    subject: { url: warm.probe.url },
    evidence: [probeRef(cold.probe), probeRef(warm.probe)],
    summary: `At ${quotedUrl(warm.probe.url)}, ${headerLabel(warm.probe)} was honoured on a cold request (<html lang="${quoted(cold.declared.tag)}">) and answered with <html lang="${quoted(warm.declared.tag)}"> once a language cookie was present — a stored cookie is taking precedence over the stated ${quoted(requested)} preference.`,
  };
}

/** The one cold/warm pair a key resolves to, when both halves exist and disagree. */
function cookieOverrideDraft(
  group: readonly ProbeEvidence[],
  pages: readonly PageEvidence[],
): FindingDraft | null {
  const readings = readResponses(pages, group);
  const cold = readings.find(({ probe }) => probe.cookieState === 'cold');
  const warm = readings.find(({ probe }) => probe.cookieState === 'warm');
  if (cold === undefined || warm === undefined) return null;
  if (!isDeclaredReading(cold) || !isDeclaredReading(warm)) return null;
  const { requested } = warm;
  if (requested === null) return null;
  // The header must have worked cold, or the defect is that it never worked —
  // core/serving-header-ignored and core/serving-header-partial own that case.
  if (cold.declared.language !== requested || warm.declared.language === requested) return null;
  return cookieOverrideFinding(cold, warm, requested);
}

/**
 * Why this run held no warm reading — and the two answers describe two
 * different runs.
 *
 * A cold run never asked for one, which is the ADR §4 default and says nothing
 * whatever about the site. A run whose posture is `warm` did ask, and the leg
 * produced no adjudicable probe anyway: it met a challenge interstitial, failed
 * in transport, or ran out of budget behind the cold matrix. Reporting that one
 * as "every probe in this run was cold" would hand the collector's own luck to
 * the operator as their choice, and quietly retire a rule they opted into.
 *
 * `NetworkSource.cookies` is the only place that difference survives, which is
 * the whole reason the posture is recorded rather than derived: every probe the
 * run *kept* is cold either way.
 */
function noWarmLegReason(evidence: Evidence): string {
  const { source } = evidence;
  if (source.kind === 'network' && source.cookies === 'warm') {
    return 'this run asked for a warm cookie leg, and no warm probe survived to be adjudicated';
  }
  return 'every probe in this run was cold, and a warm cookie leg is an opt-in this run did not carry';
}

const servingCookieOverridesHeader: CoreRule<'site'> = {
  id: 'core/serving-cookie-overrides-header',
  title: 'A warm language cookie overrides an explicit header preference',
  capabilities: MATRIX_ONLY,
  grounding: OBSERVED,
  scope: SITE,
  run(ctx) {
    // Cold by default: a warm leg is an operator opt-in, stamped in the
    // evidence. Without one there is no cookie to observe — `not-applicable`,
    // never a pass and never a fail.
    const warm = ctx.probes.filter((probe) => probe.cookieState === 'warm');
    if (warm.length === 0) return notApplicable(noWarmLegReason(ctx.evidence));

    const explicit = ctx.probes.filter((probe) => probe.acceptLanguage !== null);
    const drafts = groupProbes(explicit, cookiePairKey).flatMap((group) => {
      const draft = cookieOverrideDraft(group, ctx.pages);
      return draft === null ? [] : [draft];
    });
    return drafts.length === 0 ? pass() : findings(drafts);
  },
};

/** Family C — the `Accept-Language` response matrix, `Vary`, and the geo override. */
export const servingFamily: RuleFamily = {
  id: 'C. Serving',
  title: 'Serving behaviour — the Accept-Language response matrix',
  rules: [
    servingDefaultLanguage,
    servingHeaderIgnored,
    servingHeaderPartial,
    servingDeclaredNeverServed,
    servingVaryMissing,
    servingDecidedByIp,
    servingCookieOverridesHeader,
  ],
};
