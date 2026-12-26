/**
 * What a run could not read is never passed as checked, over a real localhost
 * server and the default transport.
 */

import { createServer } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MAX_BODY_BYTES } from './assemble';
import { collectNetwork } from './node';
import type { NetworkCollectOptions } from './node';
import { evaluate } from '../evaluate';
import { CORE_RULESET } from '../ruleset';

let server: Server;
let origin = '';

const link = (hreflang: string, path: string): string =>
  `<link rel="alternate" hreflang="${hreflang}" href="${origin}${path}">`;

const html = (lang: string, head: string, text = lang): string =>
  `<html lang="${lang}"><head>${head}</head><body><p>${text}</p></body></html>`;

/** `/cut/` honours the header, but its Russian answer is over the body ceiling. */
function negotiated(request: IncomingMessage): string {
  const asked = request.headers['accept-language'] ?? 'uk';
  const head = link('uk', '/cut/') + link('en', '/cut/') + link('ru', '/cut/');
  return html(asked, head, asked === 'ru' ? ' '.repeat(MAX_BODY_BYTES) : asked);
}

function answer(request: IncomingMessage, response: ServerResponse): void {
  const path = request.url ?? '/';
  if (path === '/robots.txt') {
    response.end('User-agent: *\nDisallow: /closed/\n');
    return;
  }
  if (path.startsWith('/loop/')) {
    response.writeHead(302, { location: `/loop/${Number(path.slice(6)) + 1}` }).end();
    return;
  }
  const back = link('uk', '/long/') + link('en', '/loop/0');
  const pages: Readonly<Record<string, string>> = {
    '/cut/': negotiated(request),
    '/long/': html('uk', back + link('fr', '/fr/')),
    '/fr/': html('fr', back + link('fr', '/fr/')),
    '/robots/': html('uk', link('uk', '/robots/') + link('en', '/closed/') + link('fr', '/back/')),
    '/back/': html('fr', link('uk', '/robots/') + link('en', '/closed/') + link('fr', '/back/')),
    // Answers differ by header, so a run without `--follow` has two pages.
    '/plain/': html(
      'uk',
      link('uk', '/plain/') + link('en', '/en/'),
      request.headers['accept-language'] ?? '',
    ),
  };
  response.writeHead(pages[path] === undefined ? 404 : 200).end(pages[path]);
}

beforeAll(async () => {
  server = createServer(answer);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  origin = `http://127.0.0.1:${typeof address === 'object' ? (address?.port ?? 0) : 0}`;
});

afterAll(() => {
  server.closeAllConnections();
  server.close();
});

async function verdictsAt(
  path: string,
  options: Partial<NetworkCollectOptions>,
  rules: readonly string[],
) {
  const evidence = await collectNetwork({ url: `${origin}${path}`, headers: [null], ...options });
  const { results } = evaluate(evidence, CORE_RULESET);
  return rules.map((rule) => results.find((result) => result.rule === rule)?.verdict);
}

const TARGET_RULES = [
  'core/hreflang-not-reciprocal',
  'core/hreflang-target-wrong-language',
  'core/switch-no-effect',
];

describe('what a run did not read', () => {
  it('passes no serving rule over a language whose body was cut', async () => {
    const verdicts = await verdictsAt('/cut/', { headers: [null, 'uk', 'en', 'ru'] }, [
      'core/serving-declared-never-served',
      'core/serving-header-partial',
    ]);

    expect(verdicts).toEqual(['not-applicable', 'not-applicable']);
  });

  it.each(['/long/', '/robots/'])('passes no target rule from %s', async (path) => {
    const verdicts = await verdictsAt(path, { followDeclaredTargets: true }, TARGET_RULES);

    expect(verdicts).toEqual(['not-applicable', 'not-applicable', 'not-applicable']);
  });

  it('keeps the verdict of a run that requests no targets', async () => {
    const verdicts = await verdictsAt('/plain/', { headers: [null, 'en'] }, [
      'core/hreflang-not-reciprocal',
    ]);

    expect(verdicts).toEqual(['pass']);
  });
});
