import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { contentStringsEn } from '../../../apps/extension/src/lib/i18n/content-strings-en';
import { contentStringsUk } from '../../../apps/extension/src/lib/i18n/content-strings-uk';
import { resolveRoute, SCENES } from '../src/mock/routes';
import { COPY } from '../src/mock/sites/tochka24';
import { beforePlan, CURTAIN, listingPlan, SHOTS, smokePlan } from '../src/capture/shots';

/** Maestro regexes are full-match, like JS `^(?:…)$`. */
const fullMatch = (pattern: string, text: string): boolean =>
  new RegExp(`^(?:${pattern})$`).test(text);

describe('shot expectations follow the extension copy', () => {
  it.each([
    ['uk', contentStringsUk],
    ['en', contentStringsEn],
  ] as const)('the %s curtain regex matches both curtain labels', (locale, strings) => {
    expect(fullMatch(CURTAIN[locale], strings.contentHidden.ariaLabel)).toBe(true);
    expect(fullMatch(CURTAIN[locale], strings.contentHidden.ariaLabelRussian)).toBe(true);
  });
});

const html = (url: string): string => {
  const u = new URL(url);
  return resolveRoute(u.hostname, `${u.pathname}${u.search}`)?.body ?? '';
};

describe('shot plans', () => {
  it('the listing plan carries each shot with its locale assertions', () => {
    const plan = listingPlan('en');
    expect(plan.map((shot) => shot.id)).toEqual(SHOTS.map((shot) => shot.id));
    expect(plan[0]?.env).toEqual({ V: CURTAIN.en, A: SHOTS[0]?.expect.en.absent });
  });
  it('every after shot has exactly one before, in the same run', () => {
    const after = listingPlan('uk');
    const before = beforePlan('uk');
    expect(before.map((shot) => shot.id)).toEqual(after.map((shot) => `${shot.id}-before`));
    // Same flow, except where the after taps Movar's own UI (YouTube's "Hide all").
    expect(before.map((shot) => shot.flow)).toEqual(
      after.map((shot) => (shot.flow === 'shot-youtube-hide-all' ? 'shot-youtube' : shot.flow)),
    );
    expect(after.at(-1)?.flow).toBe('shot-youtube-hide-all');
    expect(new Set([...before, ...after].map((shot) => shot.id)).size).toBe(after.length * 2);
  });
  it('the before pass opens the Movar-off states with page-content assertions', () => {
    const before = beforePlan('en');
    expect(before.map((shot) => shot.url)).toEqual([
      SCENES.google.startUrl,
      SCENES.tochka24.startUrl,
      SCENES.tochka24.finalUrl,
      SCENES.youtube.startUrl,
    ]);
    expect(before[0]?.env).toEqual({ V: '.*Борщ классический.*', A: CURTAIN.en });
    expect(before[1]?.env['V']).toBe('.*(Выберите язык|Русский).*');
    expect(before[2]?.env['V']).toBe('.*Русский.*');
    expect(before[3]?.env).toEqual({ V: '.*Как приготовить идеальный борщ.*', A: CURTAIN.en });
    expect(beforePlan('uk')[0]?.env['A']).toBe(CURTAIN.uk);
  });
  it('the gate check flags the gate and the bare Russian option', () => {
    const absent = listingPlan('uk').find((shot) => shot.id === 'site-no-modal')?.env['A'] ?? '';
    expect(fullMatch(absent, 'Оберіть мову / Выберите язык')).toBe(true);
    expect(fullMatch(absent, 'Русский')).toBe(true);
  });
  it('the menu flow waits for something the closed menu button does not say', () => {
    // «Мова: Українська» on the closed button matched the shot's own "visible"
    // regex, so a capture with the menu shut passed (run 51657757894).
    const flow = readFileSync(
      path.join(import.meta.dirname, '../maestro/shot-site-menu.yaml'),
      'utf8',
    );
    const opened = /tapOn:[\s\S]*?extendedWaitUntil:\s+visible: '([^']+)'/.exec(flow)?.[1] ?? '';
    expect(fullMatch(opened, 'English')).toBe(true);
    expect(fullMatch(opened, COPY.uk.menuLabel)).toBe(false);
  });
  it.each([
    ['uk', contentStringsUk],
    ['en', contentStringsEn],
  ] as const)(
    "no %s after-shot's absent check matches Movar's own note about what it hid",
    (locale, strings) => {
      // iPad Safari keeps the note in the accessibility tree (CI runs 17 and 19).
      const note = strings.pickerSurvivor.body.replace('{languages}', 'Русский');
      for (const shot of listingPlan(locale)) {
        expect(fullMatch(shot.env['A'] ?? '', note), `${shot.id} vs "${note}"`).toBe(false);
      }
    },
  );

  it('the Russian assertions are on the pages the mock serves for those urls', () => {
    const [search, gate, menu, youtube] = beforePlan('uk');
    expect(html(search?.url ?? '')).toContain('Борщ классический');
    expect(html(gate?.url ?? '')).toContain('Выберите язык');
    expect(html(menu?.url ?? '')).toContain('Русский');
    expect(html(youtube?.url ?? '')).toContain('Как приготовить идеальный борщ');
  });
  it('the youtube feed leads with the Russian tile, a Ukrainian one right after it', () => {
    const body = html(SCENES.youtube.startUrl);
    const ru = body.indexOf('Как приготовить идеальный борщ');
    const uk = body.indexOf('Карпатські полонини');
    expect(ru).toBeGreaterThan(-1);
    expect(uk).toBeGreaterThan(ru);
    // Only the Ukrainian tile's own title opens between the two: no tile in between.
    expect(body.slice(ru, uk).match(/<h3>/g)).toHaveLength(1);
  });
  it('the smoke plan is one assertion-free shot of the given url', () => {
    expect(smokePlan('http://localhost:1/')).toEqual([
      { id: 'smoke', url: 'http://localhost:1/', flow: 'shot-smoke', env: {} },
    ]);
  });
});
