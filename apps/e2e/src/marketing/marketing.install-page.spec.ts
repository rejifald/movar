/**
 * Behaviour coverage for the `/install` page's three states, chosen client-side
 * from the visitor's user agent (apps/marketing/src/components/InstallGuide.astro
 * + `detectInstallTarget()`):
 *
 *  - `store` (desktop Chrome): the detected browser's steps, step 1 carrying the
 *    install link, then «Where else Movar works» with a MUTED browser list.
 *  - `unsupported` (Android Chrome): one statement, no steps, a BRAND browser list.
 *  - `unknown` (an unrecognised UA, and what no-JS sees): the unknown lead and a
 *    brand list, no steps.
 *
 * Which state shows is invisible to a screenshot of any one browser and a wrong
 * one is pixel-plausible, so each is driven here through a pinned user agent, in
 * both locales. Pixels are `marketing.visual.spec.ts`'s job, not this file's.
 * Every panel the page can show is also held to no sideways scroll at phone
 * width.
 *
 * Runs against the same `astro preview` server as the visual suite — see
 * `playwright.marketing.config.ts`.
 */
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

import { expectNoHorizontalScroll, PHONE_WIDTHS } from '../fixtures/horizontal-scroll';

const UA = {
  chrome:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  androidChrome:
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  // No token the detection table knows, and not a mobile UA.
  unknown: 'Mozilla/5.0 (X11; Linux x86_64) Gecko/20100101 ObscureBrowser/1.0',
} as const;

const LOCALES = [
  {
    name: 'en',
    path: '/install',
    locale: 'en-US',
    unsupported: "This browser isn't supported.",
    unknown: 'You can install Movar in these browsers:',
    other: 'Where else Movar works',
  },
  {
    name: 'uk',
    path: '/uk/install',
    locale: 'uk-UA',
    unsupported: 'Цей браузер не підтримується.',
    unknown: 'Мовар можна встановити в цих браузерах:',
    other: 'Де ще працює Мовар',
  },
] as const;

/** One user agent per panel the page can show, with the element that proves it did. */
const PANELS = [
  { name: 'Chromium steps', userAgent: UA.chrome, shows: '[data-flow="chromium"]' },
  {
    name: 'Edge steps',
    userAgent: `${UA.chrome} Edg/131.0.0.0`,
    shows: '[data-edge-note]',
  },
  {
    name: 'Firefox steps',
    userAgent: 'Mozilla/5.0 (Android 14; Mobile; rv:142.0) Gecko/142.0 Firefox/142.0',
    shows: '[data-flow="firefox"]',
  },
  {
    name: 'Safari steps',
    userAgent:
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
    shows: '[data-flow="safari"]',
  },
  {
    name: 'iOS Safari steps',
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
    shows: '[data-flow="safariIos"]',
  },
  { name: 'unsupported', userAgent: UA.androidChrome, shows: '[data-state="unsupported"]' },
  { name: 'unknown', userAgent: UA.unknown, shows: '[data-state="unknown"]' },
] as const;

const STEPS = '[data-flow]:not([hidden]) ol > li';
/** The visible browser list, which is the one carrying the shared anchor id. */
const LIST = 'ul#install-browsers';

/** Resolve the page's state: the script reveals exactly one `[data-state]`. */
async function openInstall(page: Page, path: string): Promise<void> {
  await page.goto(path, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('[data-state]:not([hidden])')).toHaveCount(1);
}

for (const L of LOCALES) {
  test.describe(`install page (${L.name}) — desktop Chrome`, () => {
    test.use({ userAgent: UA.chrome, locale: L.locale });

    test('shows the steps with the install link in step 1, then a muted list', async ({ page }) => {
      await openInstall(page, L.path);
      await expect(page.locator('[data-state="store"]')).toBeVisible();

      await expect(page.locator(STEPS).first()).toBeVisible();
      expect(await page.locator(STEPS).count()).toBeGreaterThan(1);
      await expect(page.locator(STEPS).first().locator('a[data-cta]')).toBeVisible();

      await expect(page.getByRole('heading', { name: L.other })).toBeVisible();
      const list = page.locator(LIST);
      await expect(list.locator('li')).toHaveCount(6);
      await expect(list.locator('svg').first()).toHaveClass(/text-ink-faint/);

      // No statement, no unknown lead.
      await expect(page.getByText(L.unsupported)).toBeHidden();
      await expect(page.getByText(L.unknown)).toBeHidden();
      // The page's one `id="download"`.
      await expect(page.locator('[id="download"]')).toHaveCount(1);
    });
  });

  test.describe(`install page (${L.name}) — Android Chrome`, () => {
    test.use({ userAgent: UA.androidChrome, locale: L.locale });

    test('states the browser is unsupported, with no steps and a brand list', async ({ page }) => {
      await openInstall(page, L.path);

      await expect(page.getByText(L.unsupported)).toBeVisible();
      await expect(page.locator(STEPS)).toHaveCount(0);
      await expect(page.getByRole('heading', { name: L.other })).toBeHidden();

      const list = page.locator(LIST);
      await expect(list.locator('li')).toHaveCount(6);
      await expect(list.locator('svg').first()).not.toHaveClass(/text-ink-faint/);
    });
  });

  test.describe(`install page (${L.name}) — unrecognised browser`, () => {
    test.use({ userAgent: UA.unknown, locale: L.locale });

    test('shows the unknown lead and the brand list, no steps', async ({ page }) => {
      await openInstall(page, L.path);

      await expect(page.getByText(L.unknown)).toBeVisible();
      await expect(page.getByText(L.unsupported)).toBeHidden();
      await expect(page.locator(STEPS)).toHaveCount(0);

      const list = page.locator(LIST);
      await expect(list.locator('li')).toHaveCount(6);
      await expect(list.locator('svg').first()).not.toHaveClass(/text-ink-faint/);
    });
  });
}

for (const L of LOCALES) {
  for (const panel of PANELS) {
    test.describe(`install page (${L.name}) — ${panel.name} at phone width`, () => {
      test.use({ userAgent: panel.userAgent, locale: L.locale });

      test('does not scroll sideways', async ({ page }) => {
        for (const width of PHONE_WIDTHS) {
          await page.setViewportSize({ width, height: 800 });
          await openInstall(page, L.path);
          await expect(page.locator(panel.shows)).toBeVisible();
          await expectNoHorizontalScroll(page);
        }
      });
    });
  }
}
