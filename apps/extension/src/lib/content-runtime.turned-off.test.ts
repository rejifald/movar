/**
 * A tab that is open while the settings turn Movar off on it, or back on: it must
 * stop at once, whatever asks for a pass, and work again without a reload. Every
 * test starts through `main()`, so the page's own events reach the runtime the
 * way the browser delivers them.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import { fakeBrowser } from 'wxt/testing';
import type { ContentScriptContext } from 'wxt/utils/content-script-context';
import { defaultSettings } from '@movar/settings';
import type { MovarSettings } from '@movar/settings';
import { RELOAD_PATIENCE_MS, TURN_ON_DELAY_MS } from './content-runtime';
import { RETRY_SETTLE_DELAY_MS } from './empty-results-retry';
import { getAttemptedUrls } from './loop-guard';
import { fakeConcealModule, installFakeChunks } from '../entrypoints/__tests__/content.test-utils';
import {
  addedNodesRecord,
  recordBackgroundMessages,
  stubLocation,
  stubMutationObserver,
  useContentRuntime,
} from './content-runtime.test-utils';
import type { StubbedLocation } from './content-runtime.test-utils';

const pageText = vi.hoisted(() => ({ sample: vi.fn(() => '') }));
vi.mock('./page-text', () => ({ sampleVisibleText: pageText.sample }));
vi.mock('./capability-loader', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  provisionCapabilities: vi.fn(),
}));

const h = useContentRuntime();

const PAGE = 'https://shop.example/catalog';
const UK_PAGE = 'https://shop.example/uk/catalog';
const HOUR = 3_600_000;

const working: MovarSettings = {
  ...defaultSettings,
  priority: ['uk'],
  blocked: ['ru'],
  contentModification: true,
};
const exempt: MovarSettings = { ...working, allowlist: ['shop.example'] };
const off: MovarSettings = { ...working, enabled: false };

/** What turns Movar off on {@link PAGE}, and the words for it. */
const TURNED_OFF: [string, string, MovarSettings][] = [
  ['the site is exempted', PAGE, exempt],
  ['its parent site is exempted', 'https://news.shop.example/catalog', exempt],
  ['Movar is turned off', PAGE, off],
];

async function store(settings: MovarSettings): Promise<void> {
  await fakeBrowser.storage.sync.set({ settings });
}

/** Let storage answer and passes run, without letting a second go by. */
async function settle(): Promise<void> {
  await vi.advanceTimersByTimeAsync(200);
}

interface OpenTab {
  loc: StubbedLocation;
  conceal: ReturnType<typeof fakeConcealModule>;
  /** The page adds an article; the debounced observer asks for a pass. */
  mutate(): Promise<void>;
  /** The site's router moves to `href` without a load. */
  route(href: string): Promise<void>;
}

/** Load a page in the first language with whatever is stored, and run `main()`. */
async function openTab(href = PAGE): Promise<OpenTab> {
  const loc = stubLocation(href);
  document.documentElement.lang = 'uk';
  const conceal = fakeConcealModule();
  installFakeChunks({ 'features/conceal.js': conceal });
  const observer = stubMutationObserver();
  let onRoute: ((event: { newUrl: URL; oldUrl: URL }) => void) | undefined;
  const ctx = {
    addEventListener: (_target: unknown, _type: string, handler: typeof onRoute) => {
      onRoute = handler;
    },
  } as unknown as ContentScriptContext;
  void h.runtime.main(ctx);
  await settle();
  return {
    loc,
    conceal,
    mutate: async () => {
      const record = addedNodesRecord(document.createElement('article'));
      for (const callback of observer.callbacks) callback([record], {} as MutationObserver);
      await settle();
    },
    route: async (next) => {
      const oldUrl = new URL(loc.href);
      const newUrl = new URL(next);
      loc.href = newUrl.href;
      loc.pathname = newUrl.pathname;
      onRoute?.({ newUrl, oldUrl });
      await settle();
    },
  };
}

/** The page now reads as Russian and offers a Ukrainian version. */
function turnRussian(): void {
  document.documentElement.lang = 'ru';
  document.head.innerHTML = `<link rel="alternate" hreflang="uk" href="${UK_PAGE}">`;
}

beforeEach(() => {
  vi.useFakeTimers();
  pageText.sample.mockReturnValue('');
  recordBackgroundMessages();
});

afterEach(() => {
  document.head.innerHTML = '';
});

describe('a tab that is open when Movar is turned off on it', () => {
  it.each(TURNED_OFF)('runs no further pass when %s', async (_why, href, settings) => {
    await store(working);
    const tab = await openTab(href);
    expect(tab.conceal.applyContentModification).toHaveBeenCalledOnce();

    await store(settings);
    await settle();
    turnRussian();
    await tab.mutate();
    await tab.route(new URL('/about', href).href);
    await tab.mutate();
    await vi.advanceTimersByTimeAsync(10_000);

    expect(tab.loc.replace).not.toHaveBeenCalled();
    expect(tab.conceal.applyContentModification).toHaveBeenCalledOnce();
    expect(getAttemptedUrls()).toEqual([]);
  });

  it('keeps what is hidden on the page as it is', async () => {
    await store(working);
    const tab = await openTab();

    await store(exempt);
    await settle();

    expect(tab.conceal.teardownContentModification).not.toHaveBeenCalled();
  });

  it.each(TURNED_OFF)(
    'stops a pass that is waiting for detection when %s, and runs none after it',
    async (_why, href, settings) => {
      await store(working);
      const tab = await openTab(href);
      const answers: (() => void)[] = [];
      recordBackgroundMessages((msg): unknown =>
        msg.type === 'movar:detectText'
          ? new Promise((resolve) => {
              answers.push(() => {
                resolve({ language: 'ru', confidence: 0.9, engine: 'franc' });
              });
            })
          : undefined,
      );
      vi.spyOn(AbortSignal, 'timeout').mockReturnValue(new AbortController().signal);
      pageText.sample.mockReturnValue('Текст сторінки без жодних мовних позначок');
      turnRussian();
      document.documentElement.removeAttribute('lang');
      await tab.mutate();
      await vi.waitFor(() => {
        expect(answers).toHaveLength(1);
      });
      // Waits for the pass in flight.
      await tab.mutate();

      await store(settings);
      await settle();
      answers[0]?.();
      await settle();
      document.documentElement.lang = 'ru';
      await tab.mutate();

      expect(answers).toHaveLength(1);
      expect(tab.loc.replace).not.toHaveBeenCalled();
      expect(getAttemptedUrls()).toEqual([]);
    },
  );

  it('drops an empty-results retry that is already armed', async () => {
    const switching = { ...working, contentModification: false };
    await store(switching);
    document.body.innerHTML = '<div id="search"><div id="rso"></div></div>';
    const tab = await openTab('https://www.google.com/search?q=a&hl=uk&lr=lang_uk');

    await store({ ...switching, allowlist: ['google.com'] });
    await tab.mutate();
    await vi.advanceTimersByTimeAsync(2 * RETRY_SETTLE_DELAY_MS);

    expect(tab.loc.replace).not.toHaveBeenCalled();
  });

  it('stays off when a pause of the whole browser starts and ends', async () => {
    await store(working);
    const tab = await openTab();
    await store(exempt);
    turnRussian();

    await fakeBrowser.storage.local.set({ 'movar:pausedIndefinitely': true });
    await settle();
    await fakeBrowser.storage.local.set({ 'movar:pausedIndefinitely': false });
    await settle();
    await tab.mutate();

    expect(tab.loc.replace).not.toHaveBeenCalled();
  });

  it('goes on working when another site is exempted, or the settings vanish', async () => {
    await store(working);
    const tab = await openTab();

    await store({ ...working, allowlist: ['other.example'] });
    await fakeBrowser.storage.sync.remove('settings');
    await settle();
    turnRussian();
    await tab.mutate();

    expect(tab.loc.replace).toHaveBeenCalledExactlyOnceWith(UK_PAGE);
  });
});

describe('a tab that is open when Movar is turned back on', () => {
  it.each(TURNED_OFF)('works again after %s', async (_why, href, settings) => {
    await store(working);
    const tab = await openTab(href);
    await store(settings);
    await settle();
    turnRussian();
    await tab.mutate();

    await store(working);
    // The popup reloads the tab it turned on. A switch begun before that reload
    // would be cancelled by it, and its loop-guard mark would stop the next one.
    await settle();
    await tab.mutate();
    expect(tab.loc.replace).not.toHaveBeenCalled();
    expect(getAttemptedUrls()).toEqual([]);

    await vi.advanceTimersByTimeAsync(TURN_ON_DELAY_MS);
    expect(tab.loc.replace).toHaveBeenCalledExactlyOnceWith(UK_PAGE);
  });

  it('stays off when it is turned off again at once', async () => {
    await store(working);
    const tab = await openTab();
    turnRussian();
    await store(exempt);
    await store(working);
    await settle();
    await store(exempt);

    await vi.advanceTimersByTimeAsync(2 * TURN_ON_DELAY_MS);

    expect(tab.loc.replace).not.toHaveBeenCalled();
  });

  it('waits for the pause to end when Movar is paused too', async () => {
    await store(working);
    const tab = await openTab();
    await store(exempt);
    await fakeBrowser.storage.local.set({ 'movar:pausedIndefinitely': true });
    turnRussian();

    await store(working);
    await vi.advanceTimersByTimeAsync(2 * TURN_ON_DELAY_MS);
    expect(tab.loc.replace).not.toHaveBeenCalled();

    await fakeBrowser.storage.local.set({ 'movar:pausedIndefinitely': false });
    await settle();
    expect(tab.loc.replace).toHaveBeenCalledExactlyOnceWith(UK_PAGE);
  });
});

describe('a tab that was loaded while Movar was off on it', () => {
  it.each(TURNED_OFF)('starts working when that ends: %s', async (_why, href, settings) => {
    await store(settings);
    const tab = await openTab(href);
    turnRussian();
    await tab.mutate();
    await tab.route(new URL('/about', href).href);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(tab.loc.replace).not.toHaveBeenCalled();

    await store(working);
    await settle();
    expect(tab.loc.replace).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(TURN_ON_DELAY_MS);
    expect(tab.loc.replace).toHaveBeenCalledExactlyOnceWith(UK_PAGE);
  });

  it('follows the page and the settings from then on', async () => {
    await store(exempt);
    const tab = await openTab();
    await store(working);
    await vi.advanceTimersByTimeAsync(2 * TURN_ON_DELAY_MS);
    expect(tab.conceal.applyContentModification).toHaveBeenCalledOnce();

    await tab.mutate();
    expect(tab.conceal.applyContentModification).toHaveBeenCalledTimes(2);

    await store(exempt);
    await tab.mutate();
    expect(tab.conceal.applyContentModification).toHaveBeenCalledTimes(2);
  });

  // The runtime didn't watch the page meanwhile, so it can't tell an overlay the
  // site put up from one the user opened.
  it.each([
    ['answers it on a fresh load', working, 1],
    ['leaves it to the user on a late start', exempt, 0],
  ])('sees a language gate, and %s', async (_what, settings, clicks) => {
    await store(settings);
    document.body.innerHTML = `
      <div id="gate" style="position:fixed;inset:0;z-index:99999;"><div>
        <p>Оберіть мову</p>
        <p><a href="https://shop.example/ua/thing">Українська</a> <a href="https://shop.example/ru/thing">Русский</a></p>
      </div></div>`;
    const gate = document.querySelector('#gate')!;
    const { innerWidth: width, innerHeight: height } = globalThis;
    gate.getBoundingClientRect = () =>
      ({ x: 0, y: 0, top: 0, left: 0, right: width, bottom: height, width, height }) as DOMRect;
    const onClick = vi.fn((event: Event) => {
      event.preventDefault();
    });
    gate.addEventListener('click', onClick);
    await openTab();

    await store(working);
    await vi.advanceTimersByTimeAsync(2 * TURN_ON_DELAY_MS);

    expect(onClick).toHaveBeenCalledTimes(clicks);
  });

  it('waits until the last of several reasons has ended', async () => {
    await store(exempt);
    await fakeBrowser.storage.local.set({
      'movar:disabledUntilUpdateHosts': ['shop.example'],
      'movar:snoozedHosts': { 'shop.example': Date.now() + HOUR },
    });
    const tab = await openTab();
    turnRussian();

    await store(working);
    await vi.advanceTimersByTimeAsync(2 * TURN_ON_DELAY_MS);
    await fakeBrowser.storage.local.remove('movar:disabledUntilUpdateHosts');
    await vi.advanceTimersByTimeAsync(2 * TURN_ON_DELAY_MS);
    expect(tab.loc.replace).not.toHaveBeenCalled();

    await fakeBrowser.storage.local.set({ 'movar:snoozedHosts': {} });
    await settle();
    expect(tab.loc.replace).toHaveBeenCalledExactlyOnceWith(UK_PAGE);
  });

  it('notices a change that lands while it waits for the reload', async () => {
    await store(exempt);
    const tab = await openTab();
    turnRussian();
    await store(working);
    await settle();
    await store(exempt);
    await vi.advanceTimersByTimeAsync(3 * TURN_ON_DELAY_MS);
    expect(tab.loc.replace).not.toHaveBeenCalled();

    await store(working);
    await vi.advanceTimersByTimeAsync(2 * TURN_ON_DELAY_MS);
    expect(tab.loc.replace).toHaveBeenCalledExactlyOnceWith(UK_PAGE);
  });
});

/** Make the next `count` reads of the settings fail. */
function failReads(count: number): void {
  const get = vi.spyOn(fakeBrowser.storage.sync, 'get');
  for (let i = 0; i < count; i += 1) get.mockRejectedValueOnce(new Error('storage is gone'));
}

describe('a tab that the popup turns on and reloads', () => {
  it.each([
    ['opened before it was turned off', working],
    ['loaded while it was off', exempt],
  ])('leaves no loop-guard mark while the server is slow: %s', async (_what, loadedWith) => {
    await store(loadedWith);
    const tab = await openTab();
    await store(exempt);
    await settle();
    turnRussian();

    await store(working);
    await settle();
    globalThis.dispatchEvent(new Event('beforeunload'));
    await vi.advanceTimersByTimeAsync(RELOAD_PATIENCE_MS - TURN_ON_DELAY_MS);
    await tab.mutate();
    expect(tab.loc.replace).not.toHaveBeenCalled();
    expect(getAttemptedUrls()).toEqual([]);

    // Still the same page: the reload was stopped.
    await vi.advanceTimersByTimeAsync(3 * TURN_ON_DELAY_MS);
    expect(tab.loc.replace).toHaveBeenCalledExactlyOnceWith(UK_PAGE);
  });
});

/** "Resume" on a tab loaded while Movar was off and paused, then nearly the
 *  whole wait. */
async function openResumedTab(): Promise<OpenTab> {
  await store(off);
  await fakeBrowser.storage.local.set({ 'movar:pausedIndefinitely': true });
  const tab = await openTab();
  turnRussian();
  await fakeBrowser.storage.local.set({ 'movar:pausedIndefinitely': false });
  await vi.advanceTimersByTimeAsync(TURN_ON_DELAY_MS - 10);
  return tab;
}

describe('a tab that is turned on while it already waits', () => {
  it('counts the wait from the change that turned it on', async () => {
    const tab = await openResumedTab();

    await store(working);
    await vi.advanceTimersByTimeAsync(TURN_ON_DELAY_MS - 10);
    expect(tab.loc.replace).not.toHaveBeenCalled();
    expect(getAttemptedUrls()).toEqual([]);

    await vi.advanceTimersByTimeAsync(20);
    expect(tab.loc.replace).toHaveBeenCalledExactlyOnceWith(UK_PAGE);
  });

  // A read can be answered with a setting whose event is still on its way.
  it('waits also when it reads the setting before it is told of it', async () => {
    const tab = await openResumedTab();
    const get = vi.spyOn(fakeBrowser.storage.sync, 'get');
    (get as Mock).mockResolvedValue({ settings: working });
    await fakeBrowser.storage.local.set({ 'movar:pausedUntil': null });
    await vi.advanceTimersByTimeAsync(TURN_ON_DELAY_MS - 10);

    globalThis.dispatchEvent(new Event('beforeunload'));
    await vi.advanceTimersByTimeAsync(RELOAD_PATIENCE_MS - TURN_ON_DELAY_MS);

    expect(tab.loc.replace).not.toHaveBeenCalled();
    expect(getAttemptedUrls()).toEqual([]);
  });

  // The page is told of a reload once, and it can wait for the server for long.
  it.each([
    ['opened before it was turned off', working],
    ['loaded while it was off', exempt],
  ])('remembers the reload when another setting changes: %s', async (_what, loadedWith) => {
    await store(loadedWith);
    const tab = await openTab();
    await store(exempt);
    await settle();
    turnRussian();
    await store(working);
    await settle();
    globalThis.dispatchEvent(new Event('beforeunload'));
    await settle();

    await store({ ...working, concealMode: 'hide' });
    await vi.advanceTimersByTimeAsync(RELOAD_PATIENCE_MS - TURN_ON_DELAY_MS);
    expect(tab.loc.replace).not.toHaveBeenCalled();
    expect(getAttemptedUrls()).toEqual([]);

    await vi.advanceTimersByTimeAsync(3 * TURN_ON_DELAY_MS);
    expect(tab.loc.replace).toHaveBeenCalledExactlyOnceWith(UK_PAGE);
  });

  it('forgets a reload that was stopped', async () => {
    await store(working);
    const tab = await openTab();
    await store(exempt);
    await store(working);
    await settle();
    globalThis.dispatchEvent(new Event('beforeunload'));
    await vi.advanceTimersByTimeAsync(RELOAD_PATIENCE_MS + TURN_ON_DELAY_MS);
    await store(exempt);
    await settle();
    turnRussian();

    await store(working);
    await vi.advanceTimersByTimeAsync(2 * TURN_ON_DELAY_MS);

    expect(tab.loc.replace).toHaveBeenCalledExactlyOnceWith(UK_PAGE);
  });
});

describe('a tab whose stored settings cannot be read as it loads', () => {
  it('tries again by itself', async () => {
    await store(working);
    failReads(2);
    const tab = await openTab();
    turnRussian();

    await vi.advanceTimersByTimeAsync(3 * TURN_ON_DELAY_MS);

    expect(tab.loc.replace).toHaveBeenCalledExactlyOnceWith(UK_PAGE);
  });

  it('gives up after a few tries, until something is stored', async () => {
    await store(working);
    const get = vi.spyOn(fakeBrowser.storage.sync, 'get');
    get.mockRejectedValue(new Error('storage is gone'));
    const tab = await openTab();
    turnRussian();
    await vi.advanceTimersByTimeAsync(HOUR);
    const tries = get.mock.calls.length;
    expect(tries).toBeLessThan(10);
    get.mockRestore();
    await vi.advanceTimersByTimeAsync(HOUR);
    expect(tab.loc.replace).not.toHaveBeenCalled();

    await fakeBrowser.storage.local.set({ 'movar:pausedIndefinitely': false });
    await vi.advanceTimersByTimeAsync(2 * TURN_ON_DELAY_MS);

    expect(tab.loc.replace).toHaveBeenCalledExactlyOnceWith(UK_PAGE);
  });

  it('starts nothing on an exempt site', async () => {
    await store(exempt);
    failReads(2);
    const tab = await openTab();
    turnRussian();

    await vi.advanceTimersByTimeAsync(10 * TURN_ON_DELAY_MS);

    expect(tab.loc.replace).not.toHaveBeenCalled();
    expect(tab.conceal.applyContentModification).not.toHaveBeenCalled();
  });
});
