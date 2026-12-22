/**
 * Survivor-tooltip keyboard behaviour — where Tab lands.
 *
 * The tooltip's host sits at the end of `document.body`, so its "Show" action
 * is out of reach from a picker in the middle of a page unless Movar routes Tab
 * to it (`routeTab` in apps/extension/src/lib/tooltip.ts). The unit tests cover
 * which keys Movar claims. Only a browser has a tab order, so what the user
 * actually lands on is asserted here, through the real picker filter.
 */
import type { BrowserContext, Locator, Page } from '@playwright/test';
import { expect, test } from '../fixtures/extension';
import { mockSite } from '../fixtures/content-mock';
import { readMovarDomState, waitForMovarSettled } from '../fixtures/movar-state';

const PICKER_URL = 'https://mocked-picker-survivor.example.test/';

/** Well past the tooltip's 150 ms close delay. */
const PAST_CLOSE_DELAY_MS = 400;

/** ru is hidden, uk + en survive. `after` stands for the rest of the page. */
async function openPicker(movarContext: BrowserContext, movarPage: Page): Promise<void> {
  const route = await mockSite(movarContext, `${PICKER_URL}**`, 'picker-survivor-uk');
  await movarPage.goto(PICKER_URL, { waitUntil: 'domcontentloaded' });
  await waitForMovarSettled(movarPage, { timeoutMs: 10_000 });
  expect(route.hits).toBeGreaterThanOrEqual(1);
  expect((await readMovarDomState(movarPage)).hiddenLinkCount).toBe(1);
  await expect(movarPage.locator('[data-movar-tooltip]')).toHaveCount(2);

  await movarPage.evaluate(() => {
    const after = document.createElement('button');
    after.id = 'after';
    after.textContent = 'Кошик';
    document.body.querySelector('nav')!.after(after);
  });
}

const link = (page: Page, language: string): Locator => page.locator(`a[hreflang="${language}"]`);
/** The action holding focus in a tooltip the user can see. Matched by focus
 *  because the previous link's tooltip may still be in its close delay. */
const focusedAction = (page: Page): Locator =>
  page.locator('[data-movar-tooltip][data-state="open"] .action:focus');

test('Tab reaches the action after the last language, then goes on into the page', async ({
  movarContext,
  movarPage,
}) => {
  await openPicker(movarContext, movarPage);

  await link(movarPage, 'uk').focus();
  await movarPage.keyboard.press('Tab');
  await expect(link(movarPage, 'en')).toBeFocused();
  await movarPage.keyboard.press('Tab');
  await expect(focusedAction(movarPage)).toHaveCount(1);
  // The close timer the anchor's blur started must not take it away again.
  await movarPage.waitForTimeout(PAST_CLOSE_DELAY_MS);
  await expect(focusedAction(movarPage)).toHaveCount(1);

  await movarPage.keyboard.press('Shift+Tab');
  await expect(link(movarPage, 'en')).toBeFocused();
  await movarPage.keyboard.press('Tab');
  await movarPage.keyboard.press('Tab');
  await expect(movarPage.locator('#after')).toBeFocused();
  await expect(movarPage.locator('[data-movar-tooltip][data-state="open"]')).toHaveCount(0);

  // Nothing of Movar's follows the page's own last stop.
  await movarPage.keyboard.press('Tab');
  await expect(movarPage.locator('[data-movar-tooltip] .action:focus')).toHaveCount(0);
});

test('Enter on the action restores the language and keeps the user in the picker', async ({
  movarContext,
  movarPage,
}) => {
  await openPicker(movarContext, movarPage);

  await link(movarPage, 'en').focus();
  await movarPage.keyboard.press('Tab');
  await movarPage.keyboard.press('Enter');
  await expect(link(movarPage, 'ru')).toBeVisible();
  await expect(link(movarPage, 'en')).toBeFocused();
});

test('a menu that closes when focus leaves it keeps every language in reach', async ({
  movarContext,
  movarPage,
}) => {
  await openPicker(movarContext, movarPage);
  await movarPage.addStyleTag({
    content:
      'nav .lang-switcher { visibility: hidden } nav:focus-within .lang-switcher { visibility: visible }',
  });
  await movarPage.evaluate(() => {
    const trigger = document.createElement('button');
    trigger.id = 'trigger';
    trigger.textContent = 'Мова';
    document.querySelector('nav')!.prepend(trigger);
  });

  await movarPage.locator('#trigger').focus();
  await movarPage.keyboard.press('Tab');
  await expect(link(movarPage, 'uk')).toBeFocused();
  await movarPage.keyboard.press('Tab');
  await expect(link(movarPage, 'en')).toBeFocused();
  await movarPage.keyboard.press('Tab');
  await expect(focusedAction(movarPage)).toHaveCount(1);
  // The menu has closed by now, and the anchor with it.
  await expect(link(movarPage, 'en')).toBeHidden();
  await movarPage.keyboard.press('Tab');
  await expect(movarPage.locator('#after')).toBeFocused();
});
