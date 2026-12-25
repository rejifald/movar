import { describe, expect, it } from 'vitest';
import { collectNetwork, MAX_DECLARED_TARGETS, MAX_ROBOTS_BYTES } from './node';
import { createProber, LOCAL_VANTAGE } from './node';
import { MAX_BODY_BYTES } from './assemble';
import { evaluate } from '../evaluate';
import { CORE_RULESET } from '../ruleset';
import type { FetchLike, FetchLikeResponse } from './probe';
import {
  HOME,
  HOME_ROBOTS,
  networkSource,
  respond,
  routed,
  ruleResult,
  tick,
} from './node.test-utils';

const CHUNK = 64 * 1024;

/** A body that never ends, counting what was taken and whether it was dropped. */
function endless(status: number, headers: Readonly<Record<string, string>> = {}) {
  const seen = { bytes: 0, cancelled: false };
  async function* chunks(): AsyncGenerator<Uint8Array> {
    for (;;) {
      await tick();
      seen.bytes += CHUNK;
      yield new Uint8Array(CHUNK).fill(32);
    }
  }
  const body = Object.assign(chunks(), {
    cancel: async () => {
      await tick();
      seen.cancelled = true;
    },
  });
  const response: FetchLikeResponse = { ...respond({ status, headers }), body };
  return { response, seen };
}

describe('collector limits', () => {
  it('reads a body no further than the ceiling, and makes no page of it', async () => {
    const { response, seen } = endless(200);
    const evidence = await collectNetwork({
      url: HOME,
      headers: [null],
      fetchImpl: async () => {
        await tick();
        return response;
      },
    });

    const [probe] = networkSource(evidence).probes;
    expect(probe?.bodyTruncated).toBe(true);
    expect(probe?.bodyHash).toBeUndefined();
    expect(evidence.pages).toEqual([]);
    expect(seen.bytes).toBeLessThanOrEqual(MAX_BODY_BYTES + CHUNK);
  });

  it('drops the body of a redirect', async () => {
    const moved = endless(302, { location: 'https://example.com/uk/' });
    const fetchImpl: FetchLike = async (url) => {
      await tick();
      return url === HOME ? moved.response : respond({ status: 200, body: 'ok' });
    };
    await createProber({ vantage: LOCAL_VANTAGE, fetchImpl }).probe({
      url: HOME,
      acceptLanguage: null,
    });

    expect(moved.seen).toEqual({ bytes: 0, cancelled: true });
  });

  it('reads robots.txt up to its own ceiling, dropping the line it cut', async () => {
    // The ceiling falls just after `Disallow: /` of a longer rule.
    const head = 'User-agent: *\n';
    const rule = 'Disallow: /';
    const padding = `#${' '.repeat(MAX_ROBOTS_BYTES - head.length - rule.length - 2)}\n`;
    const uk = 'https://example.com/uk/';
    const evidence = await collectNetwork({
      url: HOME,
      headers: [null],
      followDeclaredTargets: true,
      fetchImpl: routed({
        [HOME]: {
          status: 200,
          body: `<html lang="en"><head><link rel="alternate" hreflang="uk" href="/uk/"></head></html>`,
        },
        [HOME_ROBOTS]: { status: 200, body: `${head}${padding}${rule}private/\n` },
        [uk]: { status: 200, body: '<html lang="uk"></html>' },
      }),
    });

    expect(networkSource(evidence).probes.map((probe) => probe.url)).toEqual([HOME, uk]);
  });

  it('considers a bounded number of declared targets, and records the cut', async () => {
    const declared = MAX_DECLARED_TARGETS + 5;
    const links = Array.from(
      { length: declared },
      (_, index) => `<link rel="alternate" hreflang="uk" href="/v${index}/">`,
    ).join('');
    const evidence = await collectNetwork({
      url: HOME,
      headers: [null],
      budget: declared * 2,
      followDeclaredTargets: true,
      ignoreRobots: true,
      fetchImpl: async (url) => {
        await tick();
        return respond({ status: 200, body: url === HOME ? `<head>${links}</head>` : 'ok' });
      },
    });

    const source = networkSource(evidence);
    expect(source.probes).toHaveLength(1 + MAX_DECLARED_TARGETS);
    expect(source.declaredTargetsCut).toEqual({ declared, considered: MAX_DECLARED_TARGETS });
    // Hundreds of pages are collected here; the default limit is tight on a busy machine.
  }, 30_000);

  it('says a declared target it cut was not read, not that it is unreachable', async () => {
    const uk = 'https://example.com/uk/';
    const home =
      '<html lang="en"><head><link rel="alternate" hreflang="uk" href="/uk/"></head>' +
      '<body><nav><a href="/">en</a><a href="/uk/">uk</a></nav></body></html>';
    const evidence = await collectNetwork({
      url: HOME,
      headers: [null],
      followDeclaredTargets: true,
      ignoreRobots: true,
      fetchImpl: async (url) => {
        await tick();
        return url === uk ? endless(200).response : respond({ status: 200, body: home });
      },
    });

    const result = ruleResult(
      evaluate(evidence, CORE_RULESET),
      'core/hreflang-target-unresolvable',
    );
    expect(result.verdict).toBe('not-applicable');
  });
});
