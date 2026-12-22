/**
 * The suite's reduced-motion setting reaches the page, and the hero demo obeys it.
 *
 * The visual suite's home baselines are only reproducible while the demo
 * (`ExampleDrum.astro`) stays on its first scenario, and that rests on two things
 * nothing else asserts: that `playwright.marketing.config.ts` really sets
 * `prefers-reduced-motion`, and that the demo stops for it. The first was silently
 * false until 2026-12, because a `use` key the runner doesn't know is dropped.
 *
 * So the held test overrides nothing: it runs on the config's own setting. The
 * second test is its control — the same steps with the preference off, where the
 * demo must move, or the first would pass on a demo that never runs at all.
 */
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

/** Long enough for one of the demo's 4500ms steps, too short for two. */
const ONE_STEP_MS = 6000;

test.use({ locale: 'uk-UA' });

/**
 * Load the home page on a stopped clock, run it on by one step, and return the
 * selected tab's index. Stopped before the load, so a slow host can't add steps.
 */
async function drumTabAfterOneStep(page: Page): Promise<number> {
  await page.clock.install({ time: 0 });
  await page.clock.pauseAt(1000);
  await page.goto('/uk/');
  await page.clock.runFor(ONE_STEP_MS);

  return page
    .locator('[data-drum-tab]')
    .evaluateAll((tabs) => tabs.findIndex((tab) => tab.getAttribute('aria-selected') === 'true'));
}

test('the hero demo stays on its first scenario under the suite config', async ({ page }) => {
  expect(await drumTabAfterOneStep(page)).toBe(0);
});

test.describe('with motion allowed', () => {
  test.use({ contextOptions: { reducedMotion: 'no-preference' } });

  test('the hero demo advances', async ({ page }) => {
    expect(await drumTabAfterOneStep(page)).toBe(1);
  });
});
