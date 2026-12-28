/**
 * Tabs that are open while the settings turn Movar off on them, or back on. The
 * unit tests (content-runtime.turned-off.test.ts) cover the cases; what only a
 * real browser shows is that the page's own events arrive as assumed, and what
 * becomes of a switch while a reload waits for the server.
 */
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { BrowserContext, Page, Worker } from '@playwright/test';
import { expect, test } from '../fixtures/extension';
import type { MovarSettings } from '@movar/settings';

const SITE = 'mocked-open-tab.example.test';
const ORIGIN = `https://news.${SITE}`;

/** Longer than the tab waits before it works again, and than a debounced pass. */
const SETTLED_MS = 2500;

const EXEMPT: Partial<MovarSettings> = { allowlist: [SITE] };
const OFF: Partial<MovarSettings> = { enabled: false };
const WORKING: Partial<MovarSettings> = { allowlist: [], enabled: true };

/** A page of the site at `origin`: Ukrainian under `/uk`, Russian elsewhere. */
function pageAt(origin: string, path: string): string {
  const lang = path.startsWith('/uk') ? 'uk' : 'ru';
  return `<!doctype html><html lang="${lang}"><head><title>${lang}</title>
    <link rel="alternate" hreflang="uk" href="${origin}/uk/page">
    <link rel="alternate" hreflang="ru" href="${origin}/page"></head>
    <body><p>${lang}</p></body></html>`;
}

async function serveSite(context: BrowserContext): Promise<void> {
  await context.route(`${ORIGIN}/**`, async (route) => {
    await route.fulfill({
      contentType: 'text/html; charset=utf-8',
      body: pageAt(ORIGIN, new URL(route.request().url()).pathname),
    });
  });
}

/** The same site on a real local server, whose answers can be made to wait. An
 *  intercepted request is no stand-in here: with one, a switch that a pending
 *  reload cancels in Chromium goes through. */
async function startSlowSite(): Promise<{
  origin: string;
  delay: { ms: number };
  /** Paths of the pages the browser waited for and got, in order. */
  answered: string[];
  stop: () => void;
}> {
  const delay = { ms: 0 };
  const answered: string[] = [];
  let origin = '';
  const server = createServer((request, response) => {
    const url = request.url ?? '/';
    setTimeout(() => {
      // The browser gave this request up for another one.
      if (response.destroyed) return;
      // Leaves out the browser's own request for an icon.
      if (url.endsWith('/page')) answered.push(url);
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      response.end(pageAt(origin, url));
    }, delay.ms);
  });
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  origin = `http://news.shop.localhost:${(server.address() as AddressInfo).port}`;
  return {
    origin,
    delay,
    answered,
    stop: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}

/** The site's router shows a Russian page without a load. */
async function routeToRussianPage(page: Page): Promise<void> {
  await page.evaluate(() => {
    document.documentElement.lang = 'ru';
    history.pushState({}, '', '/page');
    document.body.append(document.createElement('article'));
  });
}

/** What the popup does for "Turn on for this site": store, then reload the tab. */
async function turnOnAndReload(worker: Worker, tabUrl: string): Promise<void> {
  await worker.evaluate(async (url) => {
    const { settings } = await chrome.storage.sync.get('settings');
    // By address: the active tab can still be the onboarding page.
    const tabs = await chrome.tabs.query({});
    const tab = tabs.find((candidate) => candidate.url === url);
    if (tab?.id == null) throw new Error(`no tab shows ${url}`);
    await chrome.storage.sync.set({ settings: { ...(settings as object), allowlist: [] } });
    // The popup asks the worker once or twice more before it reloads.
    await new Promise((resolve) => setTimeout(resolve, 50));
    await chrome.tabs.reload(tab.id);
  }, tabUrl);
}

test.describe('a tab that is already open', () => {
  for (const [what, change] of [
    ['its parent site is exempted', EXEMPT],
    ['Movar is turned off', OFF],
  ] as const) {
    test(`is left alone once ${what}, and works again when that ends`, async ({
      movarContext,
      movarPage,
      setMovarSettings,
    }) => {
      await serveSite(movarContext);
      await movarPage.goto(`${ORIGIN}/page`);
      // Working: the Russian page is switched.
      await expect(movarPage).toHaveURL(`${ORIGIN}/uk/page`);

      await setMovarSettings(change);
      await routeToRussianPage(movarPage);
      await movarPage.waitForTimeout(SETTLED_MS);
      expect(movarPage.url()).toBe(`${ORIGIN}/page`);

      await setMovarSettings(WORKING);
      await expect(movarPage).toHaveURL(`${ORIGIN}/uk/page`);
    });
  }

  test('starts working when the site it was loaded on is no longer exempt', async ({
    movarContext,
    movarPage,
    setMovarSettings,
  }) => {
    await serveSite(movarContext);
    await setMovarSettings(EXEMPT);
    await movarPage.goto(`${ORIGIN}/page`);
    await movarPage.waitForTimeout(SETTLED_MS);
    expect(movarPage.url()).toBe(`${ORIGIN}/page`);

    await setMovarSettings(WORKING);
    await expect(movarPage).toHaveURL(`${ORIGIN}/uk/page`);
  });

  test('is switched after the popup turns it on and reloads it from a slow server', async ({
    movarPage,
    serviceWorker,
    setMovarSettings,
  }) => {
    const site = await startSlowSite();
    try {
      await setMovarSettings({ allowlist: ['shop.localhost'] });
      await movarPage.goto(`${site.origin}/page`);
      await movarPage.bringToFront();

      // The tab would start working by itself while this reload still waits.
      site.delay.ms = SETTLED_MS;
      site.answered.length = 0;
      await turnOnAndReload(serviceWorker, `${site.origin}/page`);

      await expect(movarPage).toHaveURL(`${site.origin}/uk/page`, { timeout: 4 * SETTLED_MS });
      // The tab let the reload finish; which of the two wins otherwise depends on
      // whether the visitor has touched the page.
      expect(site.answered).toEqual(['/page', '/uk/page']);
    } finally {
      site.stop();
    }
  });
});
