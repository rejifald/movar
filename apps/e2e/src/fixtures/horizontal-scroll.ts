/**
 * The phone-width layout assertion, shared by the offline and marketing suites.
 */
import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';

const NARROWEST_PHONE_PX = 320;
const COMMON_PHONE_PX = 375;
/** The narrowest phones still in use, and the common iPhone width. */
export const PHONE_WIDTHS = [NARROWEST_PHONE_PX, COMMON_PHONE_PX] as const;

/**
 * Fails when the page at its current viewport scrolls sideways.
 *
 * An `overflow-x` other than `visible` on `<main>` or one of its ancestors
 * would absorb a too-wide child before it reached the page's `scrollWidth`, so
 * that is asserted too: otherwise the measure can pass while content is cut off.
 */
export async function expectNoHorizontalScroll(page: Page): Promise<void> {
  const layout = await page.evaluate(async () => {
    await document.fonts.ready;
    const root = document.scrollingElement ?? document.documentElement;

    const clippingAncestors: string[] = [];
    for (let el = document.querySelector('main'); el !== null; el = el.parentElement) {
      if (getComputedStyle(el).overflowX !== 'visible') {
        clippingAncestors.push(`${el.tagName} ${el.className}`);
      }
    }

    return {
      scrollWidth: root.scrollWidth,
      clientWidth: root.clientWidth,
      clippingAncestors,
      // Named in the failure message; empty on a passing page.
      pastTheEdge: [...document.body.querySelectorAll('*')]
        // Rounded, so a sub-pixel edge is not named.
        .filter((el) => Math.round(el.getBoundingClientRect().right) > root.clientWidth)
        .map((el) => `${el.tagName} ${el.getAttribute('class') ?? ''}`),
    };
  });

  expect(layout.clippingAncestors).toEqual([]);
  expect(
    layout.scrollWidth,
    `scrolls sideways at ${String(layout.clientWidth)}px; past the edge: ${layout.pastTheEdge.join(', ')}`,
  ).toBe(layout.clientWidth);
}
