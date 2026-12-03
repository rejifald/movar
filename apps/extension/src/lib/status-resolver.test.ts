import { describe, expect, it } from 'vitest';
import { defaultSettings } from '@movar/settings';
import type { MovarSettings } from '@movar/settings';

import type { HiddenSummary } from './messaging';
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

describe('resolveActionIconState — the 6 toolbar postures', () => {
  it('off when globally disabled, outranking every per-tab signal', () => {
    // enabled:false wins even with a concealing, snoozed, allowlisted tab.
    expect(
      resolveActionIconState(
        makeSettings({ enabled: false, allowlist: ['example.com'] }),
        false,
        makeHidden({ feedHidden: 3 }),
        PAGE,
        123,
      ),
    ).toBe('off');
  });

  it('paused when globally paused, outranking exempt/blocking', () => {
    expect(
      resolveActionIconState(
        makeSettings({ allowlist: ['example.com'] }),
        true,
        makeHidden({ feedCurtained: 2 }),
        PAGE,
        null,
      ),
    ).toBe('paused');
  });

  it('exempt when the active host is on the allowlist', () => {
    expect(
      resolveActionIconState(
        makeSettings({ allowlist: ['example.com'] }),
        false,
        makeHidden(),
        PAGE,
        null,
      ),
    ).toBe('exempt');
  });

  it('paused when the active host is snoozed', () => {
    expect(
      resolveActionIconState(makeSettings(), false, makeHidden(), PAGE, Date.now() + 1000),
    ).toBe('paused');
  });

  it('attention when an http tab has no content script answer (hidden=null)', () => {
    expect(resolveActionIconState(makeSettings(), false, null, PAGE, null)).toBe('attention');
  });

  it('blocking when the content script is actively concealing', () => {
    expect(
      resolveActionIconState(makeSettings(), false, makeHidden({ languages: ['ru'] }), PAGE, null),
    ).toBe('blocking');
  });

  it('active on a clean page — content script ran, nothing hidden', () => {
    expect(resolveActionIconState(makeSettings(), false, makeHidden(), PAGE, null)).toBe('active');
  });

  it('active on a served preferred-language page', () => {
    expect(
      resolveActionIconState(
        makeSettings({ priority: ['uk', 'en'] }),
        false,
        makeHidden({ pageLang: 'uk' }),
        PAGE,
        null,
      ),
    ).toBe('active');
  });

  it('active on a blocked-language page with nothing concealed (icon collapses served/clean/blocked)', () => {
    expect(
      resolveActionIconState(
        makeSettings({ blocked: ['ru'] }),
        false,
        makeHidden({ pageLang: 'ru' }),
        PAGE,
        null,
      ),
    ).toBe('active');
  });

  it('active on a non-web tab (url null) while enabled', () => {
    expect(resolveActionIconState(makeSettings(), false, null, null, null)).toBe('active');
  });
});

describe('resolveHero — site access', () => {
  it('noAccess when nothing answered and access is confirmed missing', () => {
    expect(resolveHero(null, false, true, makeSettings(), null, false, 'missing')).toEqual({
      kind: 'noAccess',
    });
  });

  it('noAccess outranks noPage: an unreadable tab URL is what missing access looks like', () => {
    expect(resolveHero(null, false, false, makeSettings(), null, false, 'missing')).toEqual({
      kind: 'noAccess',
    });
  });

  it('keeps reload when access is granted or the check was inconclusive', () => {
    for (const access of ['granted', 'unknown'] as const) {
      expect(resolveHero(null, false, true, makeSettings(), null, false, access)).toEqual({
        kind: 'reload',
      });
    }
    // Default (callers that never read access) is today's reload prompt.
    expect(resolveHero(null, false, true, makeSettings())).toEqual({ kind: 'reload' });
  });

  it('a content-script answer wins over missing access (Chromium injects without the grant)', () => {
    expect(
      resolveHero(
        makeHidden({ feedCurtained: 2 }),
        false,
        true,
        makeSettings(),
        null,
        false,
        'missing',
      ),
    ).toEqual({ kind: 'hiding', languages: [] });
  });

  it('a content-script answer wins over an unreadable URL', () => {
    // Chromium without the optional grant: the content script answers, but the
    // tab URL is hidden from the extension.
    expect(resolveHero(makeHidden({ pageLang: 'uk' }), false, false, makeSettings())).toEqual({
      kind: 'served',
      language: 'uk',
    });
  });

  it('exempt and snoozed still outrank missing access', () => {
    expect(resolveHero(null, true, true, makeSettings(), null, false, 'missing').kind).toBe(
      'exempt',
    );
    expect(resolveHero(null, false, true, makeSettings(), 123, false, 'missing').kind).toBe(
      'snoozed',
    );
  });
});

describe('resolveActionIconState — site access', () => {
  it('attention when the tab is silent and access is missing, like the popup hero', () => {
    expect(resolveActionIconState(makeSettings(), false, null, PAGE, null, false, 'missing')).toBe(
      'attention',
    );
  });

  it('attention on an unreadable tab when access is missing (Firefox without the grant)', () => {
    expect(resolveActionIconState(makeSettings(), false, null, null, null, false, 'missing')).toBe(
      'attention',
    );
  });

  it('blocking on an unreadable tab whose content script is concealing (Chromium without the grant)', () => {
    expect(
      resolveActionIconState(makeSettings(), false, makeHidden({ feedCurtained: 1 }), null, null),
    ).toBe('blocking');
  });

  it('off and paused still outrank missing access', () => {
    expect(
      resolveActionIconState(
        makeSettings({ enabled: false }),
        false,
        null,
        PAGE,
        null,
        false,
        'missing',
      ),
    ).toBe('off');
    expect(resolveActionIconState(makeSettings(), true, null, PAGE, null, false, 'missing')).toBe(
      'paused',
    );
  });
});
