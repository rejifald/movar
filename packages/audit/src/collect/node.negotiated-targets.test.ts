import { describe, expect, it } from 'vitest';
import type { FetchLike } from './probe';
import type { Stub } from './node.test-utils';
import { collectNetwork } from './node';
import { respond, routed, ruleResult, tick } from './node.test-utils';
import { evaluate } from '../evaluate';
import type { Evidence } from '../evidence';
import type { RuleResult } from '../report';
import { CORE_RULESET, UA_PACK_FAMILIES, withPack } from '../ruleset';

/**
 * One URL that answers in the language it is asked for leaves several pages at
 * one location, in the order the requests were made. Following a declared link
 * states no preference, so it gives only one of them: the default response.
 * These runs are real collections, because the claim under test is about the
 * order a collector can produce.
 */

const HOME = 'https://shop.example.ua/';
const EN = `${HOME}en/`;
const UK_FIRST_SET =
  `<link rel="alternate" hreflang="uk" href="${HOME}">` +
  `<link rel="alternate" hreflang="en" href="${EN}">`;
const UK = `${HOME}uk/`;
const UK_RU_SET =
  `<link rel="alternate" hreflang="uk" href="${UK}">` +
  `<link rel="alternate" hreflang="ru" href="${HOME}">`;

function html(lang: string, head = '', body = 'body'): Stub {
  return {
    status: 200,
    body: `<html lang="${lang}"><head>${head}</head><body>${body}</body></html>`,
  };
}

function redirectTo(location: string): Stub {
  return { status: 302, headers: { location } };
}

const RULESET = withPack(CORE_RULESET, ...UA_PACK_FAMILIES);

function verdictOf(evidence: Evidence, rule: string): RuleResult {
  return ruleResult(evaluate(evidence, RULESET), rule);
}

async function collect(
  headers: readonly (string | null)[] | undefined,
  fetchImpl: FetchLike,
  budget?: number,
): Promise<Evidence> {
  return collectNetwork({
    url: HOME,
    followDeclaredTargets: true,
    ignoreRobots: true,
    fetchImpl,
    ...(headers === undefined ? {} : { headers }),
    ...(budget === undefined ? {} : { budget }),
  });
}

describe('a declared target whose URL also answered a stated preference', () => {
  it.each(['core/hreflang-target-wrong-language', 'core/switch-no-effect'])(
    '%s reads the default response, whichever header the run sent first',
    async (rule) => {
      const evidence = await collect(
        ['en', null],
        routed({
          [`en ${HOME}`]: html('en', UK_FIRST_SET, 'english'),
          [`- ${HOME}`]: html('uk', UK_FIRST_SET, 'українською'),
          [EN]: html('en', UK_FIRST_SET, 'english version'),
        }),
      );
      expect(evidence.pages[0]?.document.htmlLang).toBe('en');
      expect(verdictOf(evidence, rule).findings).toEqual([]);
      expect(verdictOf(evidence, rule).verdict).toBe('pass');
    },
  );

  it('reads the default response when the no-preference leg failed and only the expansion got it', async () => {
    const answers = routed({
      [`- ${HOME}`]: html('uk', UK_FIRST_SET, 'українською'),
      [`en ${HOME}`]: html('en', UK_FIRST_SET, 'english'),
      [`uk ${HOME}`]: html('en', UK_FIRST_SET, 'english'),
      [`ru ${HOME}`]: html('en', UK_FIRST_SET, 'english'),
      [`de ${HOME}`]: html('en', UK_FIRST_SET, 'english'),
      [EN]: html('en', UK_FIRST_SET, 'english version'),
    });
    let calls = 0;
    const evidence = await collect(undefined, async (url, init) => {
      calls += 1;
      await tick();
      return calls === 1 ? respond({ status: 500, body: 'oops' }) : answers(url, init);
    });
    expect(evidence.pages[0]?.document.htmlLang).toBe('en');
    expect(verdictOf(evidence, 'core/hreflang-target-wrong-language').verdict).toBe('pass');
  });

  it('core/hreflang-not-reciprocal looks for the return link on the default response', async () => {
    const evidence = await collect(
      ['en', null],
      routed({
        [`en ${HOME}`]: html('en', `<link rel="alternate" hreflang="uk" href="${HOME}">`, 'bare'),
        [`- ${HOME}`]: html('uk', UK_FIRST_SET, 'українською'),
        [EN]: html('en', UK_FIRST_SET, 'english version'),
      }),
    );
    expect(verdictOf(evidence, 'core/hreflang-not-reciprocal').verdict).toBe('pass');
  });

  it('ua/state-language-version-lesser measures the default response', async () => {
    const short = '<p>Короткий текст про доставку.</p>';
    const long = `<p>${'A much longer english text about delivery and payment. '.repeat(20)}</p>`;
    const evidence = await collect(
      ['en', null],
      routed({
        [`en ${HOME}`]: html('en', UK_RU_SET, long),
        [`- ${HOME}`]: html('ru', UK_RU_SET, short),
        [UK]: html('uk', UK_RU_SET, short),
      }),
    );
    const result = verdictOf(evidence, 'ua/state-language-version-lesser');
    expect(result.findings.filter((finding) => finding.summary.includes('% less'))).toEqual([]);
  });

  describe('core/switch-bounces, on a URL that redirects a stated preference', () => {
    /** `/` is Ukrainian by default, and sends `Accept-Language: en` to `/en/`. */
    const negotiating = routed({
      [`- ${HOME}`]: html('uk', UK_FIRST_SET, 'українською'),
      [`en ${HOME}`]: redirectTo(EN),
      [`uk ${HOME}`]: html('uk', UK_FIRST_SET, 'українською'),
      [EN]: html('en', UK_FIRST_SET, 'english version'),
    });

    it('passes on the default request, whichever header the run sent first', async () => {
      const evidence = await collect(['en', null], negotiating);
      expect(verdictOf(evidence, 'core/switch-bounces').findings).toEqual([]);
      expect(verdictOf(evidence, 'core/switch-bounces').verdict).toBe('pass');
    });

    it('passes when the no-preference request failed and one request got through', async () => {
      let calls = 0;
      const evidence = await collect([null, 'en', 'uk'], async (url, init) => {
        calls += 1;
        await tick();
        if (calls === 1) throw new Error('connection reset');
        return negotiating(url, init);
      });
      expect(verdictOf(evidence, 'core/switch-bounces').findings).toEqual([]);
      expect(verdictOf(evidence, 'core/switch-bounces').verdict).toBe('pass');
    });

    it('fails a target whose default request redirects back to the source page', async () => {
      const evidence = await collect(
        ['en', null],
        routed({
          [`en ${HOME}`]: html('uk', UK_FIRST_SET, 'українською'),
          [`- ${HOME}`]: redirectTo(EN),
          [EN]: html('en', UK_FIRST_SET, 'english version'),
        }),
      );
      expect(verdictOf(evidence, 'core/switch-bounces').verdict).toBe('fail');
    });
  });

  /** No default response was collected: the pages disagree, so nothing is shown. */
  it('accuses a target nobody fetched by default only when every page there would', async () => {
    const run = async (ukBody: Stub): Promise<RuleResult> => {
      const evidence = await collect(
        ['en', 'uk'],
        routed({
          [`en ${HOME}`]: html('en', UK_FIRST_SET, 'english'),
          [`uk ${HOME}`]: ukBody,
          [EN]: html('en', UK_FIRST_SET, 'english version'),
        }),
        3,
      );
      expect(evidence.pages.map((page) => page.url)).toEqual([HOME, HOME, EN]);
      return verdictOf(evidence, 'core/hreflang-target-wrong-language');
    };
    expect((await run(html('uk', UK_FIRST_SET, 'українською'))).verdict).toBe('pass');
    expect((await run(html('en', UK_FIRST_SET, 'english, again'))).verdict).toBe('fail');
  });
});
