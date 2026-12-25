import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MockInstance } from 'vitest';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { browser } from 'wxt/browser';
import { fakeBrowser } from 'wxt/testing';
import { defaultSettings } from '@movar/settings';
import type { MovarSettings } from '@movar/settings';
import type { HiddenSummary } from '../../lib/messaging';
import {
  disableHostUntilUpdate,
  getDisabledUntilUpdateHosts,
  getPauseState,
} from '../../lib/pause';
import { usePopupController } from './use-popup-controller';

/** The controller only reads `id` + `url` off the active tab. wxt's
 *  fake-browser types `tabs.query`/`tabs.sendMessage` as `Promise<void>`, so the
 *  spies are widened to their real resolved shapes (mirrors the spy widening in
 *  lib/lang-detect-bridge.test.ts). */
interface QueriedTab {
  id: number;
  url?: string;
}
type QuerySpy = MockInstance<(...args: unknown[]) => Promise<QueriedTab[]>>;
type SendMessageSpy = MockInstance<(id: number, msg: unknown) => Promise<HiddenSummary | null>>;

const hiddenSummary: HiddenSummary = {
  languages: ['ru'],
  containers: 1,
  feedCurtained: 0,
  feedHidden: 0,
  pageLang: 'ru',
  userOverride: false,
  switchSuppressed: false,
};

/** Read the enforced settings back out of sync storage. */
async function storedSettings(): Promise<MovarSettings> {
  return (await fakeBrowser.storage.sync.get('settings'))['settings'] as MovarSettings;
}

/** Flush the microtask queue inside `act` so a fire-and-forget handler's async
 *  chain (the `() => void handleX()` controllers) advances and React applies the
 *  resulting state updates without an "update not wrapped in act" warning. */
async function flushEffects(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
  });
}

const TAB_ID = 42;

/** Seed an active http(s) tab + a settings snapshot, then mount the hook and
 *  wait for the async bootstrap to land. The fake's `tabs.query` doesn't model
 *  active-tab selection, so the active tab is supplied via the query spy. */
async function mount(
  settings: Partial<MovarSettings> = {},
  url: string | null = 'https://example.com/',
) {
  await fakeBrowser.storage.sync.set({ settings: { ...defaultSettings, ...settings } });
  const tab = url == null ? { id: TAB_ID } : { id: TAB_ID, url };
  querySpy.mockResolvedValue([tab]);
  const view = renderHook(() => usePopupController());
  await waitFor(() => {
    expect(view.result.current.state.settings).not.toBe(defaultSettings);
  });
  return view;
}

let closeSpy: ReturnType<typeof vi.spyOn>;
let reloadSpy: ReturnType<typeof vi.spyOn>;
let sendMessageSpy: SendMessageSpy;
let openOptionsSpy: ReturnType<typeof vi.spyOn>;
let querySpy: QuerySpy;

beforeEach(() => {
  fakeBrowser.reset();
  closeSpy = vi.spyOn(globalThis, 'close').mockImplementation(() => {});
  reloadSpy = vi.spyOn(browser.tabs, 'reload').mockResolvedValue();
  // Default: content script absent (getHidden/restoreHidden resolve to null).
  sendMessageSpy = vi.spyOn(browser.tabs, 'sendMessage');
  sendMessageSpy.mockResolvedValue(null);
  openOptionsSpy = vi.spyOn(browser.runtime, 'openOptionsPage').mockResolvedValue();
  // The fake's tabs.query ignores the active/currentWindow filter; each test's
  // mount() seeds the active tab through this spy.
  // `tabs.query` has overloaded signatures (the callback overload returns
  // void), so the spy's Mock type needs an explicit widening to a single
  // promise-returning signature.
  querySpy = vi.spyOn(browser.tabs, 'query') as unknown as QuerySpy;
  querySpy.mockResolvedValue([]);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe('usePopupController bootstrap', () => {
  it('loads settings, pause, hidden snapshot, and report url on mount', async () => {
    sendMessageSpy.mockResolvedValue(hiddenSummary);
    const { result } = await mount({ enabled: false, priority: ['en'] }, 'https://news.example/a');

    expect(result.current.state.settings.enabled).toBe(false);
    expect(result.current.state.settings.priority).toEqual(['en']);
    await waitFor(() => {
      expect(result.current.hidden).toEqual(hiddenSummary);
    });
    expect(result.current.reportUrl).toBe('https://news.example/a');
    expect(result.current.state.pause.paused).toBe(false);
    // getHidden was requested from the active tab.
    expect(sendMessageSpy).toHaveBeenCalledWith(expect.any(Number), { type: 'movar:getHidden' });
  });

  it('reads whether the active host was disabled from the crash screen', async () => {
    await disableHostUntilUpdate('news.example');
    const { result } = await mount({ priority: ['en'] }, 'https://news.example/a');

    await waitFor(() => {
      expect(result.current.state.untilUpdate).toEqual(['news.example']);
    });
  });

  it('is not disabled by default', async () => {
    const { result } = await mount({ priority: ['en'] }, 'https://news.example/a');

    await waitFor(() => {
      expect(result.current.reportUrl).not.toBeNull();
    });
    expect(result.current.state.untilUpdate).toEqual([]);
  });

  it('reports a null report url on a non-web tab', async () => {
    const { result } = await mount({ priority: ['en'] }, 'chrome://newtab');
    expect(result.current.reportUrl).toBeNull();
  });

  it('tolerates there being no active tab at all', async () => {
    // query → [] means activeTabId() is undefined: no sendMessage, null hidden,
    // null reportUrl — and onReloadTab still closes the popup.
    await fakeBrowser.storage.sync.set({ settings: { ...defaultSettings, priority: ['en'] } });
    querySpy.mockResolvedValue([]);
    const { result } = renderHook(() => usePopupController());

    await waitFor(() => {
      expect(result.current.state.settings.priority).toEqual(['en']);
    });
    expect(result.current.hidden).toBeNull();
    expect(result.current.reportUrl).toBeNull();
    expect(sendMessageSpy).not.toHaveBeenCalled();

    result.current.onReloadTab();
    await flushEffects();
    await waitFor(() => {
      expect(closeSpy).toHaveBeenCalledTimes(1);
    });
    // No active tab → nothing to reload.
    expect(reloadSpy).not.toHaveBeenCalled();
  });
});

describe('a tab that goes silent after its page reported', () => {
  const VERSION = '1.0.0';

  /** What the background stores when the page in the tab reports. */
  async function seedHeard(origin = 'https://example.com'): Promise<void> {
    vi.spyOn(browser.runtime, 'getManifest').mockReturnValue({ version: VERSION } as never);
    await fakeBrowser.storage.session.set({
      [`movar:heard:${TAB_ID}`]: { summary: hiddenSummary, origin, version: VERSION },
    });
  }

  it('shows the page’s last report instead of nothing', async () => {
    await seedHeard();
    sendMessageSpy.mockRejectedValue(new Error('no receiver'));

    const { result } = await mount();

    await waitFor(() => {
      expect(result.current.hidden).toEqual(hiddenSummary);
    });
  });

  it('prefers what the page answers now', async () => {
    await seedHeard();
    const fresh = { ...hiddenSummary, languages: [], containers: 0 };
    sendMessageSpy.mockResolvedValue(fresh);

    const { result } = await mount();

    await waitFor(() => {
      expect(result.current.hidden).toEqual(fresh);
    });
  });

  it('shows nothing when the report came from another site', async () => {
    await seedHeard('https://other.example');
    sendMessageSpy.mockRejectedValue(new Error('no receiver'));

    const { result } = await mount();
    await flushEffects();

    expect(result.current.hidden).toBeNull();
  });

  it('shows nothing when Movar has lost access to the site', async () => {
    await seedHeard();
    sendMessageSpy.mockRejectedValue(new Error('no receiver'));
    vi.spyOn(browser.permissions, 'contains').mockImplementation(vi.fn().mockResolvedValue(false));

    const { result } = await mount();
    await waitFor(() => {
      expect(result.current.siteAccess).toBe('missing');
    });

    expect(result.current.hidden).toBeNull();
  });
});

describe('onTurnOn', () => {
  it('enables Movar globally, persists, reloads the tab and closes the popup', async () => {
    const { result } = await mount({ enabled: false, priority: ['en'] });

    result.current.onTurnOn();
    await flushEffects();

    await waitFor(async () => {
      expect((await storedSettings()).enabled).toBe(true);
    });
    expect(reloadSpy).toHaveBeenCalledTimes(1);
    expect(closeSpy).toHaveBeenCalledTimes(1);
  });
});

describe('onToggleContentModification', () => {
  it('persists the new contentModification flag', async () => {
    const { result } = await mount({ contentModification: false, priority: ['en'] });

    result.current.onToggleContentModification(true);
    await flushEffects();

    await waitFor(async () => {
      expect((await storedSettings()).contentModification).toBe(true);
    });
    expect(result.current.state.settings.contentModification).toBe(true);
    // A pure setting flip must not reload the tab.
    expect(reloadSpy).not.toHaveBeenCalled();
  });
});

describe('onPause / onResume', () => {
  it('onPause persists a pause and reflects it in state', async () => {
    const { result } = await mount({ priority: ['en'] });

    result.current.onPause('indefinite');
    await flushEffects();

    await waitFor(() => {
      expect(result.current.state.pause.paused).toBe(true);
    });
    expect(result.current.state.pause.indefinite).toBe(true);
    expect((await getPauseState()).paused).toBe(true);
  });

  it('onResume clears an existing pause', async () => {
    const { result } = await mount({ priority: ['en'] });
    result.current.onPause('indefinite');
    await flushEffects();
    await waitFor(() => {
      expect(result.current.state.pause.paused).toBe(true);
    });

    result.current.onResume();
    await flushEffects();

    await waitFor(() => {
      expect(result.current.state.pause.paused).toBe(false);
    });
    expect((await getPauseState()).paused).toBe(false);
  });
});

describe('language codes in a content-script reply', () => {
  const reply = {
    ...hiddenSummary,
    languages: [{}, null, '[object Object]', 'ru'],
    pageLang: {},
  } as unknown as HiddenSummary;

  it('keeps only well-formed codes, on load and after a restore', async () => {
    sendMessageSpy.mockResolvedValue(reply);
    const { result } = await mount();
    await waitFor(() => {
      expect(result.current.hidden).not.toBeNull();
    });
    expect(result.current.hidden?.languages).toEqual(['ru']);
    expect(result.current.hidden?.pageLang).toBeNull();

    act(() => {
      result.current.onRestore();
    });
    await flushEffects();
    expect(result.current.hidden?.languages).toEqual(['ru']);
    expect(result.current.hidden?.pageLang).toBeNull();
  });
});

describe('onRestore', () => {
  it('sends restoreHidden to the active tab and stores the returned snapshot', async () => {
    const restored: HiddenSummary = {
      ...hiddenSummary,
      languages: [],
      containers: 0,
      userOverride: true,
    };
    const { result } = await mount({ priority: ['en'] });
    sendMessageSpy.mockResolvedValue(restored);

    result.current.onRestore();
    await flushEffects();

    await waitFor(() => {
      expect(result.current.hidden).toEqual(restored);
    });
    expect(sendMessageSpy).toHaveBeenCalledWith(expect.any(Number), {
      type: 'movar:restoreHidden',
    });
  });
});

describe('onEnableForSite', () => {
  it('drops allowlist entries matching the active host, persists, reloads', async () => {
    const { result } = await mount(
      { priority: ['en'], allowlist: ['example.com', 'other.org'] },
      'https://www.example.com/page',
    );

    result.current.onEnableForSite();
    await flushEffects();

    await waitFor(async () => {
      expect((await storedSettings()).allowlist).toEqual(['other.org']);
    });
    // Un-exempting only takes effect after a reload.
    expect(reloadSpy).toHaveBeenCalledTimes(1);
    expect(closeSpy).toHaveBeenCalledTimes(1);
  });

  it('also clears a crash-screen disable for the active host', async () => {
    await disableHostUntilUpdate('www.example.com');
    const { result } = await mount({ priority: ['en'] }, 'https://www.example.com/page');

    result.current.onEnableForSite();
    await flushEffects();

    await waitFor(async () => {
      expect(await getDisabledUntilUpdateHosts()).toEqual([]);
    });
    expect(reloadSpy).toHaveBeenCalledTimes(1);
  });

  it('is a no-op on a non-web tab (no report url)', async () => {
    const { result } = await mount(
      { priority: ['en'], allowlist: ['example.com'] },
      'chrome://newtab',
    );

    result.current.onEnableForSite();
    await flushEffects();

    // Nothing reloaded, allowlist untouched.
    expect(reloadSpy).not.toHaveBeenCalled();
    expect((await storedSettings()).allowlist).toEqual(['example.com']);
  });

  it('clears an existing snooze for the active host, then reloads (#298)', async () => {
    await fakeBrowser.storage.local.set({
      'movar:snoozedHosts': { 'www.example.com': Date.now() + 3_600_000 },
    });
    const { result } = await mount({ priority: ['en'] }, 'https://www.example.com/page');

    result.current.onEnableForSite();
    await flushEffects();

    await waitFor(async () => {
      const map = (await fakeBrowser.storage.local.get('movar:snoozedHosts'))['movar:snoozedHosts'];
      expect(map).toEqual({});
    });
    expect(reloadSpy).toHaveBeenCalledTimes(1);
  });

  it('clears the snooze before reloading the tab, not just by the time the handler settles (#298)', async () => {
    await fakeBrowser.storage.local.set({
      'movar:snoozedHosts': { 'www.example.com': Date.now() + 3_600_000 },
    });
    let snoozeMapWhenReloadFired: unknown;
    reloadSpy.mockImplementation(async () => {
      snoozeMapWhenReloadFired = (await fakeBrowser.storage.local.get('movar:snoozedHosts'))[
        'movar:snoozedHosts'
      ];
    });
    const { result } = await mount({ priority: ['en'] }, 'https://www.example.com/page');

    result.current.onEnableForSite();
    await flushEffects();

    await waitFor(() => {
      expect(reloadSpy).toHaveBeenCalledTimes(1);
    });
    expect(snoozeMapWhenReloadFired).toEqual({});
  });
});

describe('onExemptSite', () => {
  it('adds the normalised active host to the allowlist, persists, reloads', async () => {
    const { result } = await mount(
      { priority: ['en'], allowlist: ['other.org'] },
      'https://www.example.com/page',
    );

    result.current.onExemptSite();
    await flushEffects();

    await waitFor(async () => {
      // The `www.` host is stored as the canonical `example.com`, appended.
      expect((await storedSettings()).allowlist).toEqual(['other.org', 'example.com']);
    });
    // Exempting only takes effect after a reload.
    expect(reloadSpy).toHaveBeenCalledTimes(1);
  });

  it('stores localhost for a page on a local port, then reloads once', async () => {
    const { result } = await mount({ priority: ['en'], allowlist: [] }, 'http://localhost:3000/');

    result.current.onExemptSite();
    await flushEffects();

    await waitFor(() => {
      expect(reloadSpy).toHaveBeenCalledTimes(1);
    });
    expect((await storedSettings()).allowlist).toEqual(['localhost']);
  });

  it('is a no-op when the host is already covered by an allowlist entry', async () => {
    const { result } = await mount(
      { priority: ['en'], allowlist: ['example.com'] },
      'https://news.example.com/page',
    );

    result.current.onExemptSite();
    await flushEffects();

    // A subdomain of an existing entry is already exempt — nothing added, no reload.
    expect((await storedSettings()).allowlist).toEqual(['example.com']);
    expect(reloadSpy).not.toHaveBeenCalled();
  });

  it('is a no-op on a non-web tab (no report url)', async () => {
    const { result } = await mount({ priority: ['en'], allowlist: [] }, 'chrome://newtab');

    result.current.onExemptSite();
    await flushEffects();

    expect(reloadSpy).not.toHaveBeenCalled();
    expect((await storedSettings()).allowlist).toEqual([]);
  });

  it('is a no-op on a dotless host the allowlist would drop (no store, no reload)', async () => {
    // An intranet name normalises to a bare label the settings boundary
    // discards — reloading without storing would be a confusing no-op, so we bail.
    const { result } = await mount({ priority: ['en'], allowlist: [] }, 'http://intranet/');

    result.current.onExemptSite();
    await flushEffects();

    expect(reloadSpy).not.toHaveBeenCalled();
    expect((await storedSettings()).allowlist).toEqual([]);
  });

  it('clears an existing snooze for the active host, then reloads (#298)', async () => {
    await fakeBrowser.storage.local.set({
      'movar:snoozedHosts': { 'www.example.com': Date.now() + 3_600_000 },
    });
    const { result } = await mount(
      { priority: ['en'], allowlist: ['other.org'] },
      'https://www.example.com/page',
    );

    result.current.onExemptSite();
    await flushEffects();

    await waitFor(async () => {
      const map = (await fakeBrowser.storage.local.get('movar:snoozedHosts'))['movar:snoozedHosts'];
      expect(map).toEqual({});
    });
    expect(reloadSpy).toHaveBeenCalledTimes(1);
  });

  it('leaves a snooze on a parent site running: only this host is skipped', async () => {
    const until = Date.now() + 3_600_000;
    await fakeBrowser.storage.local.set({ 'movar:snoozedHosts': { 'example.com': until } });
    const { result } = await mount(
      { priority: ['en'], allowlist: [] },
      'https://news.example.com/page',
    );

    result.current.onExemptSite();
    await flushEffects();

    await waitFor(() => {
      expect(reloadSpy).toHaveBeenCalledTimes(1);
    });
    expect((await storedSettings()).allowlist).toEqual(['news.example.com']);
    expect(
      (await fakeBrowser.storage.local.get('movar:snoozedHosts'))['movar:snoozedHosts'],
    ).toEqual({ 'example.com': until });
  });

  it('clears the snooze before reloading the tab, not just by the time the handler settles (#298)', async () => {
    await fakeBrowser.storage.local.set({
      'movar:snoozedHosts': { 'www.example.com': Date.now() + 3_600_000 },
    });
    let snoozeMapWhenReloadFired: unknown;
    reloadSpy.mockImplementation(async () => {
      snoozeMapWhenReloadFired = (await fakeBrowser.storage.local.get('movar:snoozedHosts'))[
        'movar:snoozedHosts'
      ];
    });
    const { result } = await mount(
      { priority: ['en'], allowlist: ['other.org'] },
      'https://www.example.com/page',
    );

    result.current.onExemptSite();
    await flushEffects();

    await waitFor(() => {
      expect(reloadSpy).toHaveBeenCalledTimes(1);
    });
    expect(snoozeMapWhenReloadFired).toEqual({});
  });
});

describe('onReloadTab', () => {
  it('reloads the active tab and closes the popup', async () => {
    const { result } = await mount({ priority: ['en'] });

    result.current.onReloadTab();
    await flushEffects();

    await waitFor(() => {
      expect(reloadSpy).toHaveBeenCalledTimes(1);
    });
    expect(closeSpy).toHaveBeenCalledTimes(1);
  });

  it('still closes the popup when the tab refuses to reload (chrome:// / store)', async () => {
    // reloadActiveTab swallows a reload rejection — the setting already
    // persisted, so it closes regardless.
    reloadSpy.mockRejectedValue(new Error('cannot reload this tab'));
    const { result } = await mount({ priority: ['en'] });

    result.current.onReloadTab();
    await flushEffects();

    await waitFor(() => {
      expect(closeSpy).toHaveBeenCalledTimes(1);
    });
  });
});

describe('onRetrySwitch', () => {
  it('asks the content script to clear its guards, then reloads and closes', async () => {
    const { result } = await mount({ priority: ['en'] });

    result.current.onRetrySwitch();
    await flushEffects();

    await waitFor(() => {
      expect(sendMessageSpy).toHaveBeenCalledWith(expect.any(Number), {
        type: 'movar:retrySwitch',
      });
    });
    // A fresh document_start pass (post-reload) is what re-runs the switch ladder.
    expect(reloadSpy).toHaveBeenCalledTimes(1);
    expect(closeSpy).toHaveBeenCalledTimes(1);
  });
});

describe('onRestore (no content script)', () => {
  it('swallows a sendMessage rejection and leaves the hidden snapshot null', async () => {
    const { result } = await mount({ priority: ['en'] });
    // restoreHidden goes to a tab with no listener — the reject is caught.
    sendMessageSpy.mockRejectedValue(new Error('no receiving end'));

    result.current.onRestore();
    await flushEffects();

    await waitFor(() => {
      expect(sendMessageSpy).toHaveBeenCalledWith(expect.any(Number), {
        type: 'movar:restoreHidden',
      });
    });
    expect(result.current.hidden).toBeNull();
  });
});

describe('onOpenSettings', () => {
  it('opens the options page', async () => {
    const { result } = await mount({ priority: ['en'] });

    result.current.onOpenSettings();
    await flushEffects();

    await waitFor(() => {
      expect(openOptionsSpy).toHaveBeenCalledTimes(1);
    });
  });

  it('swallows an openOptionsPage failure without throwing', async () => {
    // The catch arm: opening options is best-effort; a rejection must not
    // bubble out of the handler.
    openOptionsSpy.mockRejectedValue(new Error('no options page'));
    const { result } = await mount({ priority: ['en'] });

    result.current.onOpenSettings();
    await flushEffects();

    await waitFor(() => {
      expect(openOptionsSpy).toHaveBeenCalledTimes(1);
    });
    // Hook is still alive and usable.
    expect(result.current.state.settings.priority).toEqual(['en']);
  });
});

describe('on a subdomain of a site that was snoozed or turned off', () => {
  const PARENT_AND_OTHER = { 'example.com': Date.now() + 3_600_000, 'other.org': 9e15 };

  it('onResumeSite lifts the parent entry that covers the page', async () => {
    await fakeBrowser.storage.local.set({ 'movar:snoozedHosts': PARENT_AND_OTHER });
    const { result } = await mount({ priority: ['en'] }, 'https://news.example.com/a');
    await waitFor(() => {
      expect(result.current.reportUrl).not.toBeNull();
    });

    result.current.onResumeSite();
    await flushEffects();

    await waitFor(() => {
      expect(result.current.state.snoozed).toEqual([{ host: 'other.org', until: 9e15 }]);
    });
  });

  it('onEnableForSite lifts every parent entry, then reloads', async () => {
    await fakeBrowser.storage.local.set({ 'movar:snoozedHosts': PARENT_AND_OTHER });
    await disableHostUntilUpdate('example.com');
    const { result } = await mount(
      { priority: ['en'], allowlist: ['example.com'] },
      'https://news.example.com/a',
    );
    await waitFor(() => {
      expect(result.current.reportUrl).not.toBeNull();
    });

    result.current.onEnableForSite();
    await flushEffects();

    await waitFor(() => {
      expect(reloadSpy).toHaveBeenCalledTimes(1);
    });
    expect((await storedSettings()).allowlist).toEqual([]);
    expect(await getDisabledUntilUpdateHosts()).toEqual([]);
    const map = (await fakeBrowser.storage.local.get('movar:snoozedHosts'))['movar:snoozedHosts'];
    expect(map).toEqual({ 'other.org': 9e15 });
  });
});

describe('per-site snooze', () => {
  it('onSnoozeSite snoozes the active host and exposes the until', async () => {
    const { result } = await mount({ priority: ['en'] }, 'https://news.example/a');
    expect(result.current.state.snoozed).toEqual([]);

    result.current.onSnoozeSite();
    await flushEffects();
    await waitFor(() => {
      expect(result.current.state.snoozed).toHaveLength(1);
    });
    const map = (await fakeBrowser.storage.local.get('movar:snoozedHosts'))['movar:snoozedHosts'];
    expect(map).toHaveProperty('news.example');
  });

  it('snoozes the host the content script reports when the tab URL is unreadable', async () => {
    // Chromium without the optional `<all_urls>` grant: no tab.url, but the
    // content script still answers with the page's own address.
    sendMessageSpy.mockResolvedValue({ ...hiddenSummary, url: 'https://news.example/a' });
    const { result } = await mount({ priority: ['en'] }, null);
    await waitFor(() => {
      expect(result.current.reportUrl).toBe('https://news.example/a');
    });

    result.current.onSnoozeSite();
    await flushEffects();
    await waitFor(() => {
      expect(result.current.state.snoozed).toHaveLength(1);
    });
    const map = (await fakeBrowser.storage.local.get('movar:snoozedHosts'))['movar:snoozedHosts'];
    expect(map).toHaveProperty('news.example');
  });

  it('reads the active host snooze on bootstrap', async () => {
    await fakeBrowser.storage.local.set({
      'movar:snoozedHosts': { 'news.example': Date.now() + 3_600_000 },
    });
    const { result } = await mount({ priority: ['en'] }, 'https://news.example/a');
    expect(result.current.state.snoozed).toHaveLength(1);
  });

  it('onResumeSite clears the active host snooze', async () => {
    await fakeBrowser.storage.local.set({
      'movar:snoozedHosts': { 'news.example': Date.now() + 3_600_000 },
    });
    const { result } = await mount({ priority: ['en'] }, 'https://news.example/a');
    expect(result.current.state.snoozed).toHaveLength(1);

    result.current.onResumeSite();
    await flushEffects();
    await waitFor(() => {
      expect(result.current.state.snoozed).toEqual([]);
    });
    const map = (await fakeBrowser.storage.local.get('movar:snoozedHosts'))['movar:snoozedHosts'];
    expect(map).toEqual({});
  });

  it('is a no-op on a non-web tab (no host to snooze)', async () => {
    const { result } = await mount({ priority: ['en'] }, 'chrome://newtab');
    result.current.onSnoozeSite();
    await flushEffects();
    expect(result.current.state.snoozed).toEqual([]);
    expect(await fakeBrowser.storage.local.get('movar:snoozedHosts')).toEqual({});
  });

  it('onResumeSite is a no-op on a non-web tab (no host to resume)', async () => {
    const { result } = await mount({ priority: ['en'] }, 'chrome://newtab');
    result.current.onResumeSite();
    await flushEffects();
    expect(result.current.state.snoozed).toEqual([]);
    expect(await fakeBrowser.storage.local.get('movar:snoozedHosts')).toEqual({});
  });
});

describe('site access', () => {
  /** wxt's fake-browser types `permissions.contains`/`request` as resolving
   *  `void`; widen the spies to the real boolean answer (same widening as the
   *  `tabs.*` spies above). */
  type PermissionsSpy = MockInstance<(p: { origins: string[] }) => Promise<boolean>>;

  function spyPermission(name: 'contains' | 'request', held: boolean): PermissionsSpy {
    const spy = vi.spyOn(browser.permissions, name) as unknown as PermissionsSpy;
    spy.mockResolvedValue(held);
    return spy;
  }

  function stubContains(held: boolean): PermissionsSpy {
    return spyPermission('contains', held);
  }

  it('reads access for the tab origin when its content script stays silent', async () => {
    const contains = stubContains(false);
    const { result } = await mount({ priority: ['en'] }, 'https://prom.ua/ua/');

    await waitFor(() => {
      expect(result.current.siteAccess).toBe('missing');
    });
    expect(contains).toHaveBeenCalledWith({ origins: ['https://prom.ua/*'] });
  });

  it('reads access for every site when the tab URL is unreadable', async () => {
    vi.stubEnv('BROWSER', 'firefox');
    const contains = stubContains(false);
    const { result } = await mount({ priority: ['en'] }, null);

    await waitFor(() => {
      expect(result.current.siteAccess).toBe('missing');
    });
    expect(contains).toHaveBeenCalledWith({ origins: ['<all_urls>'] });
  });

  it('reads access for the tab origin even when the content script answered', async () => {
    // Chromium runs the content script without the optional grant; the popup's
    // site-access prompt needs to know the grant is missing there.
    const contains = stubContains(false);
    sendMessageSpy.mockResolvedValue(hiddenSummary);
    const { result } = await mount({ priority: ['en'] }, 'https://prom.ua/ua/');

    await waitFor(() => {
      expect(result.current.siteAccess).toBe('missing');
    });
    expect(contains).toHaveBeenCalledWith({ origins: ['https://prom.ua/*'] });
  });

  it('onGrantSiteAccess requests only the page origin, then reloads on a grant', async () => {
    stubContains(false);
    const request = spyPermission('request', true);
    const { result } = await mount({ priority: ['en'] }, 'https://prom.ua/ua/');
    await waitFor(() => {
      expect(result.current.reportUrl).toBe('https://prom.ua/ua/');
    });

    result.current.onGrantSiteAccess?.();
    await flushEffects();

    await waitFor(() => {
      expect(reloadSpy).toHaveBeenCalledWith(TAB_ID);
    });
    expect(request).toHaveBeenCalledWith({ origins: ['https://prom.ua/*'] });
  });

  it('onDeclineAccess remembers the host and hides the prompt', async () => {
    stubContains(false);
    const { result } = await mount({ priority: ['en'] }, 'https://prom.ua/ua/');
    await waitFor(() => {
      expect(result.current.reportUrl).toBe('https://prom.ua/ua/');
    });
    expect(result.current.accessPromptDeclined).toBe(false);

    result.current.onDeclineAccess();
    await flushEffects();

    await waitFor(() => {
      expect(result.current.accessPromptDeclined).toBe(true);
    });
    const stored = await fakeBrowser.storage.local.get('movar:accessPromptDeclined');
    expect(stored['movar:accessPromptDeclined']).toEqual(['prom.ua']);
    expect(reloadSpy).not.toHaveBeenCalled();
  });

  it('reads a previous Deny on bootstrap', async () => {
    await fakeBrowser.storage.local.set({ 'movar:accessPromptDeclined': ['prom.ua'] });
    const { result } = await mount({ priority: ['en'] }, 'https://prom.ua/ua/');
    await waitFor(() => {
      expect(result.current.accessPromptDeclined).toBe(true);
    });
  });

  it('stays unknown when the check throws (fakeBrowser does not implement it)', async () => {
    const { result } = await mount({ priority: ['en'] });
    await waitFor(() => {
      expect(result.current.reportUrl).not.toBeNull();
    });
    expect(result.current.siteAccess).toBe('unknown');
  });

  it('onGrantAccess requests every site, then reloads the tab on a grant', async () => {
    stubContains(false);
    const request = spyPermission('request', true);
    const { result } = await mount({ priority: ['en'] });

    expect(result.current.onGrantAccess).toBeDefined();
    result.current.onGrantAccess?.();
    await flushEffects();

    await waitFor(() => {
      expect(reloadSpy).toHaveBeenCalledWith(TAB_ID);
    });
    expect(request).toHaveBeenCalledWith({ origins: ['<all_urls>'] });
    expect(closeSpy).toHaveBeenCalledTimes(1);
  });

  it('onGrantAccess re-reads access and does not reload when the user declines', async () => {
    const contains = stubContains(false);
    spyPermission('request', false);
    const { result } = await mount({ priority: ['en'] });
    await waitFor(() => {
      expect(result.current.siteAccess).toBe('missing');
    });
    contains.mockClear();

    result.current.onGrantAccess?.();
    await flushEffects();

    await waitFor(() => {
      expect(contains).toHaveBeenCalledTimes(1);
    });
    expect(result.current.siteAccess).toBe('missing');
    expect(reloadSpy).not.toHaveBeenCalled();
  });

  it('offers no grant actions on the Safari build', async () => {
    vi.stubEnv('BROWSER', 'safari');
    const { result } = await mount({ priority: ['en'] });

    expect(result.current.onGrantAccess).toBeUndefined();
    expect(result.current.onGrantSiteAccess).toBeUndefined();
  });

  it('stays unknown when the content script answered but the tab URL is unreadable', async () => {
    const contains = stubContains(false);
    sendMessageSpy.mockResolvedValue(hiddenSummary);
    const { result } = await mount({ priority: ['en'] }, null);
    await waitFor(() => {
      expect(result.current.hidden).toEqual(hiddenSummary);
    });

    expect(result.current.siteAccess).toBe('unknown');
    expect(contains).not.toHaveBeenCalled();
  });

  it('onDeclineAccess is a no-op on a non-web tab (no host to remember)', async () => {
    const { result } = await mount({ priority: ['en'] }, 'chrome://newtab');

    result.current.onDeclineAccess();
    await flushEffects();

    expect(result.current.accessPromptDeclined).toBe(false);
    expect(await fakeBrowser.storage.local.get('movar:accessPromptDeclined')).toEqual({});
  });
});

/** Change one stored setting the way another device or page would. */
async function changeElsewhere(change: Partial<MovarSettings>): Promise<void> {
  await fakeBrowser.storage.sync.set({ settings: { ...(await storedSettings()), ...change } });
}

describe('settings changed elsewhere while the popup is open (#629)', () => {
  it('a toggle keeps another setting that changed since the popup opened', async () => {
    const { result } = await mount({ priority: ['en'] });

    await act(async () => {
      await changeElsewhere({ allowlist: ['example.com'] });
    });
    result.current.onToggleContentModification(true);
    await flushEffects();

    await waitFor(async () => {
      expect((await storedSettings()).contentModification).toBe(true);
    });
    expect((await storedSettings()).allowlist).toEqual(['example.com']);
  });

  it('a toggle made before the first settings read changes only its own setting', async () => {
    await fakeBrowser.storage.sync.set({
      settings: { ...defaultSettings, priority: ['en'], allowlist: ['example.com'] },
    });
    const { result } = renderHook(() => usePopupController());
    expect(result.current.state.settings).toBe(defaultSettings);

    result.current.onToggleContentModification(true);
    await flushEffects();

    await waitFor(async () => {
      expect((await storedSettings()).contentModification).toBe(true);
    });
    expect(await storedSettings()).toMatchObject({ priority: ['en'], allowlist: ['example.com'] });
    // The late read must not flip the click back on screen either.
    await waitFor(() => {
      expect(result.current.state.settings.allowlist).toEqual(['example.com']);
    });
    expect(result.current.state.settings.contentModification).toBe(true);
  });

  it('"Always skip this site" keeps an entry added elsewhere at the same moment', async () => {
    const { result } = await mount({ priority: ['en'] }, 'https://www.example.com/page');
    await waitFor(() => {
      expect(result.current.reportUrl).not.toBeNull();
    });

    // Stored, but its change event has not re-rendered the popup yet.
    await fakeBrowser.storage.sync.set({
      settings: { ...(await storedSettings()), allowlist: ['other.org'] },
    });
    result.current.onExemptSite();
    await flushEffects();

    await waitFor(() => {
      expect(reloadSpy).toHaveBeenCalledTimes(1);
    });
    expect((await storedSettings()).allowlist).toEqual(['other.org', 'example.com']);
  });

  it('"Turn on for this site" keeps an entry added elsewhere at the same moment', async () => {
    const { result } = await mount(
      { priority: ['en'], allowlist: ['example.com'] },
      'https://www.example.com/page',
    );
    await waitFor(() => {
      expect(result.current.reportUrl).not.toBeNull();
    });
    const { onEnableForSite } = result.current;

    await act(async () => {
      await changeElsewhere({ allowlist: ['example.com', 'other.org'] });
    });
    onEnableForSite();
    await flushEffects();

    await waitFor(() => {
      expect(reloadSpy).toHaveBeenCalledTimes(1);
    });
    expect((await storedSettings()).allowlist).toEqual(['other.org']);
  });

  it('a first read that finishes late does not undo a change that arrived meanwhile', async () => {
    const old = { ...defaultSettings, priority: ['en'] };
    await fakeBrowser.storage.sync.set({ settings: old });
    let finishRead!: (stored: Record<string, unknown>) => void;
    vi.spyOn(fakeBrowser.storage.sync, 'get').mockReturnValueOnce(
      new Promise((resolve) => {
        finishRead = resolve;
      }),
    );
    const { result } = renderHook(() => usePopupController());

    await act(async () => {
      await changeElsewhere({ enabled: false });
    });
    await act(async () => {
      finishRead({ settings: old });
      await Promise.resolve();
    });

    expect(result.current.state.settings.enabled).toBe(false);
  });

  it('shows a setting changed elsewhere without a reload, and stops listening on unmount', async () => {
    const { result, unmount } = await mount({ priority: ['en'] });
    expect(result.current.state.settings.enabled).toBe(true);

    await act(async () => {
      await changeElsewhere({ enabled: false });
    });
    expect(result.current.state.settings.enabled).toBe(false);

    unmount();
    expect(fakeBrowser.storage.onChanged.hasListeners()).toBe(false);
  });
});

/** Stand in for the worker's side of `runtime.sendMessage`. */
function spyWorker() {
  return vi.spyOn(browser.runtime, 'sendMessage') as unknown as MockInstance<
    (message: unknown) => Promise<unknown>
  >;
}

describe('storing a change through the worker (#629)', () => {
  const REPLY_WAIT_MS = 10_000; // well past the popup's own fixed wait

  it('hands the change over inside the click, before the popup can close', async () => {
    const { result } = await mount({ priority: ['en'] });
    const send = spyWorker().mockResolvedValue({ ok: true });
    const set = vi.spyOn(fakeBrowser.storage.sync, 'set');

    act(() => {
      result.current.onConcealModeChange('hide');
    });

    // No await in between: a popup closed right now has already sent it.
    expect(send.mock.calls).toEqual([
      [{ type: 'movar:updateSettings', change: { concealMode: 'hide' } }],
    ]);
    await flushEffects();
    // The worker confirmed, so the popup writes nothing itself.
    expect(set).not.toHaveBeenCalled();
  });

  it('"Always skip this site" reloads the tab only once the change is stored', async () => {
    const { result } = await mount({ priority: ['en'] }, 'https://www.example.com/page');
    await waitFor(() => {
      expect(result.current.reportUrl).not.toBeNull();
    });
    let confirm!: (reply: unknown) => void;
    spyWorker().mockReturnValueOnce(
      new Promise((resolve) => {
        confirm = resolve;
      }),
    );

    result.current.onExemptSite();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(reloadSpy).not.toHaveBeenCalled();

    await act(async () => {
      confirm({ ok: true });
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(reloadSpy).toHaveBeenCalledTimes(1);
    });
  });

  it.each([
    ['is rejected', vi.fn().mockRejectedValue(new Error('no receiving end'))],
    ['is answered without a success reply', vi.fn().mockResolvedValue(null)],
    ['reports a failed write', vi.fn().mockResolvedValue({ ok: false })],
    ['is never answered', vi.fn().mockReturnValue(new Promise(() => {}))],
  ])('writes the merged change itself, once, when the message %s', async (_case, answer) => {
    const { result } = await mount({ priority: ['en'] });
    spyWorker().mockImplementation(answer);
    await act(async () => {
      await changeElsewhere({ allowlist: ['example.com'] });
    });
    const set = vi.spyOn(fakeBrowser.storage.sync, 'set');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      result.current.onToggleContentModification(true);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(REPLY_WAIT_MS);
      });
    } finally {
      vi.useRealTimers();
    }

    expect(set).toHaveBeenCalledTimes(1);
    expect(await storedSettings()).toMatchObject({
      contentModification: true,
      allowlist: ['example.com'],
      priority: ['en'],
    });
  });

  it('shows the stored value again, and does not reload, when nothing could store it', async () => {
    const { result } = await mount({ enabled: false, priority: ['en'] });
    vi.spyOn(fakeBrowser.storage.sync, 'set').mockRejectedValue(new Error('quota'));

    act(() => {
      result.current.onTurnOn();
    });
    expect(result.current.state.settings.enabled).toBe(true);

    await waitFor(() => {
      expect(result.current.state.settings.enabled).toBe(false);
    });
    expect(reloadSpy).not.toHaveBeenCalled();
  });

  it.each([
    ['"Turn on for this site"', 'onEnableForSite', ['example.com']],
    ['"Always skip this site"', 'onExemptSite', []],
  ] as const)(
    '%s does not reload, and clears nothing, when nothing could store it',
    async (_label, action, allowlist) => {
      const snoozed = { 'www.example.com': Date.now() + 3_600_000 };
      await fakeBrowser.storage.local.set({ 'movar:snoozedHosts': snoozed });
      await disableHostUntilUpdate('www.example.com');
      const { result } = await mount(
        { priority: ['en'], allowlist: [...allowlist] },
        'https://www.example.com/page',
      );
      await waitFor(() => {
        expect(result.current.reportUrl).not.toBeNull();
      });
      const set = vi.spyOn(fakeBrowser.storage.sync, 'set').mockRejectedValue(new Error('quota'));

      result.current[action]();
      await waitFor(() => {
        expect(set).toHaveBeenCalled();
      });
      // Give a handler that ignored the failure time to go on.
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 20));
      });

      expect(reloadSpy).not.toHaveBeenCalled();
      expect(await getDisabledUntilUpdateHosts()).toEqual(['www.example.com']);
      expect(
        (await fakeBrowser.storage.local.get('movar:snoozedHosts'))['movar:snoozedHosts'],
      ).toEqual(snoozed);
    },
  );
});
