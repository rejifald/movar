import { describe, expect, it } from 'vitest';
import type { AlternateLink, PageEvidence, ProbeEvidence, Vantage } from '../evidence';
import type { RuleResult } from '../report';
import {
  CLAIMED_DE_VANTAGE,
  LOCAL_VANTAGE,
  makeDocument,
  makePage,
  makeProbe,
  networkEvidence,
  VERIFIED_UA_VANTAGE,
} from '../../test/fixtures';
import { COMPOSED_RULESET, resultFor, UK_ALTERNATE } from './ua.test-utils';

/**
 * Article 27 §6 is about what loads **by default**: the response to a request
 * that stated no preference and carried no cookies. A run asks one URL several
 * times, so most of its pages are answers to something else.
 */

const HOME = 'https://example.com.ua/';

function pageAt(
  id: string,
  htmlLang: string,
  alternates: readonly AlternateLink[] = [],
  url = HOME,
): PageEvidence {
  return makePage({ id, url, document: makeDocument({ htmlLang, alternates }) });
}

/** The probe a default response answers, unless the overrides say otherwise. */
function asked(pageId: string, overrides: Partial<ProbeEvidence> = {}): ProbeEvidence {
  return makeProbe({
    id: `probe-${pageId}`,
    pageId,
    url: HOME,
    acceptLanguage: null,
    ...overrides,
  });
}

function judge(
  rule: string,
  pages: readonly PageEvidence[],
  probes: readonly ProbeEvidence[],
): RuleResult {
  return resultFor(rule, networkEvidence(pages, probes), COMPOSED_RULESET);
}

/** {@link judge}, on a bundle that records the home page as what it was asked to audit. */
function judgeHome(
  rule: string,
  pages: readonly PageEvidence[],
  probes: readonly ProbeEvidence[],
): RuleResult {
  const evidence = networkEvidence(pages, probes);
  const source = { ...evidence.source, requestedUrls: [HOME] };
  return resultFor(rule, { ...evidence, source }, COMPOSED_RULESET);
}

const NOT_DEFAULT = 'ua/state-language-not-default';
const ABSENT = 'ua/state-language-absent';

describe('the two rules about what loads by default', () => {
  it('ua/state-language-not-default passes a Ukrainian default that also answers `en` in English', () => {
    const result = judge(
      NOT_DEFAULT,
      [pageAt('uk', 'uk', [UK_ALTERNATE]), pageAt('en', 'en', [UK_ALTERNATE])],
      [asked('uk'), asked('en', { acceptLanguage: 'en' })],
    );
    expect(result.verdict).toBe('pass');
    expect(result.findings).toEqual([]);
    expect(result.pagesAdjudicated).toBe(1);
    expect(result.pagesNotApplicable).toBe(1);
  });

  it('ua/state-language-absent passes a Ukrainian default that also answers `en` in English', () => {
    const result = judge(
      ABSENT,
      [pageAt('uk', 'uk'), pageAt('en', 'en')],
      [asked('uk'), asked('en', { acceptLanguage: 'en' })],
    );
    expect(result.verdict).toBe('pass');
    expect(result.findings).toEqual([]);
  });

  describe.each([
    [NOT_DEFAULT, [UK_ALTERNATE]],
    [ABSENT, []],
  ])('%s', (rule, alternates) => {
    const english = pageAt('en', 'en', alternates);

    it('is not-applicable to a page only a stated preference was answered with', () => {
      const result = judge(rule, [english], [asked('en', { acceptLanguage: 'en' })]);
      expect(result.verdict).toBe('not-applicable');
      expect(result.notApplicableReason).toMatch(/stated a language preference/);
    });

    it('is not-applicable to a page only a warm request was answered with', () => {
      const result = judge(rule, [english], [asked('en', { cookieState: 'warm' })]);
      expect(result.verdict).toBe('not-applicable');
      expect(result.notApplicableReason).toMatch(/carried cookies/);
    });

    it('is not-applicable to a page no adjudicable probe names', () => {
      const result = judge(
        rule,
        [english],
        [asked('en', { outcome: 'blocked' }), asked('other', { url: `${HOME}other` })],
      );
      expect(result.verdict).toBe('not-applicable');
      expect(result.notApplicableReason).toMatch(/no request this run can adjudicate/);
    });

    it('is not-applicable to a page only a followed link gave', () => {
      const result = judgeHome(rule, [english], [asked('en', { url: `${HOME}en/` })]);
      expect(result.verdict).toBe('not-applicable');
      expect(result.notApplicableReason).toMatch(/only by following a declared link/);
    });

    it('fails a page the default request was answered with, whatever else it answered', () => {
      const result = judge(
        rule,
        [english],
        [asked('en', { id: 'stated', acceptLanguage: 'en' }), asked('en', { id: 'default' })],
      );
      expect(result.verdict).toBe('fail');
      expect(result.findings).toHaveLength(1);
    });
  });
});

function from(vantage: Vantage, overrides: Partial<ProbeEvidence> = {}): Partial<ProbeEvidence> {
  return { id: `probe-${vantage.id}`, vantage, ...overrides };
}

describe('ua/state-language-not-default-by-ip', () => {
  const RULE = 'ua/state-language-not-default-by-ip';

  it('never compares two answers one vantage got to different requests', () => {
    const elsewhere = pageAt('other', 'uk', [], `${HOME}other`);
    const result = judge(
      RULE,
      [pageAt('uk', 'uk'), pageAt('en', 'en'), elsewhere],
      [
        asked('uk'),
        asked('en', { acceptLanguage: 'en' }),
        asked('other', { url: `${HOME}other`, vantage: VERIFIED_UA_VANTAGE }),
      ],
    );
    expect(result.findings).toEqual([]);
    expect(result.verdict).toBe('not-applicable');
  });

  it('compares nothing when two vantages stated different preferences', () => {
    const result = judge(
      RULE,
      [pageAt('uk', 'uk'), pageAt('en', 'en')],
      [
        asked('uk', from(VERIFIED_UA_VANTAGE, { acceptLanguage: 'uk' })),
        asked('en', from(CLAIMED_DE_VANTAGE, { acceptLanguage: 'en' })),
      ],
    );
    expect(result.verdict).toBe('not-applicable');
  });

  it('reads one body served to two vantages as two comparable observations', () => {
    const result = judge(
      RULE,
      [pageAt('uk', 'uk')],
      [asked('uk', from(VERIFIED_UA_VANTAGE)), asked('uk', from(CLAIMED_DE_VANTAGE))],
    );
    expect(result.verdict).toBe('pass');
  });

  it('names every vantage a shared body reached when another vantage disagrees', () => {
    const result = judge(
      RULE,
      [pageAt('uk', 'uk'), pageAt('en', 'en')],
      [
        asked('uk', from(LOCAL_VANTAGE)),
        asked('uk', from(VERIFIED_UA_VANTAGE)),
        asked('en', from(CLAIMED_DE_VANTAGE)),
      ],
    );
    expect(result.verdict).toBe('fail');
    for (const id of ['local', 'kyiv-proxy', 'berlin-proxy']) {
      expect(result.findings[0]?.summary).toContain(`"${id}"`);
    }
  });

  it('attributes a shared page to the vantage whose default it was', () => {
    // The local vantage got the English page only by asking for it.
    const result = judge(
      RULE,
      [pageAt('uk', 'uk'), pageAt('en', 'en')],
      [
        asked('uk', from(LOCAL_VANTAGE)),
        asked('en', from(LOCAL_VANTAGE, { id: 'local-en', acceptLanguage: 'en' })),
        asked('en', from(CLAIMED_DE_VANTAGE)),
      ],
    );
    expect(result.verdict).toBe('fail');
    expect(result.findings[0]?.summary).toMatch(/berlin-proxy"\) received a page declaring en/);
    expect(result.findings[0]?.summary).not.toMatch(/"local" received a page declaring en/);
  });

  it('sees a split a redirect moves to two URLs', () => {
    const result = judge(
      RULE,
      [pageAt('uk', 'uk', [], `${HOME}uk/`), pageAt('en', 'en', [], `${HOME}en/`)],
      [asked('uk', from(VERIFIED_UA_VANTAGE)), asked('en', from(CLAIMED_DE_VANTAGE))],
    );
    expect(result.verdict).toBe('fail');
    expect(result.findings[0]?.subject.url).toBe(HOME);
  });

  it('compares only what the audited URL gave, never a version behind a link', () => {
    const pages = [pageAt('uk', 'uk'), pageAt('en', 'en', [], `${HOME}en/`)];
    // Sending a Kyiv reader of `/en/` to the Ukrainian page withholds nothing from Berlin.
    const linked = { url: `${HOME}en/` };
    const split = [
      asked('uk', from(VERIFIED_UA_VANTAGE, linked)),
      asked('en', from(CLAIMED_DE_VANTAGE, linked)),
    ];
    expect(judgeHome(RULE, pages, split).verdict).toBe('not-applicable');
    expect(judge(RULE, pages, split).verdict).toBe('fail');
    const atHome = split.map((probe) => ({ ...probe, url: HOME }));
    expect(judgeHome(RULE, pages, atHome).verdict).toBe('fail');
  });
});
