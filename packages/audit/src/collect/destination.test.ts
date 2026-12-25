import { describe, expect, it } from 'vitest';
import { collectNetwork, createProber, LOCAL_VANTAGE } from './node';
import { isNonPublicAddress, createDestinationCheck } from './destination';
import { evaluate } from '../evaluate';
import { CORE_RULESET } from '../ruleset';
import { HOME, networkSource, recording, routed, ruleResult, tick } from './node.test-utils';

/** A resolver that answers from a map, and with a public address otherwise. */
function resolving(names: Readonly<Record<string, string>>) {
  return async (hostname: string) => {
    await tick();
    return [names[hostname] ?? '93.184.216.34'];
  };
}

const INSIDE = 'http://inside.example/uk/';

const page = (href: string) =>
  `<html lang="en"><head><link rel="alternate" hreflang="uk" href="${href}"></head>` +
  '<body><p>english body</p></body></html>';

async function collectFrom(url: string, routes: Parameters<typeof routed>[0]) {
  const asked: string[] = [];
  const evidence = await collectNetwork({
    url,
    headers: [null],
    followDeclaredTargets: true,
    ignoreRobots: true,
    fetchImpl: recording(asked, routed(routes)),
    resolveHost: resolving({
      'inside.example': '10.0.0.7',
      'uk.inside.example': '10.0.0.8',
      localhost: '127.0.0.1',
    }),
  });
  return { evidence, asked };
}

describe('isNonPublicAddress', () => {
  it.each([
    '127.0.0.1',
    '10.1.2.3',
    '172.16.0.1',
    '192.168.1.1',
    '169.254.169.254',
    '100.64.0.1',
    '0.0.0.0',
    '::',
    '::1',
    '::ffff:127.0.0.1',
    '::ffff:a00:1',
    'fd00::1',
    'fe80::1',
    '64:ff9b::7f00:1',
    '64:ff9b::a9fe:a9fe',
  ])('refuses %s', (address) => {
    expect(isNonPublicAddress(address)).toBe(true);
  });

  it.each([
    '93.184.216.34',
    '172.32.0.1',
    '::ffff:93.184.216.34',
    '2606:4700::1',
    '64:ff9b::5db8:d822',
  ])('allows %s', (address) => {
    expect(isNonPublicAddress(address)).toBe(false);
  });
});

describe('request destinations', () => {
  it.each([
    'http://127.0.0.1:8080/',
    'http://[::1]/',
    'http://[::ffff:127.0.0.1]/',
    'http://0x7f.1/',
    INSIDE,
  ])('does not follow a redirect to %s', async (location) => {
    const { evidence, asked } = await collectFrom(HOME, {
      [HOME]: { status: 302, headers: { location } },
    });

    expect(asked).toEqual([HOME]);
    const [probe] = networkSource(evidence).probes;
    expect(probe?.refused).toBe('non-public-address');
    expect(probe?.redirectChainTruncated).toBe(true);
    expect(probe?.redirectChain.at(-1)?.location).toBe(location);
  });

  it('does not request a declared target there, and accuses nobody', async () => {
    // A second target that resolves is what grants the traversal rules a run.
    const de = 'https://example.com/de/';
    const home = page(INSIDE).replace(
      '</head>',
      `<link rel="alternate" hreflang="de" href="${de}">$&`,
    );
    const { evidence, asked } = await collectFrom(HOME, {
      [HOME]: { status: 200, body: home },
      [de]: { status: 200, body: '<html lang="de"><body><p>text</p></body></html>' },
    });

    expect(asked).toEqual([HOME, de]);
    expect(networkSource(evidence).probes[1]).toMatchObject({
      url: INSIDE,
      outcome: 'error',
      refused: 'non-public-address',
    });
    const report = evaluate(evidence, CORE_RULESET);
    const result = ruleResult(report, 'core/hreflang-target-unresolvable');
    expect(result.verdict).toBe('not-applicable');
    expect(result.findings).toEqual([]);
  });

  it('requests only http and https', async () => {
    const { evidence, asked } = await collectFrom(HOME, {
      [HOME]: { status: 302, headers: { location: 'file:///etc/hosts' } },
    });

    expect(asked).toEqual([HOME]);
    expect(networkSource(evidence).probes[0]?.refused).toBe('unsupported-scheme');
  });

  it('follows redirects and targets on the host the operator typed', async () => {
    const typed = 'http://localhost:4321/';
    const uk = 'http://localhost:4321/uk/';
    const { evidence, asked } = await collectFrom(typed, {
      [typed]: { status: 200, body: page(uk) },
      [uk]: { status: 200, body: '<html lang="uk"><body><p>тіло</p></body></html>' },
    });

    expect(asked).toEqual([typed, uk]);
    expect(evidence.pages).toHaveLength(2);
  });

  it.each([
    ['http://localhost:4321/', 'http://127.0.0.1:4321/uk/'],
    ['http://localhost:4321/', 'http://uk.localhost:4321/'],
    ['http://localhost:4321/', 'http://localhost.:4321/uk/'],
    ['http://inside.example/', 'http://uk.inside.example/'],
  ])('follows from the non-public %s to %s', async (typed, location) => {
    const { asked } = await collectFrom(typed, {
      [typed]: { status: 302, headers: { location } },
      [location]: { status: 200, body: 'ok' },
    });

    expect(asked).toEqual([typed, location]);
  });

  it('counts the name lookup against the timeout', async () => {
    const prober = createProber({
      vantage: LOCAL_VANTAGE,
      timeoutMs: 20,
      fetchImpl: routed({}),
      resolveHost: async () =>
        new Promise<readonly string[]>(() => {
          // Never answers.
        }),
    });
    const { probe } = await prober.probe({ url: HOME, acceptLanguage: null });

    expect(probe.outcome).toBe('error');
    expect(prober.spent()).toBe(1);
  });
});

describe('a typed host with a public and a non-public answer', () => {
  it('does not open the rest of the run to non-public destinations', async () => {
    const check = createDestinationCheck({
      operatorUrls: ['http://mixed.test/'],
      resolveHost: async (host) => {
        await Promise.resolve();
        return host === 'mixed.test' ? ['93.184.216.34', '127.0.0.1'] : ['127.0.0.1'];
      },
    });

    expect(await check('http://other.test/')).toEqual({ refused: 'non-public-address' });
  });
});

describe('the destination check', () => {
  it('ignores a typed URL it cannot read, and leaves one to the transport', async () => {
    const check = createDestinationCheck({
      operatorUrls: ['not a url'],
      resolveHost: resolving({}),
    });

    expect(await check('http://127.0.0.1/')).toEqual({ refused: 'non-public-address' });
    expect(await check('http://')).toEqual({});
  });

  it('fails on a name that has no address', async () => {
    const check = createDestinationCheck({
      operatorUrls: [HOME],
      resolveHost: async () => {
        await tick();
        return [];
      },
    });

    await expect(check('http://empty.test/')).rejects.toThrow('no address for empty.test');
  });
});
