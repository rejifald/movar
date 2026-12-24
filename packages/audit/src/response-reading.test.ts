import { describe, expect, it } from 'vitest';
import type { Classifier } from './classifier';
import type { PageEvidence, ProbeEvidence, TextNodeSample } from './evidence';
import type { GroundedFindingDraft } from './finding';
import type { Determination } from './response-reading';
import {
  declaredByVantage,
  declaredPageLanguage,
  findingForEvery,
  isDefaultRequest,
  mergedDenominator,
  pagesBehindLink,
  readResponses,
  servedLanguage,
  servingConditions,
} from './response-reading';
import { CLASSIFIER_CANDIDATES } from './text-samples';
import {
  CLAIMED_DE_VANTAGE,
  LOCAL_VANTAGE,
  makeDocument,
  makePage,
  makeProbe,
} from '../test/fixtures';
import type { LanguageCode } from '@movar/lang-detect';

/** The classifier seam, stubbed: the kernel's arithmetic is what is under test. */
function alwaysClassifies(language: LanguageCode): Classifier {
  return () => ({ language, margin: 4, rung: 1, discriminating: true });
}

/**
 * Two passages that clear the shared gates in `text-samples.ts` — over the
 * 40-character floor, not a run of proper nouns, not inside `<code>`. The
 * arithmetic below is what is under test, and it never runs at all on text the
 * catalogue excludes: see `the shared text-sample gates` at the foot of this
 * file for that half.
 */
const SAMPLES: readonly TextNodeSample[] = [
  {
    nodePath: 'main > h1',
    text: 'Дрель ударная с металлическим патроном и регулировкой оборотов',
    inheritedLang: null,
  },
  {
    nodePath: 'main > p',
    text: 'Доставка по всей стране за три рабочих дня, оплата при получении',
    inheritedLang: null,
  },
];

function pageWith(
  textNodes: readonly TextNodeSample[],
  textSampling?: { examined: number; sampled: number; cappedAt?: number },
): PageEvidence {
  return makePage({
    document: makeDocument({
      htmlLang: null,
      textNodes,
      ...(textSampling === undefined ? {} : { textSampling }),
    }),
  });
}

describe('servedLanguage, when nothing is declared', () => {
  it('offers the classifier every profiled language', () => {
    let offered: readonly LanguageCode[] = [];
    servedLanguage(pageWith(SAMPLES), (_text, candidates) => {
      offered = candidates;
      return null;
    });
    expect(offered).toEqual(CLASSIFIER_CANDIDATES);
  });

  it('is null when no text was sampled at all', () => {
    expect(servedLanguage(pageWith([]), alwaysClassifies('ru'))).toBeNull();
  });

  it('is null when the classifier had no confident answer for any sample', () => {
    expect(servedLanguage(pageWith(SAMPLES), () => null)).toBeNull();
  });

  it('reports the dominant language as a classified determination', () => {
    const determination = servedLanguage(pageWith(SAMPLES), alwaysClassifies('ru'));
    expect(determination?.language).toBe('ru');
    expect(determination?.via).toBe('classified');
  });

  /**
   * The denominator is the population the walker examined, never the sample
   * that reached the bundle. The collector caps text sampling at 1500 nodes
   * (`MAX_TEXT_NODE_SAMPLES`), so on a capped page the two differ by the whole
   * truncation — and every rule downstream publishes that share against a named
   * company. See `text-samples.ts` § `textNodeDenominator`.
   */
  describe('the denominator', () => {
    it('counts the population the collector examined, not the truncated sample', () => {
      const page = pageWith(SAMPLES, { examined: 4000, sampled: 2, cappedAt: 2 });
      const determination = servedLanguage(page, alwaysClassifies('ru'));
      expect(determination).toMatchObject({ denominator: { examined: 4000, matched: 2 } });
    });

    /**
     * `textSampling` arrived in `schemaVersion` 3. A bundle stored before it
     * carries no counts, so the denominator falls back to the sample length it
     * did quote — which is what that bundle meant when it was written. Old
     * evidence must still replay rather than crash or read zero.
     */
    it('falls back to the sample length on a bundle stored before schemaVersion 3', () => {
      const page = pageWith(SAMPLES);
      expect(page.document.textSampling).toBeUndefined();
      const determination = servedLanguage(page, alwaysClassifies('ru'));
      expect(determination).toMatchObject({ denominator: { examined: 2, matched: 2 } });
    });

    /** An uncapped page: population and sample agree, so nothing moves. */
    it('agrees with the sample length when the cap never bit', () => {
      const page = pageWith(SAMPLES, { examined: 2, sampled: 2 });
      const determination = servedLanguage(page, alwaysClassifies('ru'));
      expect(determination).toMatchObject({ denominator: { examined: 2, matched: 2 } });
    });

    /**
     * `matched` stays a count of the sample, because that is the only text the
     * bundle carries. Only the denominator widens — which is what makes the
     * published share a floor rather than an overstatement.
     */
    it('counts matches within the sample even as examined states the population', () => {
      const mixed: readonly TextNodeSample[] = [
        ...SAMPLES,
        {
          nodePath: 'main > footer',
          text: 'Мы доставляем заказы по всей стране в течение трёх рабочих дней',
          inheritedLang: null,
        },
      ];
      const page = pageWith(mixed, { examined: 9000, sampled: 3, cappedAt: 3 });
      const determination = servedLanguage(page, alwaysClassifies('ru'));
      expect(determination).toMatchObject({ denominator: { examined: 9000, matched: 3 } });
    });
  });

  /**
   * This seam used to hand the classifier raw `sample.text`, so families C, D
   * and F asked "what language is this?" of text `text-samples.ts` refuses to
   * classify at all — the whole point of that module being that two copies of
   * the question must not drift into two answers (#435). What it published was
   * not a near-miss: `via: 'classified'` costs a finding its failing power, but
   * the observation still names a site and still rests on nothing, and in
   * `core/switch-no-effect` a determination naming *any* other language is what
   * suppresses a real draft.
   *
   * The gates themselves are pinned in `rules/content-language.test.ts`
   * § `the text-sample exclusions`; these cases pin that this seam is behind
   * them.
   */
  describe('the shared text-sample gates', () => {
    /** The issue's own reproduction: two two-character words and one `<code>` node. */
    it('classifies nothing when every passage is excluded', () => {
      const page = pageWith([
        { nodePath: 'main > p.a', text: 'Ні', inheritedLang: null },
        { nodePath: 'main > p.b', text: 'Це', inheritedLang: null },
        { nodePath: 'main > pre > code', text: SAMPLES[0]?.text ?? '', inheritedLang: null },
      ]);
      expect(servedLanguage(page, alwaysClassifies('uk'))).toBeNull();
    });

    it('drops a passage under the minimum length from the vote and keeps the denominator whole', () => {
      const page = pageWith(
        [...SAMPLES, { nodePath: 'main > p.short', text: 'Ні', inheritedLang: null }],
        { examined: 3, sampled: 3 },
      );
      const determination = servedLanguage(page, alwaysClassifies('ru'));
      expect(determination).toMatchObject({ denominator: { examined: 3, matched: 2 } });
    });

    it('drops a run of proper nouns, which is a brand and not prose', () => {
      const page = pageWith([
        {
          nodePath: 'main > h1',
          text: 'Nova Poshta Rozetka Ukraine Delivery Service Limited',
          inheritedLang: null,
        },
      ]);
      expect(servedLanguage(page, alwaysClassifies('uk'))).toBeNull();
    });

    it('drops a code element even when its text would otherwise classify', () => {
      const page = pageWith([
        { nodePath: 'main > pre > code', text: SAMPLES[0]?.text ?? '', inheritedLang: null },
        { nodePath: 'main > samp', text: SAMPLES[1]?.text ?? '', inheritedLang: null },
      ]);
      expect(servedLanguage(page, alwaysClassifies('ru'))).toBeNull();
    });
  });
});

describe('servedLanguage', () => {
  it('prefers the response’s own declaration over the classifier', () => {
    const page = makePage({ document: makeDocument({ htmlLang: 'uk', textNodes: SAMPLES }) });
    const determination = servedLanguage(page, alwaysClassifies('ru'));
    expect(determination).toEqual({ tag: 'uk', language: 'uk', via: 'declared' });
  });

  /** A declared determination owes no denominator — the markup is the witness. */
  it('carries no denominator when the declaration decided it', () => {
    const page = makePage({
      document: makeDocument({
        htmlLang: 'uk',
        textNodes: SAMPLES,
        textSampling: { examined: 4000, sampled: 2, cappedAt: 2 },
      }),
    });
    expect(servedLanguage(page, alwaysClassifies('ru'))).not.toHaveProperty('denominator');
  });

  it('falls back to the classifier, population denominator and all, when nothing is declared', () => {
    const page = pageWith(SAMPLES, { examined: 4000, sampled: 2, cappedAt: 2 });
    expect(servedLanguage(page, alwaysClassifies('ru'))).toEqual({
      language: 'ru',
      via: 'classified',
      denominator: { examined: 4000, matched: 2 },
    });
  });

  it('is null when there is no page to read', () => {
    expect(servedLanguage(null, alwaysClassifies('ru'))).toBeNull();
  });
});

describe('mergedDenominator', () => {
  /**
   * The sum is where a per-page understatement stops being per-page. Family C
   * cites every leg of a serving comparison in one finding, so two pages each
   * held at their cap published *"4 of 4 text nodes"* about a site whose
   * collector examined 8000 passages — the understatement compounding once per
   * leg, in the direction of a finding that names a company.
   */
  it('sums the populations, so a truncation cannot compound across pages', () => {
    const legs: readonly Determination[] = [
      pageWith(SAMPLES, { examined: 4000, sampled: 2, cappedAt: 2 }),
      pageWith(SAMPLES, { examined: 4000, sampled: 2, cappedAt: 2 }),
    ].flatMap((page) => {
      const determination = servedLanguage(page, alwaysClassifies('ru'));
      return determination === null ? [] : [determination];
    });

    expect(mergedDenominator(legs)).toEqual({ examined: 8000, matched: 4 });
  });

  it('stays undefined when every determination came from a declaration', () => {
    expect(mergedDenominator([{ tag: 'uk', language: 'uk', via: 'declared' }])).toBeUndefined();
  });
});

describe('declaredPageLanguage', () => {
  it('is null for an absent, empty, or whitespace-only lang', () => {
    for (const htmlLang of [null, '', '   ']) {
      expect(declaredPageLanguage(makePage({ document: makeDocument({ htmlLang }) }))).toBeNull();
    }
  });

  it('gives the tag as written, trimmed, and the language it names', () => {
    const page = makePage({ document: makeDocument({ htmlLang: ' uk-UA ' }) });
    expect(declaredPageLanguage(page)).toEqual({ tag: 'uk-UA', language: 'uk' });
  });
});

const HOME = 'https://example.com.ua/';

function homePage(id: string, htmlLang: string | null): PageEvidence {
  return makePage({ id, url: HOME, document: makeDocument({ htmlLang }) });
}

function asked(pageId: string, overrides: Partial<ProbeEvidence> = {}): ProbeEvidence {
  return makeProbe({ id: `to-${pageId}`, pageId, url: HOME, acceptLanguage: null, ...overrides });
}

describe('readResponses', () => {
  it('joins each request to the page it was answered with, one page to many requests', () => {
    const uk = homePage('uk', 'uk-UA');
    const readings = readResponses([uk], [asked('uk'), asked('uk', { acceptLanguage: 'en' })]);
    expect(readings.map(({ page }) => page)).toEqual([uk, uk]);
    expect(readings.map(({ requested }) => requested)).toEqual([null, 'en']);
    expect(readings[0]?.declared).toEqual({ tag: 'uk-UA', language: 'uk' });
  });

  it('reads no page and no declaration off a response that carried none', () => {
    const { pageId: _none, ...bare } = asked('uk');
    for (const probe of [bare, asked('not-in-the-bundle')]) {
      expect(readResponses([homePage('uk', 'uk')], [probe])).toEqual([
        { probe, page: null, requested: null, declared: null },
      ]);
    }
  });

  it.each([
    ['uk-UA,uk;q=0.9,en;q=0.8', 'uk'],
    ['en;q=0.5', 'en'],
    ['', null],
    ['tlh', null],
  ])('holds the site to the leading preference of "%s"', (acceptLanguage, requested) => {
    expect(readResponses([], [asked('uk', { acceptLanguage })])[0]?.requested).toBe(requested);
  });
});

describe('declaredByVantage', () => {
  it('keeps the first reading of each vantage that declares a language', () => {
    const pages = [homePage('silent', null), homePage('uk', 'uk'), homePage('en', 'en')];
    const probes = [
      asked('silent', { vantage: LOCAL_VANTAGE }),
      asked('uk', { vantage: LOCAL_VANTAGE }),
      asked('en', { vantage: LOCAL_VANTAGE }),
      asked('uk', { vantage: CLAIMED_DE_VANTAGE }),
    ];
    const readings = declaredByVantage(readResponses(pages, probes));
    expect(readings.map(({ probe }) => probe.vantage.id)).toEqual(['local', 'berlin-proxy']);
    expect(readings.map(({ page }) => page.id)).toEqual(['uk', 'uk']);
  });
});

describe('the default response', () => {
  it('answers a request with no stated preference and no cookies, and no other', () => {
    expect(isDefaultRequest(asked('uk'))).toBe(true);
    expect(isDefaultRequest(asked('uk', { acceptLanguage: 'uk' }))).toBe(false);
    expect(isDefaultRequest(asked('uk', { cookieState: 'warm' }))).toBe(false);
  });

  it('asks every request a page answered, not the first', () => {
    const page = homePage('uk', 'uk');
    const stated = asked('uk', { acceptLanguage: 'uk' });
    expect(servingConditions(page, [stated, asked('uk')])).toBe('default');
    expect(servingConditions(page, [stated])).toBe('conditional');
    expect(servingConditions(page, [asked('other')])).toBe('unknown');
  });
});

describe('pagesBehindLink', () => {
  const en = homePage('en', 'en');
  const uk = homePage('uk', 'uk');
  const stated = asked('en', { acceptLanguage: 'en' });

  it('is the default response, wherever collection put it', () => {
    const probes = [stated, asked('uk')];
    expect(pagesBehindLink([en, uk], probes, en, HOME)).toEqual([uk]);
    expect(pagesBehindLink([uk, en], probes, en, HOME)).toEqual([uk]);
  });

  it('is every page there when none is known to be the default', () => {
    expect(pagesBehindLink([en, uk], [stated], en, HOME)).toEqual([en, uk]);
  });

  it('is empty when nothing was collected there', () => {
    expect(pagesBehindLink([en, uk], [stated], en, `${HOME}de/`)).toEqual([]);
  });
});

function draft(overrides: Partial<GroundedFindingDraft> = {}): GroundedFindingDraft {
  return {
    grounding: 'declared',
    verdict: 'fail',
    subject: {},
    evidence: [],
    summary: 'declared',
    ...overrides,
  };
}

describe('findingForEvery', () => {
  const pages = [homePage('a', 'en'), homePage('b', 'en')];
  it('is null when any candidate does not support the finding, or there is none', () => {
    expect(findingForEvery(pages, (page) => (page.id === 'a' ? draft() : null))).toBeNull();
    expect(findingForEvery([], () => draft())).toBeNull();
  });

  it('gives the weakest of the drafts', () => {
    const classified = draft({ via: 'classified', denominator: { examined: 1, matched: 1 } });
    expect(findingForEvery(pages, (page) => (page.id === 'a' ? draft() : classified))).toBe(
      classified,
    );
    const info = draft({ verdict: 'info' });
    expect(findingForEvery(pages, (page) => (page.id === 'a' ? draft() : info))).toBe(info);
  });
});
