/**
 * Every test stores the reasons the way the product stores them and asks the
 * module, so the read, the expiry, the matching and the precedence are covered
 * together. "Covered in the page" and "excluded from the network rules" are
 * asserted side by side: disagreeing is the bug this module exists to prevent.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing';
import { defaultSettings } from '@movar/settings';
import type { MovarSettings } from '@movar/settings';
import { hostMatchesDomain } from './host-match';
import type { SettingsChange } from './messaging';
import { applySettingsChange, getSettings, setSettings } from './settings';
import {
  endSnooze,
  excludedHosts,
  isOffBySettings,
  LIVE_REASONS,
  onStandDownChange,
  readStandDown,
  RELOAD_REASONS,
  SITE_REASONS,
  standDownFor,
  turnSiteBackOn,
} from './stand-down';
import type { StandDown, StandDownReason } from './stand-down';

const NOW = 1_700_000_000_000;
const SOON = NOW + 60_000;
const LATER = NOW + 120_000;

const UNTIL_UPDATE_KEY = 'movar:disabledUntilUpdateHosts';
const SNOOZED_KEY = 'movar:snoozedHosts';

beforeEach(() => {
  fakeBrowser.reset();
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

interface Stored {
  settings?: Partial<MovarSettings>;
  pausedUntil?: number;
  pausedIndefinitely?: boolean;
  untilUpdate?: string[];
  snoozed?: Record<string, number>;
}

async function store(stored: Stored): Promise<void> {
  await fakeBrowser.storage.sync.set({ settings: { ...defaultSettings, ...stored.settings } });
  await fakeBrowser.storage.local.set({
    'movar:pausedUntil': stored.pausedUntil ?? null,
    'movar:pausedIndefinitely': stored.pausedIndefinitely ?? false,
    [UNTIL_UPDATE_KEY]: stored.untilUpdate ?? [],
    [SNOOZED_KEY]: stored.snoozed ?? {},
  });
}

async function local(key: string): Promise<unknown> {
  return (await fakeBrowser.storage.local.get(key))[key];
}

const HOST = 'example.com';
const EVERY_SITE_REASON: Stored = {
  settings: { allowlist: [HOST] },
  untilUpdate: [HOST],
  snoozed: { [HOST]: SOON },
};

describe('standDownFor: which reason is given', () => {
  it.each<[string, Stored, StandDown | null]>([
    ['nothing stored', {}, null],
    ['a timed pause', { pausedUntil: SOON }, { reason: 'paused', until: SOON, indefinite: false }],
    [
      'a pause with no end',
      { pausedIndefinitely: true },
      { reason: 'paused', until: null, indefinite: true },
    ],
    ['a pause that ran out', { pausedUntil: NOW - 1 }, null],
    [
      'a pause, over Movar being off',
      { pausedIndefinitely: true, settings: { enabled: false } },
      { reason: 'paused', until: null, indefinite: true },
    ],
    [
      'Movar being off, over every site reason',
      { ...EVERY_SITE_REASON, settings: { enabled: false, allowlist: [HOST] } },
      { reason: 'off' },
    ],
    [
      'off until the next update, over exempt and snoozed',
      EVERY_SITE_REASON,
      { reason: 'until-update' },
    ],
    ['exempt, over snoozed', { ...EVERY_SITE_REASON, untilUpdate: [] }, { reason: 'exempt' }],
    ['a snooze', { snoozed: { [HOST]: SOON } }, { reason: 'snoozed', until: SOON }],
  ])('%s', async (_what, stored, expected) => {
    await store(stored);
    expect(standDownFor(await readStandDown(), HOST)).toEqual(expected);
  });

  it('gives a tab that is not a web page the global reasons only', async () => {
    await store(EVERY_SITE_REASON);
    expect(standDownFor(await readStandDown(), null)).toBeNull();
    await store({ ...EVERY_SITE_REASON, settings: { enabled: false } });
    expect(standDownFor(await readStandDown(), null)).toEqual({ reason: 'off' });
  });

  it('finds a reason hidden behind another when asked about it', async () => {
    await store({ ...EVERY_SITE_REASON, untilUpdate: [], pausedIndefinitely: true });
    const state = await readStandDown();
    const reasonAmong = (among: readonly StandDownReason[]): string | undefined =>
      standDownFor(state, HOST, among)?.reason;

    expect(reasonAmong(LIVE_REASONS)).toBe('paused');
    // A tab that loads here must stay off once the pause ends.
    expect(reasonAmong(RELOAD_REASONS)).toBe('exempt');
    expect(reasonAmong(SITE_REASONS)).toBe('exempt');
    expect(reasonAmong(['off'])).toBeUndefined();
  });
});

describe('isOffBySettings', () => {
  it.each<[string, Partial<MovarSettings>]>([
    ['nothing changed', {}],
    ['off', { enabled: false }],
    ['exempt', { allowlist: ['example.com'] }],
    ['another site exempt', { allowlist: ['other.example'] }],
  ])('agrees with standDownFor: %s', async (_what, change) => {
    await store({ settings: change });
    const state = await readStandDown();
    expect(isOffBySettings(state.settings, HOST)).toBe(
      standDownFor(state, HOST, ['off', 'exempt']) !== null,
    );
  });
});

describe('which hosts an entry covers', () => {
  const HOW: [StandDownReason, (entry: string) => Stored][] = [
    ['exempt', (entry) => ({ settings: { allowlist: [entry] } })],
    ['until-update', (entry) => ({ untilUpdate: [entry] })],
    ['snoozed', (entry) => ({ snoozed: { [entry]: SOON } })],
  ];
  const HOSTS: [string, string, boolean][] = [
    ['the host itself', 'example.com', true],
    ['a subdomain', 'news.example.com', true],
    ['a deeper subdomain', 'a.b.example.com', true],
    ['the host with a trailing dot', 'example.com.', true],
    ['a look-alike', 'notexample.com', false],
    ['another site', 'example.org', false],
  ];

  describe.each(HOW)('%s', (reason, storedAs) => {
    it.each(HOSTS)('%s: %s → %s', async (_what, host, isCovered) => {
      await store(storedAs('example.com'));
      const state = await readStandDown();

      expect(standDownFor(state, host)?.reason).toBe(isCovered ? reason : undefined);
      // DNR applies an excluded domain to itself and its subdomains.
      expect(excludedHosts(state).some((d) => hostMatchesDomain(host, d))).toBe(isCovered);
    });

    it('a subdomain’s entry covers neither its parent nor a sibling', async () => {
      await store(storedAs('news.example.com'));
      const state = await readStandDown();

      expect(standDownFor(state, 'news.example.com')?.reason).toBe(reason);
      expect(standDownFor(state, 'example.com')).toBeNull();
      expect(standDownFor(state, 'shop.example.com')).toBeNull();
    });
  });

  it('gives the latest end when several snoozes cover the host', async () => {
    await store({ snoozed: { 'example.com': LATER, 'news.example.com': SOON } });
    const state = await readStandDown();
    expect(standDownFor(state, 'news.example.com')).toEqual({ reason: 'snoozed', until: LATER });
    expect(standDownFor(state, 'example.com')).toEqual({ reason: 'snoozed', until: LATER });
  });

  it('drops an expired snooze from the page and from the network rules', async () => {
    await store({ snoozed: { 'example.com': NOW } });
    const state = await readStandDown();
    expect(standDownFor(state, 'example.com')).toBeNull();
    expect(excludedHosts(state)).toEqual([]);
  });
});

describe('excludedHosts', () => {
  it('lists every site reason’s hosts, each once', async () => {
    await store({
      settings: { allowlist: ['a.example', 'b.example'] },
      untilUpdate: ['b.example', 'c.example'],
      snoozed: { 'c.example': SOON, 'd.example': SOON },
    });
    expect(excludedHosts(await readStandDown())).toEqual([
      'a.example',
      'b.example',
      'c.example',
      'd.example',
    ]);
  });

  it('writes a host stored with a trailing dot the way a request names it', async () => {
    await store({ snoozed: { 'example.com.': SOON }, untilUpdate: ['example.com'] });
    expect(excludedHosts(await readStandDown())).toEqual(['example.com']);
  });
});

describe('onStandDownChange', () => {
  it.each<[string, () => Promise<void>]>([
    ['the settings', async () => setSettings({ ...defaultSettings, enabled: false })],
    ['a timed pause', async () => fakeBrowser.storage.local.set({ 'movar:pausedUntil': SOON })],
    [
      'an indefinite pause',
      async () => fakeBrowser.storage.local.set({ 'movar:pausedIndefinitely': true }),
    ],
    ['a snooze', async () => fakeBrowser.storage.local.set({ [SNOOZED_KEY]: { [HOST]: SOON } })],
    [
      'the crash screen’s list',
      async () => fakeBrowser.storage.local.set({ [UNTIL_UPDATE_KEY]: [HOST] }),
    ],
  ])('fires once for %s, and not after unsubscribing', async (_what, change) => {
    const handler = vi.fn();
    const unsubscribe = onStandDownChange(handler);
    await change();
    expect(handler).toHaveBeenCalledOnce();

    unsubscribe();
    await fakeBrowser.storage.local.clear();
    await fakeBrowser.storage.sync.clear();
    await change();
    expect(handler).toHaveBeenCalledOnce();
  });

  it('ignores what does not bear on standing down', async () => {
    const handler = vi.fn();
    onStandDownChange(handler);
    await fakeBrowser.storage.local.set({ 'movar:events': [] });
    void fakeBrowser.storage.onChanged.trigger({ [SNOOZED_KEY]: { newValue: {} } }, 'sync');
    expect(handler).not.toHaveBeenCalled();
  });
});

describe('endSnooze', () => {
  it('ends every snooze covering the host and leaves the others', async () => {
    await store({
      snoozed: {
        'example.com': LATER,
        'news.example.com': SOON,
        'shop.example.com': SOON,
        'other.org': SOON,
      },
    });
    await endSnooze('news.example.com');
    expect(await local(SNOOZED_KEY)).toEqual({ 'shop.example.com': SOON, 'other.org': SOON });
  });
});

/** The page's settings writer, minus the worker round trip. */
async function changeSettings(change: SettingsChange): Promise<boolean> {
  await setSettings(applySettingsChange(await getSettings(), change));
  return true;
}

describe('turnSiteBackOn', () => {
  it('clears every reason covering the host, parents included, and nothing else', async () => {
    await store({
      settings: { allowlist: ['example.com', 'other.org'] },
      untilUpdate: ['example.com', 'news.example.com', 'other.org'],
      snoozed: { 'example.com': SOON, 'other.org': SOON },
    });

    expect(await turnSiteBackOn('news.example.com', changeSettings)).toBe(true);

    const state = await readStandDown();
    expect(standDownFor(state, 'news.example.com')).toBeNull();
    expect(state.settings.allowlist).toEqual(['other.org']);
    expect(state.untilUpdate).toEqual(['other.org']);
    expect(state.snoozed).toEqual([{ host: 'other.org', until: SOON }]);
  });

  it('clears nothing when the settings change could not be stored', async () => {
    await store(EVERY_SITE_REASON);
    const before = await readStandDown();
    expect(await turnSiteBackOn(HOST, vi.fn().mockResolvedValue(false))).toBe(false);
    expect(await readStandDown()).toEqual(before);
  });
});
