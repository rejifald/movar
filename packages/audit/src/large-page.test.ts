/**
 * What a very large page may cost: a report, a bundle and a run time that stay
 * bounded, with no verdict changed by what was left out.
 */
import { JSDOM } from 'jsdom';
import { describe, expect, it, vi } from 'vitest';
import type { Classifier } from './classifier';
import {
  digestDocument,
  digestFromDocument,
  MAX_ALTERNATES,
  MAX_LINKS,
  withDomGlobals,
} from './collect/digest';
import { evaluate, MAX_LISTED_FINDINGS_PER_PAGE } from './evaluate';
import type { AlternateLink, DocumentEvidence, PageEvidence, TextSampling } from './evidence';
import { MAX_QUOTED_CHARS, quoted } from './quote';
import { CORE_RULESET, withPack } from './ruleset';
import { uaPackFamily } from './rules/ua';
import { applySuppressions } from './suppress';
import { dominantSampleLanguage } from './text-samples';
import { makeDocument, makePage, makePicker, makeProbe, networkEvidence } from '../test/fixtures';

const CUT: TextSampling = { examined: 9000, sampled: 1, cappedAt: 1 };

describe('findings per rule and page', () => {
  it('lists a fixed number and still counts, and verdicts on, every one', () => {
    const count = MAX_LISTED_FINDINGS_PER_PAGE * 3;
    const langAttributes = Array.from({ length: count }, (_, index) => ({
      nodePath: `html > body > b:nth-of-type(${index + 1})`,
      value: '_',
    }));
    const page = makePage({ document: makeDocument({ langAttributes }) });
    const report = evaluate(networkEvidence([page]), CORE_RULESET);
    const result = report.results.find((entry) => entry.rule === 'core/lang-part-malformed');

    expect(result?.verdict).toBe('fail');
    expect(result?.findings).toHaveLength(MAX_LISTED_FINDINGS_PER_PAGE);
    expect(result?.findingsTotal).toBe(count);
    expect(report.brokenPromises).toBe(count);
  });
});

describe('values quoted in a summary', () => {
  it('are truncated, however long the page wrote them', () => {
    const tag = `uk-x${'-aaaaaaaa'.repeat(2000)}`;
    const head = {
      declarations: [{ kind: 'og-locale' as const, value: 'ru_RU', source: 'meta' as const }],
      texts: [],
    };
    const page = makePage({
      document: makeDocument({
        htmlLang: tag,
        head,
        langAttributes: [{ nodePath: 'html > body > p', value: '_'.repeat(20_000) }],
        alternates: [{ hreflang: tag, href: `/${'a'.repeat(20_000)}`, source: 'link' }],
      }),
    });
    const { findings } = evaluate(networkEvidence([page]), CORE_RULESET);

    expect(findings.length).toBeGreaterThan(0);
    for (const finding of findings) expect(finding.summary.length).toBeLessThan(3000);
  });

  it('are truncated in the note about a redirected target', () => {
    const declared = `https://example.com.ua/${'a'.repeat(20_000)}`;
    const source = makePage({
      id: 'source',
      document: makeDocument({
        htmlLang: 'uk',
        alternates: [{ hreflang: 'en', href: declared, source: 'link' }],
      }),
    });
    const target = makePage({
      id: 'target',
      url: 'https://example.com.ua/de/',
      reach: 'declared-target',
      document: makeDocument({ htmlLang: 'de' }),
    });
    const probe = makeProbe({
      pageId: target.id,
      url: declared,
      acceptLanguage: null,
    });
    const report = evaluate(networkEvidence([source, target], [probe]), CORE_RULESET);
    const findings = report.findings.filter(
      (finding) => finding.rule === 'core/hreflang-target-wrong-language',
    );

    expect(findings.length).toBeGreaterThan(0);
    for (const finding of findings) expect(finding.summary.length).toBeLessThan(5000);
  });

  it('are never cut inside a surrogate pair', () => {
    const value = `${'a'.repeat(MAX_QUOTED_CHARS - 1)}😀tail`;
    expect(quoted(value)).toBe(`${'a'.repeat(MAX_QUOTED_CHARS - 1)}…`);
  });
});

describe('the digest of a very large page', () => {
  it('numbers a parent’s children once, not once per child', () => {
    const count = 500;
    const dom = new JSDOM(`<html><body>${'<a href="/x">x</a>'.repeat(count)}</body></html>`);
    const prototype = dom.window.Element.prototype;
    const previous = vi.spyOn(prototype, 'previousElementSibling', 'get');
    const next = vi.spyOn(prototype, 'nextElementSibling', 'get');

    const { document } = digestFromDocument(dom.window.document, {
      withDom: (run) => withDomGlobals(dom, run),
    });

    expect(document.links.at(-1)?.nodePath).toBe(`html > body > a:nth-of-type(${count})`);
    expect(previous.mock.calls.length + next.mock.calls.length).toBeLessThan(count * 10);
    vi.restoreAllMocks();
  });

  it('caps its lists and records what was cut', { timeout: 60_000 }, () => {
    const alternates = '<link rel="alternate" hreflang="en" href="/en/">'.repeat(
      MAX_ALTERNATES + 2,
    );
    const links = '<a href="/x">x</a>'.repeat(MAX_LINKS + 3);
    const { document } = digestDocument(
      `<html lang="uk"><head>${alternates}</head><body>${links}</body></html>`,
      {},
    );

    expect(document.alternates).toHaveLength(MAX_ALTERNATES);
    expect(document.links).toHaveLength(MAX_LINKS);
    expect(document.listSampling).toEqual({
      alternates: {
        examined: MAX_ALTERNATES + 2,
        sampled: MAX_ALTERNATES,
        cappedAt: MAX_ALTERNATES,
      },
      links: { examined: MAX_LINKS + 3, sampled: MAX_LINKS, cappedAt: MAX_LINKS },
    });
  });
});

const alternate = (hreflang: string, href: string): AlternateLink => ({
  hreflang,
  href,
  source: 'link',
});
const URL_OF = (name: string): string => `https://example.com.ua/${name}/`;

function pageAt(name: string, document: Partial<DocumentEvidence>): PageEvidence {
  return makePage({ id: name, url: URL_OF(name), document: makeDocument(document) });
}

function reportOf(pages: readonly PageEvidence[]) {
  const probe = makeProbe({ pageId: pages[0]?.id ?? '', url: pages[0]?.url ?? '' });
  return evaluate(
    networkEvidence(pages, [{ ...probe, acceptLanguage: null }]),
    withPack(CORE_RULESET, uaPackFamily),
  );
}

function resultOf(pages: readonly PageEvidence[], rule: string) {
  return reportOf(pages).results.find((result) => result.rule === rule);
}

const declaring = (name: string, language: string, cut = false): PageEvidence =>
  pageAt(name, {
    alternates: [alternate(language, URL_OF(language))],
    ...(cut ? { listSampling: { alternates: CUT } } : {}),
  });

const versionPages = (cut: boolean): readonly PageEvidence[] => [
  pageAt('uk', cut ? { listSampling: { alternates: CUT } } : {}),
  pageAt('ru', { htmlLang: 'ru' }),
  pageAt('ru-2', { htmlLang: 'ru' }),
];

const returnTarget = (cut: boolean): PageEvidence =>
  pageAt('en', { htmlLang: 'en', ...(cut ? { listSampling: { alternates: CUT } } : {}) });

function onePage(listSampling?: DocumentEvidence['listSampling']): PageEvidence {
  return pageAt('uk', {
    htmlLang: 'ru',
    alternates: [alternate('en', URL_OF('en')), alternate('de', URL_OF('de'))],
    picker: makePicker({
      activeLabel: null,
      options: [{ label: 'fr', href: '/fr/', active: false, nodePath: 'html > body > a' }],
    }),
    ...(listSampling === undefined ? {} : { listSampling }),
  });
}

describe('a cut list', () => {
  it.each([
    ['core/hreflang-self-missing', 'warn'],
    ['core/hreflang-x-default-missing', 'warn'],
    ['core/hreflang-malformed', 'pass'],
    ['core/hreflang-duplicate', 'pass'],
    ['core/lang-part-malformed', 'pass'],
    ['core/picker-option-undeclared', 'warn'],
    ['core/picker-omits-declared-language', 'warn'],
    ['core/inventory-sources-disagree', 'fail'],
    ['core/inventory-undetermined', 'pass'],
    ['ua/state-language-absent', 'fail'],
  ])('%s: %s on a whole page, not-applicable on a cut one', (rule, verdict) => {
    const cut = { alternates: CUT, pickerOptions: CUT, langAttributes: CUT };

    expect(resultOf([onePage()], rule)?.verdict).toBe(verdict);
    expect(resultOf([onePage(cut)], rule)?.verdict).toBe('not-applicable');
  });

  it('says which list was cut', () => {
    const result = resultOf([onePage({ langAttributes: CUT })], 'core/lang-part-malformed');

    expect(result?.notApplicableReason).toContain('only part of the lang attributes');
  });

  it('keeps an unreturned link from failing, or passing, on a cut target', () => {
    const source = pageAt('uk', { alternates: [alternate('en', URL_OF('en'))] });
    const rule = 'core/hreflang-not-reciprocal';

    expect(resultOf([source, returnTarget(false)], rule)?.verdict).toBe('fail');
    expect(resultOf([source, returnTarget(true)], rule)?.verdict).toBe('not-applicable');
  });

  it('keeps a differing inventory from passing when its page was cut', () => {
    const rule = 'core/inventory-varies-across-pages';

    expect(
      resultOf([declaring('a', 'en'), declaring('b', 'en'), declaring('c', 'de')], rule)?.verdict,
    ).toBe('fail');
    expect(
      resultOf([declaring('a', 'en'), declaring('b', 'en'), declaring('c', 'de', true)], rule)
        ?.verdict,
    ).toBe('not-applicable');
  });

  it('says the version count was not measured', () => {
    const rule = 'ua/state-language-version-lesser';

    expect(resultOf(versionPages(false), rule)?.verdict).toBe('fail');
    const result = resultOf(versionPages(true), rule);
    expect(result?.findings.map((finding) => finding.verdict)).toEqual(['info']);
    expect(result?.findings[0]?.summary).toContain('Version counts were not measured');
  });
});

describe('a target the collector did not read', () => {
  it.each(['core/hreflang-not-reciprocal', 'core/hreflang-target-wrong-language'])(
    '%s does not pass over it',
    (rule) => {
      const target = URL_OF('en');
      const page = pageAt('uk', { alternates: [alternate('en', target)] });
      const probes = [
        makeProbe({ pageId: page.id, url: URL_OF('uk'), acceptLanguage: null }),
        makeProbe({ id: 'unread', url: target, acceptLanguage: null, bodyTruncated: true }),
      ];
      const other: PageEvidence = { ...pageAt('about', {}), reach: 'declared-target' };
      probes.push(makeProbe({ id: 'other', pageId: other.id, url: URL_OF('about') }));
      const report = evaluate(networkEvidence([page, other], probes), CORE_RULESET);
      const result = report.results.find((entry) => entry.rule === rule);

      expect(result?.verdict).toBe('not-applicable');
    },
  );
});

describe('totals across pages', () => {
  it('counts what is not listed, in the report and under a suppression', () => {
    const perPage = MAX_LISTED_FINDINGS_PER_PAGE + 50;
    const langAttributes = Array.from({ length: perPage }, (_, index) => ({
      nodePath: `html > body > b:nth-of-type(${index + 1})`,
      value: '_',
    }));
    const urls = ['https://example.com.ua/a/', 'https://example.com.ua/b/'];
    const pages = urls.map((url) =>
      makePage({ id: url, url, document: makeDocument({ langAttributes }) }),
    );
    const report = evaluate(networkEvidence(pages), CORE_RULESET);
    const rule = 'core/lang-part-malformed';
    const result = report.results.find((entry) => entry.rule === rule);
    const outcome = applySuppressions(report, {
      budget: urls.length,
      suppressions: urls.map((subject) => ({
        rule,
        subject,
        reason: 'generated markup, tracked in the template repository',
      })),
    });

    expect(result?.findings).toHaveLength(MAX_LISTED_FINDINGS_PER_PAGE * urls.length);
    expect(result?.findingsTotal).toBe(perPage * urls.length);
    expect(report.brokenPromises).toBe(perPage * urls.length);
    expect(outcome.suppressedCount).toBe(perPage * urls.length);
  });
});

describe('the page-level language vote', () => {
  it('classifies a page once per classifier, however often it is asked', () => {
    const classify = vi.fn<Classifier>(() => null);
    const page = makePage({
      document: makeDocument({
        textNodes: [
          {
            nodePath: 'html > body > p',
            text: 'це звичайне речення, достатньо довге для класифікації тексту',
            inheritedLang: null,
          },
        ],
      }),
    });

    for (let ask = 0; ask < 5; ask += 1) dominantSampleLanguage(classify, page);

    expect(classify).toHaveBeenCalledTimes(1);
  });
});
