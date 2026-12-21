import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing';
import { browser } from 'wxt/browser';
import { defaultSettings } from '@movar/settings';
import type { MovarSettings } from '@movar/settings';

import type { HiddenSummary } from './messaging';

// The storage-backed collaborators are mocked so the test controls the resolved
// state directly; the REAL resolveActionIconState + path building run, so a
// wrong state→PNG mapping still fails here.
vi.mock('./settings', () => ({ getSettings: vi.fn() }));
vi.mock('./pause', () => ({
  getPauseState: vi.fn(),
  isHostSnoozed: vi.fn(),
  isHostDisabledUntilUpdate: vi.fn(),
}));

import { getSettings } from './settings';
import { getPauseState, isHostDisabledUntilUpdate, isHostSnoozed } from './pause';
import { refreshActiveTabs, refreshTabById, refreshTabIcon } from './toolbar-icon';

const setIcon = vi.fn();
const setBadgeText = vi.fn();
const setBadgeBackgroundColor = vi.fn();

const COUNT_FILL = '#15803d';
const ATTENTION_FILL = '#b91c1c';

const TAB = 7;
const PAGE = 'https://example.com/x';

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

function seedSettings(over: Partial<MovarSettings> = {}): void {
  vi.mocked(getSettings).mockResolvedValue({ ...defaultSettings, allowlist: [], ...over });
}

function pathFor(state: string): Record<string, string> {
  return {
    '16': `icon/state/${state}-16.png`,
    '32': `icon/state/${state}-32.png`,
    '48': `icon/state/${state}-48.png`,
  };
}

beforeEach(() => {
  fakeBrowser.reset();
  seedSettings({ enabled: true });
  vi.mocked(getPauseState).mockResolvedValue({ paused: false, until: null, indefinite: false });
  vi.mocked(isHostSnoozed).mockResolvedValue(null);
  vi.mocked(isHostDisabledUntilUpdate).mockResolvedValue(false);
  // fakeBrowser ships no `action` namespace — inject spies for setIcon/setBadgeText.
  (browser as unknown as { action: unknown }).action = {
    setIcon,
    setBadgeText,
    setBadgeBackgroundColor,
  };
  setIcon.mockClear();
  setBadgeText.mockClear();
  setBadgeBackgroundColor.mockReset();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

/** A tab whose URL the extension can't read — no `tabs` permission and no host
 *  access to it (Chromium/Firefox without the `<all_urls>` grant). */
const UNREADABLE_TAB: { id: number; url?: string } = { id: TAB };

describe('refreshTabIcon', () => {
  it('sets the blocking icon + count badge when the content script is concealing', async () => {
    // `tabs.sendMessage`'s 2-arg overload types its response as void; the real
    // call carries a HiddenSummary, so cast past the over-narrow mock signature.
    vi.spyOn(browser.tabs, 'sendMessage').mockResolvedValue(
      makeHidden({ feedCurtained: 2, languages: ['ru'] }) as never,
    );

    await refreshTabIcon(TAB, PAGE);

    expect(setIcon).toHaveBeenCalledWith({ tabId: TAB, path: pathFor('blocking') });
    // count = languages(1) + containers(0) + feedCurtained(2) + feedHidden(0) = 3
    expect(setBadgeText).toHaveBeenCalledWith({ tabId: TAB, text: '3' });
  });

  it('sets the attention icon and the `!` badge when no content script answers', async () => {
    vi.spyOn(browser.tabs, 'sendMessage').mockRejectedValue(new Error('no receiver'));

    await refreshTabIcon(TAB, PAGE);

    expect(setIcon).toHaveBeenCalledWith({ tabId: TAB, path: pathFor('attention') });
    expect(setBadgeText).toHaveBeenCalledWith({ tabId: TAB, text: '!' });
    expect(setBadgeBackgroundColor).toHaveBeenCalledWith({ tabId: TAB, color: ATTENTION_FILL });
  });

  it('holds the icon (no attention flash) while a loading tab has no content script yet', async () => {
    // The load-time red→green flash: mid-load the content script hasn't answered,
    // so the state resolves to `attention` — but that's a transient, so a loading
    // tab must leave its icon untouched rather than flashing red.
    vi.spyOn(browser.tabs, 'sendMessage').mockRejectedValue(new Error('no receiver'));

    await refreshTabIcon(TAB, PAGE, undefined, true);

    expect(setIcon).not.toHaveBeenCalled();
    expect(setBadgeText).not.toHaveBeenCalled();
  });

  it('still paints a resolved state on a loading tab whose content script answers', async () => {
    // `loading` suppresses only the transient `attention`; a real answer (or an
    // off/paused/exempt state resolved without the content script) still paints.
    vi.spyOn(browser.tabs, 'sendMessage').mockResolvedValue(
      makeHidden({ languages: ['ru'] }) as never,
    );

    await refreshTabIcon(TAB, PAGE, undefined, true);

    expect(setIcon).toHaveBeenCalledWith({ tabId: TAB, path: pathFor('blocking') });
    expect(setBadgeText).toHaveBeenCalledWith({ tabId: TAB, text: '1' });
  });

  it('sets the off icon when globally disabled', async () => {
    seedSettings({ enabled: false });
    vi.spyOn(browser.tabs, 'sendMessage').mockResolvedValue(makeHidden() as never);

    await refreshTabIcon(TAB, PAGE);

    expect(setIcon).toHaveBeenCalledWith({ tabId: TAB, path: pathFor('off') });
    expect(setBadgeText).toHaveBeenCalledWith({ tabId: TAB, text: '' });
  });

  it('uses a pushed summary without querying the tab', async () => {
    const sendMessage = vi.spyOn(browser.tabs, 'sendMessage');

    await refreshTabIcon(TAB, PAGE, makeHidden({ feedHidden: 5 }));

    expect(sendMessage).not.toHaveBeenCalled();
    expect(setIcon).toHaveBeenCalledWith({ tabId: TAB, path: pathFor('blocking') });
    expect(setBadgeText).toHaveBeenCalledWith({ tabId: TAB, text: '5' });
  });

  it('sets the exempt icon when the host was turned off from the crash screen', async () => {
    // Crash-disabled folds into `exempt` alongside the permanent allowlist
    // (mirrors the popup's resolvePopupView) — even though the fixture
    // concealed things, the site-level exemption wins.
    vi.mocked(isHostDisabledUntilUpdate).mockResolvedValue(true);
    vi.spyOn(browser.tabs, 'sendMessage').mockResolvedValue(
      makeHidden({ feedCurtained: 2, languages: ['ru'] }) as never,
    );

    await refreshTabIcon(TAB, PAGE);

    expect(setIcon).toHaveBeenCalledWith({ tabId: TAB, path: pathFor('exempt') });
    expect(setBadgeText).toHaveBeenCalledWith({ tabId: TAB, text: '' });
  });

  it('sets the active icon on a non-web tab that does not answer', async () => {
    vi.spyOn(browser.tabs, 'sendMessage').mockRejectedValue(new Error('no receiver'));

    await refreshTabIcon(TAB, 'chrome://newtab');

    expect(setIcon).toHaveBeenCalledWith({ tabId: TAB, path: pathFor('active') });
    expect(setBadgeText).toHaveBeenCalledWith({ tabId: TAB, text: '' });
  });

  it('queries a tab with no readable URL: Chromium injects there without the optional grant', async () => {
    vi.spyOn(browser.tabs, 'sendMessage').mockResolvedValue(
      makeHidden({ feedCurtained: 3 }) as never,
    );

    await refreshTabIcon(TAB, UNREADABLE_TAB.url);

    expect(setIcon).toHaveBeenCalledWith({ tabId: TAB, path: pathFor('blocking') });
    expect(setBadgeText).toHaveBeenCalledWith({ tabId: TAB, text: '3' });
  });

  it('resolves a snoozed site from the URL the content script reports when the tab URL is unreadable', async () => {
    vi.mocked(isHostSnoozed).mockResolvedValue(Date.now() + 60_000);
    vi.spyOn(browser.tabs, 'sendMessage').mockResolvedValue(makeHidden({ url: PAGE }) as never);

    await refreshTabIcon(TAB, UNREADABLE_TAB.url);

    expect(isHostSnoozed).toHaveBeenCalledWith('example.com');
    expect(setIcon).toHaveBeenCalledWith({ tabId: TAB, path: pathFor('paused') });
  });

  it('resolves an exempt site from a pushed summary whose sender URL is unreadable', async () => {
    seedSettings({ enabled: true, allowlist: ['example.com'] });
    const send = vi.spyOn(browser.tabs, 'sendMessage');

    await refreshTabIcon(TAB, UNREADABLE_TAB.url, makeHidden({ url: PAGE, languages: ['ru'] }));

    expect(send).not.toHaveBeenCalled();
    expect(setIcon).toHaveBeenCalledWith({ tabId: TAB, path: pathFor('exempt') });
  });

  it('trusts a readable tab URL over the one the content script reports', async () => {
    vi.spyOn(browser.tabs, 'sendMessage').mockResolvedValue(
      makeHidden({ url: 'https://other.example/' }) as never,
    );

    await refreshTabIcon(TAB, PAGE);

    expect(isHostSnoozed).toHaveBeenCalledWith('example.com');
  });

  it('keeps a silent unreadable tab active on the Chrome build (a non-web page)', async () => {
    vi.stubEnv('BROWSER', 'chrome');
    vi.spyOn(browser.tabs, 'sendMessage').mockRejectedValue(new Error('no receiver'));
    const contains = vi.fn().mockResolvedValue(false);
    vi.spyOn(browser.permissions, 'contains').mockImplementation(contains);

    await refreshTabIcon(TAB, UNREADABLE_TAB.url);

    expect(contains).not.toHaveBeenCalled();
    expect(setIcon).toHaveBeenCalledWith({ tabId: TAB, path: pathFor('active') });
  });

  it('sets attention when the tab is silent and Movar has no access to every site', async () => {
    vi.stubEnv('BROWSER', 'firefox');
    vi.spyOn(browser.tabs, 'sendMessage').mockRejectedValue(new Error('no receiver'));
    const contains = vi.fn().mockResolvedValue(false);
    vi.spyOn(browser.permissions, 'contains').mockImplementation(contains);

    await refreshTabIcon(TAB, UNREADABLE_TAB.url);

    expect(contains).toHaveBeenCalledWith({ origins: ['<all_urls>'] });
    expect(setIcon).toHaveBeenCalledWith({ tabId: TAB, path: pathFor('attention') });
  });

  it('checks the tab origin, not every site, when the URL is readable', async () => {
    vi.spyOn(browser.tabs, 'sendMessage').mockRejectedValue(new Error('no receiver'));
    const contains = vi.fn().mockResolvedValue(false);
    vi.spyOn(browser.permissions, 'contains').mockImplementation(contains);

    await refreshTabIcon(TAB, PAGE);

    expect(contains).toHaveBeenCalledWith({ origins: [`${new URL(PAGE).origin}/*`] });
    expect(setIcon).toHaveBeenCalledWith({ tabId: TAB, path: pathFor('attention') });
  });

  it('skips the access check when the content script answered', async () => {
    vi.spyOn(browser.tabs, 'sendMessage').mockResolvedValue(makeHidden() as never);
    const contains = vi.spyOn(browser.permissions, 'contains');

    await refreshTabIcon(TAB, PAGE);

    expect(contains).not.toHaveBeenCalled();
  });
});

async function paint(): Promise<void> {
  await refreshTabIcon(TAB, PAGE);
}

describe('badge per state', () => {
  it('shows the count on the green fill in blocking', async () => {
    vi.spyOn(browser.tabs, 'sendMessage').mockResolvedValue(makeHidden({ feedHidden: 4 }) as never);
    await paint();
    expect(setBadgeText).toHaveBeenCalledWith({ tabId: TAB, text: '4' });
    expect(setBadgeBackgroundColor).toHaveBeenCalledWith({ tabId: TAB, color: COUNT_FILL });
  });

  it('shows no text in blocking with a zero count', async () => {
    vi.spyOn(browser.tabs, 'sendMessage').mockResolvedValue(makeHidden() as never);
    await paint();
    expect(setIcon).toHaveBeenCalledWith({ tabId: TAB, path: pathFor('active') });
    expect(setBadgeText).toHaveBeenCalledWith({ tabId: TAB, text: '' });
  });

  it('shows `!` on the red fill in attention', async () => {
    vi.spyOn(browser.tabs, 'sendMessage').mockRejectedValue(new Error('no receiver'));
    await paint();
    expect(setBadgeText).toHaveBeenCalledWith({ tabId: TAB, text: '!' });
    expect(setBadgeBackgroundColor).toHaveBeenCalledWith({ tabId: TAB, color: ATTENTION_FILL });
  });

  it('shows no text in active', async () => {
    vi.spyOn(browser.tabs, 'sendMessage').mockResolvedValue(makeHidden() as never);
    await paint();
    expect(setBadgeText).toHaveBeenCalledWith({ tabId: TAB, text: '' });
  });

  it('shows no text in paused, off and exempt', async () => {
    vi.spyOn(browser.tabs, 'sendMessage').mockResolvedValue(
      makeHidden({ languages: ['ru'] }) as never,
    );
    vi.mocked(getPauseState).mockResolvedValue({ paused: true, until: null, indefinite: true });
    await paint();
    seedSettings({ enabled: false });
    vi.mocked(getPauseState).mockResolvedValue({ paused: false, until: null, indefinite: false });
    await paint();
    seedSettings({ enabled: true, allowlist: ['example.com'] });
    await paint();
    expect(setBadgeText.mock.calls).toEqual([
      [{ tabId: TAB, text: '' }],
      [{ tabId: TAB, text: '' }],
      [{ tabId: TAB, text: '' }],
    ]);
  });

  it('restores the count fill when a tab goes from attention to blocking', async () => {
    const send = vi.spyOn(browser.tabs, 'sendMessage');
    send.mockRejectedValue(new Error('no receiver'));
    await paint();
    send.mockResolvedValue(makeHidden({ feedHidden: 2 }) as never);
    await paint();
    expect(setBadgeBackgroundColor).toHaveBeenLastCalledWith({ tabId: TAB, color: COUNT_FILL });
    expect(setBadgeText).toHaveBeenLastCalledWith({ tabId: TAB, text: '2' });
  });

  it('still sets the text when the colour call is refused', async () => {
    setBadgeBackgroundColor.mockRejectedValue(new Error('unsupported'));
    vi.spyOn(browser.tabs, 'sendMessage').mockResolvedValue(makeHidden({ feedHidden: 3 }) as never);
    await paint();
    expect(setBadgeText).toHaveBeenCalledWith({ tabId: TAB, text: '3' });
  });
});

describe('refreshTabById', () => {
  it('looks up the tab by id, then refreshes its icon', async () => {
    vi.spyOn(browser.tabs, 'get').mockResolvedValue({ id: TAB, url: PAGE } as never);
    vi.spyOn(browser.tabs, 'sendMessage').mockResolvedValue(makeHidden() as never);

    await refreshTabById(TAB);

    expect(setIcon).toHaveBeenCalledWith({ tabId: TAB, path: pathFor('active') });
  });

  it('is a no-op when the tab vanished before it could be read', async () => {
    vi.spyOn(browser.tabs, 'get').mockRejectedValue(new Error('No tab with id: 7'));

    await expect(refreshTabById(TAB)).resolves.toBeUndefined();
    expect(setIcon).not.toHaveBeenCalled();
  });
});

describe('refreshActiveTabs', () => {
  it('refreshes every active tab across windows, skipping ids we cannot target', async () => {
    const OTHER_TAB = 8;
    vi.spyOn(browser.tabs, 'query').mockResolvedValue([
      { id: TAB, url: PAGE },
      // A tab Chrome reports without an id (rare, but the type allows it) —
      // there's no tabId to call setIcon with, so it's skipped rather than
      // throwing.
      { id: undefined, url: PAGE },
      { id: OTHER_TAB, url: 'chrome://newtab' },
    ] as never);
    vi.spyOn(browser.tabs, 'sendMessage').mockResolvedValue(makeHidden() as never);

    await refreshActiveTabs();

    expect(setIcon).toHaveBeenCalledTimes(2);
    expect(setIcon).toHaveBeenCalledWith({ tabId: TAB, path: pathFor('active') });
    expect(setIcon).toHaveBeenCalledWith({ tabId: OTHER_TAB, path: pathFor('active') });
  });
});
