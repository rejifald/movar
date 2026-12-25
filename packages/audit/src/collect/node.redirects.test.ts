import { describe, expect, it } from 'vitest';
import { collectNetwork } from './node';
import { evaluate } from '../evaluate';
import { CORE_RULESET, UA_PACK_FAMILIES, withPack } from '../ruleset';
import type { Report } from '../report';
import type { Stub } from './node.test-utils';
import { routed, ruleResult } from './node.test-utils';

const SHOP = 'https://shop.example.ua/';
const WWW_UK = 'https://www.shop.example.ua/uk/';
const DECLARED_UK = `${SHOP}uk/`;
const MOVED_UK = `${SHOP}ua/`;
const HREFLANG_RULE = 'core/hreflang-target-unresolvable';
const PICKER_RULE = 'core/picker-target-unresolvable';
const ABSENT_RULE = 'ua/state-language-absent';

const UKRAINIAN: Stub = html('<html lang="uk"><body><p>українське тіло</p></body></html>');

function html(body: string): Stub {
  return { status: 200, headers: { 'content-type': 'text/html' }, body };
}

function movedTo(location: string): Stub {
  return { status: 301, headers: { location } };
}

function russian(head: string, body = ''): Stub {
  return html(
    `<html lang="ru"><head>${head}</head><body>${body}<p>русский текст</p></body></html>`,
  );
}

function alternate(href: string): string {
  return `<link rel="alternate" hreflang="uk" href="${href}">`;
}

async function audit(routes: Readonly<Record<string, Stub>>): Promise<Report> {
  const evidence = await collectNetwork({
    url: SHOP,
    followDeclaredTargets: true,
    ignoreRobots: true,
    fetchImpl: routed(routes),
  });
  return evaluate(evidence, withPack(CORE_RULESET, ...UA_PACK_FAMILIES));
}

describe('a declared target that redirects to a page the run collected', () => {
  const moved = { [DECLARED_UK]: movedTo(MOVED_UK), [MOVED_UK]: UKRAINIAN };

  it('is reached for an hreflang alternate', async () => {
    const report = await audit({ [SHOP]: russian(alternate(DECLARED_UK)), ...moved });
    expect(ruleResult(report, HREFLANG_RULE).findings).toEqual([]);
    expect(ruleResult(report, ABSENT_RULE).findings).toEqual([]);
  });

  it('is reached for a picker entry', async () => {
    const picker =
      '<ul class="lang-switcher"><li><a href="/">Русский</a></li>' +
      '<li><a href="/uk/">Українська</a></li></ul>';
    const report = await audit({ [SHOP]: russian('', picker), ...moved });
    expect(ruleResult(report, PICKER_RULE).findings).toEqual([]);
    expect(ruleResult(report, ABSENT_RULE).findings).toEqual([]);
  });

  it('is reached from a www address that redirects to the bare domain', async () => {
    const report = await audit({
      [SHOP]: russian(alternate(WWW_UK)),
      [WWW_UK]: movedTo(DECLARED_UK),
      [DECLARED_UK]: UKRAINIAN,
    });
    expect(ruleResult(report, HREFLANG_RULE).findings).toEqual([]);
  });

  it.each([
    ['an hreflang alternate', alternate(DECLARED_UK), ''],
    [
      'a picker entry',
      '',
      '<ul class="lang-switcher"><li><a href="/">Русский</a></li>' +
        '<li><a href="/uk/">Українська</a></li></ul>',
    ],
  ])('stays credited, not collected, when %s ends on another language', async (_, head, body) => {
    const report = await audit({
      [SHOP]: russian(head, body),
      [DECLARED_UK]: movedTo(`${SHOP}en/`),
      [`${SHOP}en/`]: html('<html lang="en"><body><p>English text</p></body></html>'),
    });
    expect(ruleResult(report, ABSENT_RULE).findings).toEqual([
      expect.objectContaining({
        verdict: 'info',
        summary: expect.stringMatching(/did not collect/),
      }),
    ]);
  });

  it('is not reached when the redirect comes back to the declaring page', async () => {
    const report = await audit({
      [SHOP]: russian(alternate(DECLARED_UK)),
      [DECLARED_UK]: movedTo(SHOP),
    });
    expect(ruleResult(report, HREFLANG_RULE).verdict).toBe('fail');
  });
});
