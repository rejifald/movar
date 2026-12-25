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
import type { AlternateLink, TextSampling } from './evidence';
import { MAX_QUOTED_CHARS, quoted } from './quote';
import { CORE_RULESET, withPack } from './ruleset';
import { uaPackFamily } from './rules/ua';
import { dominantSampleLanguage } from './text-samples';
import { makeDocument, makePage, makeProbe, networkEvidence } from '../test/fixtures';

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
    for (const finding of findings) expect(finding.summary.length).toBeLessThan(1500);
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

describe('a cut list', () => {
  const alternates: readonly AlternateLink[] = [
    { hreflang: 'en', href: 'https://example.com.ua/en/', source: 'link' },
    { hreflang: 'de', href: 'https://example.com.ua/de/', source: 'link' },
  ];

  function verdicts(listSampling: Record<string, TextSampling>) {
    const page = makePage({
      document: makeDocument({
        htmlLang: 'ru',
        alternates,
        picker: {
          nodePath: 'html > body > nav',
          kind: 'anchor-list',
          activeLabel: null,
          options: [
            { label: 'fr', href: '/fr/', active: false, nodePath: 'html > body > nav > a' },
          ],
        },
        listSampling,
      }),
    });
    const probe = makeProbe({ acceptLanguage: null });
    const report = evaluate(networkEvidence([page], [probe]), withPack(CORE_RULESET, uaPackFamily));
    return new Map(report.results.map((result) => [result.rule, result.verdict]));
  }

  const FROM_ABSENCE = [
    'core/hreflang-self-missing',
    'core/hreflang-x-default-missing',
    'core/picker-option-undeclared',
    'core/inventory-sources-disagree',
    'ua/state-language-absent',
  ];

  it('accuses nobody of what was merely not kept', () => {
    const whole = verdicts({});
    const cut = verdicts({ alternates: CUT, pickerOptions: CUT });

    const accused = (all: ReadonlyMap<string, string>): readonly string[] =>
      FROM_ABSENCE.filter((rule) => ['fail', 'warn'].includes(all.get(rule) ?? ''));
    expect(accused(whole)).toEqual(FROM_ABSENCE);
    expect(accused(cut)).toEqual([]);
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
