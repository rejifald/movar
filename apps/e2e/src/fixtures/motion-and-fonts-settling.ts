import type { BrowserContext, Page } from '@playwright/test';

/**
 * Emulates reduced motion, plus a colour scheme when one is given. Pass `undefined` to leave the
 * scheme at Playwright's default, which keeps the light path identical to the pre-dark-mode
 * behaviour. Must run before navigation so components that gate on the media query see it on mount.
 */
export async function emulateReducedMotion(
  page: Page,
  colorScheme?: 'light' | 'dark',
): Promise<void> {
  await page.emulateMedia(
    colorScheme === undefined
      ? { reducedMotion: 'reduce' }
      : { reducedMotion: 'reduce', colorScheme },
  );
}

/**
 * Kills motion and waits for fonts, so a snapshot never captures a transition or a fallback-font
 * frame. Run it after the app has mounted and every layout-affecting step is done.
 *
 * `emulateReducedMotion` covers components that gate on `prefers-reduced-motion`; the injected rule
 * covers those that use `transition-*` / `animate-*` unconditionally. Either alone leaves residual
 * motion. The UI face is Fixel (`@movar/fonts`) and the mono face is `@fontsource/ibm-plex-mono`;
 * before `document.fonts.ready` resolves the platform fallback renders, whose glyph metrics differ
 * between macOS and Linux.
 */
export async function settleMotionAndFonts(page: Page): Promise<void> {
  await page.addStyleTag({
    content: `
      *, *::before, *::after {
        animation-duration: 0s !important;
        animation-delay: 0s !important;
        transition-duration: 0s !important;
        transition-delay: 0s !important;
        caret-color: transparent !important;
      }
    `,
  });
  await page.evaluate(async () => document.fonts.ready);
}

/**
 * Opens an extension page that needs no setup between navigation and mount: pins the viewport,
 * emulates reduced motion, navigates, waits for the app to mount, then settles motion and fonts,
 * in that order.
 */
export async function openSettledPage(
  context: BrowserContext,
  target: {
    url: string;
    viewport: { width: number; height: number };
    colorScheme?: 'light' | 'dark' | undefined;
    /** Present once the React tree has mounted. */
    mountSelector: string;
  },
): Promise<Page> {
  const page = await context.newPage();
  await page.setViewportSize({ ...target.viewport });
  await emulateReducedMotion(page, target.colorScheme === 'dark' ? 'dark' : undefined);
  await page.goto(target.url);
  await page.waitForSelector(target.mountSelector, { state: 'attached' });
  await settleMotionAndFonts(page);
  return page;
}
