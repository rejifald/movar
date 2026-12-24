import { describe, expect, it } from 'vitest';
import { defaultSettings } from '@movar/settings';
import type { MovarSettings } from '@movar/settings';

import type { HiddenSummary } from './messaging';
import type { StandDownState } from './stand-down';
import { PAUSED, standDownState } from './stand-down.test-utils';
import { resolveActionIconState, resolveHero } from './status-resolver';

function makeSettings(over: Partial<MovarSettings> = {}): MovarSettings {
  return { ...defaultSettings, ...over };
}

function makeHidden(over: Partial<HiddenSummary> = {}): HiddenSummary {
  return {
    languages: [],
    containers: 0,
    feedCurtained: 0,
    feedHidden: 0,
    pageLang: null,
    userOverride: false,
    switchSuppressed: false,
    ...over,
  };
}

const PAGE = 'https://example.com/article';

const HOST = 'example.com';
const SNOOZED = { snoozed: [{ host: HOST, until: 1000 }] };

describe('resolveActionIconState — the 6 toolbar postures', () => {
  it.each<[string, StandDownState, HiddenSummary | null, string | null, string]>([
    [
      'off, over everything per-tab',
      standDownState({ enabled: false, allowlist: [HOST] }, SNOOZED),
      makeHidden({ feedHidden: 3 }),
      PAGE,
      'off',
    ],
    [
      'paused, over exempt and a concealment',
      standDownState({ allowlist: [HOST] }, PAUSED),
      makeHidden({ feedCurtained: 2 }),
      PAGE,
      'paused',
    ],
    ['exempt', standDownState({ allowlist: [HOST] }), makeHidden(), PAGE, 'exempt'],
    [
      'exempt when turned off from the crash screen',
      standDownState({}, { untilUpdate: [HOST] }),
      makeHidden(),
      PAGE,
      'exempt',
    ],
    ['paused when snoozed', standDownState({}, SNOOZED), makeHidden(), PAGE, 'paused'],
    [
      'paused on a subdomain of a snoozed site',
      standDownState({}, SNOOZED),
      makeHidden(),
      'https://news.example.com/',
      'paused',
    ],
    ['attention when nothing answers on a web page', standDownState(), null, PAGE, 'attention'],
    [
      'blocking while concealing',
      standDownState(),
      makeHidden({ languages: ['ru'] }),
      PAGE,
      'blocking',
    ],
    ['active on a clean page', standDownState(), makeHidden(), PAGE, 'active'],
    [
      'active on a page in a preferred language',
      standDownState({ priority: ['uk', 'en'] }),
      makeHidden({ pageLang: 'uk' }),
      PAGE,
      'active',
    ],
    [
      'active on a blocked page with nothing concealed',
      standDownState({ blocked: ['ru'] }),
      makeHidden({ pageLang: 'ru' }),
      PAGE,
      'active',
    ],
    ['active on a non-web tab', standDownState(), null, null, 'active'],
  ])('%s', (_what, state, hidden, url, expected) => {
    expect(resolveActionIconState(state, hidden, url)).toBe(expected);
  });
});

describe('resolveHero — site access', () => {
  it('noAccess when nothing answered and access is confirmed missing', () => {
    expect(resolveHero(null, null, true, makeSettings(), 'missing')).toEqual({
      kind: 'noAccess',
    });
  });

  it('noAccess outranks noPage: an unreadable tab URL is what missing access looks like', () => {
    expect(resolveHero(null, null, false, makeSettings(), 'missing')).toEqual({
      kind: 'noAccess',
    });
  });

  it('keeps reload when access is granted or the check was inconclusive', () => {
    for (const access of ['granted', 'unknown'] as const) {
      expect(resolveHero(null, null, true, makeSettings(), access)).toEqual({
        kind: 'reload',
      });
    }
    // Default (callers that never read access) is today's reload prompt.
    expect(resolveHero(null, null, true, makeSettings())).toEqual({ kind: 'reload' });
  });

  it('a content-script answer wins over missing access (Chromium injects without the grant)', () => {
    expect(
      resolveHero(null, makeHidden({ feedCurtained: 2 }), true, makeSettings(), 'missing'),
    ).toEqual({ kind: 'hiding', languages: [] });
  });

  it('a content-script answer wins over an unreadable URL', () => {
    // Chromium without the optional grant: the content script answers, but the
    // tab URL is hidden from the extension.
    expect(resolveHero(null, makeHidden({ pageLang: 'uk' }), false, makeSettings())).toEqual({
      kind: 'served',
      language: 'uk',
    });
  });

  it('a reason to stand down outranks missing access', () => {
    const hero = resolveHero(
      { reason: 'snoozed', until: 123 },
      null,
      true,
      makeSettings(),
      'missing',
    );
    expect(hero).toEqual({ kind: 'snoozed', until: 123 });
  });
});

describe('resolveActionIconState — site access', () => {
  it.each<[string, StandDownState, HiddenSummary | null, string | null, string]>([
    ['attention on a silent page, like the popup hero', standDownState(), null, PAGE, 'attention'],
    [
      'attention on an unreadable tab (Firefox without the grant)',
      standDownState(),
      null,
      null,
      'attention',
    ],
    [
      'blocking on an unreadable tab that is concealing (Chromium without the grant)',
      standDownState(),
      makeHidden({ feedCurtained: 1 }),
      null,
      'blocking',
    ],
    ['off still outranks it', standDownState({ enabled: false }), null, PAGE, 'off'],
    ['paused still outranks it', standDownState({}, PAUSED), null, PAGE, 'paused'],
  ])('%s', (_what, state, hidden, url, expected) => {
    expect(resolveActionIconState(state, hidden, url, 'missing')).toBe(expected);
  });
});
