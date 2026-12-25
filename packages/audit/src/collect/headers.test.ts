import { describe, expect, it } from 'vitest';
import { collectNetwork } from './node';
import { publishableHeaders } from './headers';
import { renderReportArtifact } from '../artifact';
import { evaluate } from '../evaluate';
import { CORE_RULESET } from '../ruleset';
import { HOME, networkSource, routed } from './node.test-utils';

function published(cookie: string) {
  return publishableHeaders({ 'set-cookie': cookie });
}

describe('publishableHeaders', () => {
  it('keeps every name, and only the values that describe the resource', () => {
    expect(
      publishableHeaders({
        vary: 'Accept-Language',
        link: '<https://example.com/uk/>; rel="alternate"; hreflang="uk"',
        'x-client-ip': '203.0.113.7',
        'set-cookie': 'sid=s3cret; Expires=Thu, 01 Jan 2026 00:00:00 GMT, geo=UA; Path=/',
      }),
    ).toEqual({
      vary: 'Accept-Language',
      link: '<https://example.com/uk/>; rel="alternate"; hreflang="uk"',
      'x-client-ip': '(withheld)',
      'set-cookie': 'sid=(withheld), geo=(withheld)',
    });
  });

  it('keeps no part of a value that holds a comma, joined or not', () => {
    expect(published('s=AAAA,U2VjcmV0==; Path=/')).toEqual({ 'set-cookie': 's=(withheld)' });
    expect(published('a=1; Path=/, b=AAAA,U2VjcmV0==; Path=/')).toEqual({
      'set-cookie': 'a=(withheld), b=(withheld)',
    });
  });

  it('reduces each cookie the Node collector receives on its own', async () => {
    const headers = new Headers();
    headers.append('set-cookie', 's=AAAA,U2VjcmV0==');
    headers.append('set-cookie', 'geo=UA');
    const evidence = await collectNetwork({
      url: HOME,
      headers: [null],
      fetchImpl: async () => {
        await Promise.resolve();
        return new Response('<html lang="uk"></html>', { headers });
      },
    });

    expect(networkSource(evidence).probes[0]?.responseHeaders['set-cookie']).toBe(
      's=(withheld), geo=(withheld)',
    );
  });

  it('leaves no cookie value in the evidence or the exported file', async () => {
    const evidence = await collectNetwork({
      url: HOME,
      headers: [null],
      fetchImpl: routed({
        [HOME]: {
          status: 302,
          headers: { location: '/uk/', 'set-cookie': 'sid=s3cret-first' },
        },
        'https://example.com/uk/': {
          status: 200,
          headers: { 'set-cookie': 'sid=s3cret-final', 'x-client-ip': '203.0.113.7' },
          body: '<html lang="uk"></html>',
        },
      }),
    });
    const file = renderReportArtifact({
      report: evaluate(evidence, CORE_RULESET),
      evidence,
      target: HOME,
      generatedAt: '2026-01-01T00:00:00.000Z',
    });

    expect(networkSource(evidence).probes[0]?.responseHeaders['set-cookie']).toBe('sid=(withheld)');
    expect(file).not.toContain('s3cret');
    expect(file).not.toContain('203.0.113.7');
  });
});
