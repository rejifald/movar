/**
 * The worker's half of standing down on a host: a change to any stored reason
 * reaches both network rules and the toolbar button, with no other event to
 * carry it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MockInstance } from 'vitest';
import { fakeBrowser } from 'wxt/testing';
import { browser } from 'wxt/browser';
import { defaultSettings } from '@movar/settings';
import { disableHostUntilUpdate, storeSnooze } from '../../lib/pause';
import {
  currentRule,
  googleRedirectRule,
  installDnr,
  loadBackground,
  setIcon,
  stubAction,
  stubCommands,
} from './background.test-utils';

vi.mock('@movar/lang-detect/franc', () => ({
  francEngine: { id: 'franc', isAvailable: () => true, detect: vi.fn() },
  francRung3Resolver: { id: 'franc-rung3' },
  warmFranc: vi.fn(),
}));

const TAB = 7;
const CRASHED_KEY = 'movar:disabledUntilUpdateHosts';

beforeEach(async () => {
  fakeBrowser.reset();
  stubCommands();
  stubAction();
  setIcon.mockClear();
  installDnr();
  await fakeBrowser.storage.sync.set({ settings: defaultSettings });
});

afterEach(async () => {
  // Drain the worker's fire-and-forget chains before the DNR fake goes away.
  await settle();
  vi.restoreAllMocks();
});

async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 10));
}

/** Both rules' excluded hosts, in the order [Accept-Language, Google]. */
function excludedInBothRules(): (string[] | undefined)[] {
  return [currentRule(), googleRedirectRule()].map((rule) => {
    if (!rule) throw new Error('rule is not installed');
    return rule.condition.excludedRequestDomains;
  });
}

/** Start the worker and let its wake work finish, so whatever changes next is
 *  carried by the change itself. */
async function loadSettledBackground(): Promise<void> {
  await loadBackground();
  await settle();
  expect(excludedInBothRules()).toEqual([undefined, undefined]);
}

describe('a site turned off from the crash screen', () => {
  it('leaves both network rules at once, and comes back when it is turned on again', async () => {
    await loadSettledBackground();

    await disableHostUntilUpdate('shop.example');
    await vi.waitFor(() => {
      expect(excludedInBothRules()).toEqual([['shop.example'], ['shop.example']]);
    });

    await fakeBrowser.storage.local.set({ [CRASHED_KEY]: [] });
    await vi.waitFor(() => {
      expect(excludedInBothRules()).toEqual([undefined, undefined]);
    });
  });

  it('repaints the toolbar button of a tab showing that site', async () => {
    const query = vi.spyOn(browser.tabs, 'query') as unknown as MockInstance<
      () => Promise<unknown>
    >;
    query.mockResolvedValue([{ id: TAB, url: 'https://shop.example/', status: 'complete' }]);
    await loadSettledBackground();
    setIcon.mockClear();

    await disableHostUntilUpdate('shop.example');

    await vi.waitFor(() => {
      expect(setIcon).toHaveBeenCalledWith({
        tabId: TAB,
        path: expect.objectContaining({ '16': 'icon/state/exempt-16.png' }) as unknown,
      });
    });
  });
});

describe('every other site-level reason', () => {
  it.each<[string, () => Promise<void>]>([
    [
      'an exempt site',
      async () =>
        fakeBrowser.storage.sync.set({
          settings: { ...defaultSettings, allowlist: ['shop.example'] },
        }),
    ],
    ['a snoozed site', async () => storeSnooze('shop.example', Date.now() + 3_600_000)],
  ])('%s leaves both network rules too', async (_what, standDown) => {
    await loadSettledBackground();
    await standDown();
    await vi.waitFor(() => {
      expect(excludedInBothRules()).toEqual([['shop.example'], ['shop.example']]);
    });
  });
});

describe('a settings change that is not about standing down', () => {
  it('still reaches the network rules: they carry the language order', async () => {
    await loadSettledBackground();
    const before = JSON.stringify(currentRule());
    await fakeBrowser.storage.sync.set({ settings: { ...defaultSettings, priority: ['en'] } });
    await vi.waitFor(() => {
      expect(JSON.stringify(currentRule())).not.toBe(before);
    });
  });
});
