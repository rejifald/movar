import { describe, expect, it } from 'vitest';
import type { FetchLike } from './probe';
import type { Stub } from './node.test-utils';
import { collectNetwork } from './node';
import { networkSource, respond, routed, ruleResult } from './node.test-utils';
import { evaluate } from '../evaluate';
import type { Evidence } from '../evidence';
import type { RuleResult } from '../report';
import { CORE_RULESET, UA_PACK_FAMILIES, withPack } from '../ruleset';

/**
 * "What loads by default" is a claim about the URL the run was asked to audit.
 * Following a declared link states no preference either, so `/en/` answers a
 * default request in English on a site whose own default is Ukrainian. Real
 * collections, because `reach` cannot tell the two apart: a page that declares
 * itself is upgraded to `declared-target` too.
 */

const HOME = 'https://shop.example.ua/';
const EN = `${HOME}en/`;
const UK = `${HOME}uk/`;
const RU = `${HOME}ru/`;

const NOT_DEFAULT = 'ua/state-language-not-default';
const ABSENT = 'ua/state-language-absent';

function alternate(lang: string, href: string): string {
  return `<link rel="alternate" hreflang="${lang}" href="${href}">`;
}

function html(lang: string, head = ''): Stub {
  return {
    status: 200,
    body: `<html lang="${lang}"><head>${head}</head><body>${lang}</body></html>`,
  };
}

async function collect(
  fetchImpl: FetchLike,
  followDeclaredTargets = true,
  url = HOME,
): Promise<Evidence> {
  return collectNetwork({ url, followDeclaredTargets, ignoreRobots: true, fetchImpl });
}

function verdictOf(evidence: Evidence, rule: string): RuleResult {
  return ruleResult(evaluate(evidence, withPack(CORE_RULESET, ...UA_PACK_FAMILIES)), rule);
}

const UK_EN = alternate('uk', HOME) + alternate('en', EN);
/** A Ukrainian default at `/`, with an English version behind a declared link. */
const UKRAINIAN_DEFAULT = routed({ [HOME]: html('uk', UK_EN), [EN]: html('en', UK_EN) });

describe('a page reached only by following a declared link', () => {
  it('ua/state-language-not-default does not call the English version what loads by default', async () => {
    const evidence = await collect(UKRAINIAN_DEFAULT);
    expect(evidence.pages.map(({ url, reach }) => [url, reach])).toEqual([
      [HOME, 'declared-target'],
      [EN, 'declared-target'],
    ]);
    const result = verdictOf(evidence, NOT_DEFAULT);
    expect(result.findings).toEqual([]);
    expect(result.verdict).toBe('pass');
    expect(result.pagesAdjudicated).toBe(1);
    expect(result.pagesNotApplicable).toBe(1);
  });

  it('ua/state-language-absent does not ask the English version for a Ukrainian one', async () => {
    const evidence = await collect(routed({ [HOME]: html('uk', UK_EN), [EN]: html('en') }));
    const result = verdictOf(evidence, ABSENT);
    expect(result.findings).toEqual([]);
    expect(result.verdict).toBe('pass');
    expect(result.pagesNotApplicable).toBe(1);
  });
});

describe('the URL the run was asked to audit', () => {
  it('is stamped on the evidence as typed, before any redirect', async () => {
    const evidence = await collect(
      routed({ [HOME]: { status: 302, headers: { location: UK } }, [UK]: html('uk') }),
    );
    expect(networkSource(evidence).requestedUrls).toEqual([HOME]);
    expect(evidence.schemaVersion).toBe(7);
  });

  it.each([true, false])(
    'still fails on a Russian default beside a declared Ukrainian version (following: %s)',
    async (follow) => {
      const head = alternate('ru', HOME) + alternate('uk', UK);
      const evidence = await collect(
        routed({ [HOME]: html('ru', head), [UK]: html('uk', head) }),
        follow,
      );
      const result = verdictOf(evidence, NOT_DEFAULT);
      expect(result.verdict).toBe('fail');
      expect(result.findings.map(({ subject }) => subject.url)).toEqual([HOME]);
    },
  );

  it.each([
    [NOT_DEFAULT, alternate('ru', RU) + alternate('uk', UK)],
    [ABSENT, alternate('ru', RU)],
  ])(
    '%s still judges where it redirects, though a link declares that page too',
    async (rule, head) => {
      const evidence = await collect(
        routed({
          [HOME]: { status: 302, headers: { location: RU } },
          [RU]: html('ru', head),
          [UK]: html('uk', head),
        }),
      );
      const result = verdictOf(evidence, rule);
      expect(result.verdict).toBe('fail');
      expect(result.findings.map(({ subject }) => subject.url)).toEqual([RU]);
    },
  );

  it('is recognised when only the expansion got its default, under another spelling', async () => {
    const typed = 'https://SHOP.example.ua#top';
    const head = alternate('ru', HOME) + alternate('uk', UK);
    const evidence = await collect(
      async (url, init) => {
        const answers = routed({ [HOME]: html('ru', head), [UK]: html('uk', head) });
        const noPreference = init.headers['accept-language'] === undefined;
        if (url === typed && noPreference) return respond({ status: 500, body: 'oops' });
        return answers(url === typed ? HOME : url, init);
      },
      true,
      typed,
    );
    expect(verdictOf(evidence, NOT_DEFAULT).verdict).toBe('fail');
  });
});

/** Nothing in an older bundle says what was asked for, so it replays as it always did. */
it('judges every default response in a bundle written before schemaVersion 7', async () => {
  const evidence = await collect(UKRAINIAN_DEFAULT);
  const { requestedUrls: _unrecorded, ...source } = networkSource(evidence);
  const result = verdictOf({ ...evidence, schemaVersion: 6, source }, NOT_DEFAULT);
  expect(result.verdict).toBe('fail');
  expect(result.findings.map(({ subject }) => subject.url)).toEqual([EN]);
});
