import { describe, expect, it } from 'vitest';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import nodePath from 'node:path';
import { evaluate } from '../evaluate';
import type { Evidence } from '../evidence';
import { CORE_RULESET } from '../ruleset';
import { encodeSingleByte } from './charset.test-utils';
import { collectFilesystem, collectNetwork } from './node';
import { firstPage, HOME, networkSource, ruleResult, tick } from './node.test-utils';
import type { FetchLike } from './probe';

const HEADER_1251 = 'text/html; charset=windows-1251';
const META_1251 = '<meta http-equiv="Content-Type" content="text/html; charset=windows-1251">';
const PASSAGES = [
  'Його батько їздив щотижня до міста, щоб купити свіжий хліб і молоко.',
  'Ця сторінка розповідає про історію нашого підприємства та його працівників.',
  'Замовлення приймаємо щодня, крім неділі, і доставляємо по всій Україні.',
  'Якщо виникли запитання, телефонуйте нам або пишіть на електронну пошту.',
  'Щотижня ми публікуємо нові статті про історію та культуру нашого краю.',
  'Її засновники відкрили перший магазин ще за часів незалежності.',
];

/** Ukrainian prose under `<html lang="ru">`: only the text itself says `uk`. */
const page = (head = ''): string =>
  `<html lang="ru"><head>${head}</head><body>${PASSAGES.map((text) => `<p>${text}</p>`).join('')}</body></html>`;

const cp1251 = (text: string) => encodeSingleByte(text, 'windows-1251');

/** The platform's own `Response`, so what is decoded is what `fetch` returns. */
function serving(body: (acceptLanguage: string | undefined) => BodyInit, type: string): FetchLike {
  return async (_url, init) => {
    await tick();
    return new Response(body(init.headers['accept-language']), {
      headers: { 'content-type': type },
    });
  };
}

async function auditServed(body: BodyInit, contentType: string): Promise<Evidence> {
  return collectNetwork({
    url: HOME,
    headers: [null],
    fetchImpl: serving(() => body, contentType),
  });
}

/** What was collected, and what the shipped rules made of it. */
function readingOf(evidence: Evidence) {
  const { findings } = ruleResult(
    evaluate(evidence, CORE_RULESET),
    'core/content-contradicts-declaration',
  );
  return {
    texts: firstPage(evidence).document.textNodes.map((node) => node.text),
    findings: findings.map((finding) => finding.summary),
  };
}

const READS_AS_UKRAINIAN = {
  texts: PASSAGES,
  findings: [expect.stringMatching(/^uk is the largest classified share .* declares ru;/u)],
};

describe('a page that is not UTF-8', () => {
  it('reads as Ukrainian when the header declares windows-1251', async () => {
    expect(readingOf(await auditServed(cp1251(page()), HEADER_1251))).toEqual(READS_AS_UKRAINIAN);
  });

  it('reads as Ukrainian when only the markup declares windows-1251', async () => {
    expect(readingOf(await auditServed(cp1251(page(META_1251)), 'text/html'))).toEqual(
      READS_AS_UKRAINIAN,
    );
  });

  it('reads as Ukrainian from a build on disk', async () => {
    const root = await mkdtemp(nodePath.join(tmpdir(), 'movar-audit-1251-'));
    await writeFile(nodePath.join(root, 'index.html'), cp1251(page(META_1251)));
    expect(readingOf(await collectFilesystem({ root }))).toEqual(READS_AS_UKRAINIAN);
  });

  /**
   * Decoded as UTF-8, two Cyrillic bodies of one length are the same run of
   * replacement characters, and a site that honours the header is reported as
   * ignoring it.
   */
  it('keeps two versions apart that differ only in their Cyrillic', async () => {
    const evidence = await collectNetwork({
      url: HOME,
      headers: ['uk', 'ru'],
      fetchImpl: serving(
        (language) =>
          cp1251(`<html><body><p>${language === 'uk' ? 'так' : 'что'}</p></body></html>`),
        HEADER_1251,
      ),
    });
    expect(new Set(networkSource(evidence).probes.map((probe) => probe.bodyHash)).size).toBe(2);
    expect(evidence.pages).toHaveLength(2);
  });
});

/** One document is one identity, however its bytes were written. */
it('hashes the decoded text, so an encoding does not change a page', async () => {
  const served = await Promise.all([
    auditServed(cp1251(page()), HEADER_1251),
    auditServed(page(), 'text/html; charset=utf-8'),
    auditServed(`\uFEFF${page()}`, 'text/html'),
  ]);
  const hashes = served.flatMap((run) => networkSource(run).probes.map((probe) => probe.bodyHash));
  expect(new Set(hashes).size).toBe(1);
});

/** `fetch` hands headers over one character per byte; the site named `/укр/`. */
it('follows a Location sent as raw UTF-8 to the URL the site named', async () => {
  const target = new URL('/укр/', HOME).href;
  const location = String.fromCodePoint(...new TextEncoder().encode('/укр/'));
  const evidence = await collectNetwork({
    url: HOME,
    headers: [null],
    fetchImpl: async (url) => {
      await tick();
      return url === target
        ? new Response(page())
        : new Response(null, { status: 302, headers: { location } });
    },
  });
  expect(firstPage(evidence).url).toBe(target);
  expect(networkSource(evidence).probes[0]?.redirectChain).toEqual([
    { url: HOME, status: 302, location: '/укр/' },
  ]);
});
