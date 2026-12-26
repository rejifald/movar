/**
 * Onboarding layout at phone width. Firefox for Android opens this page in a
 * phone-width tab right after install, and it has overflowed at 320px before;
 * the visual suite pins 800px and cannot see that.
 *
 * The page shows all its steps at once, and this harness always resolves to the
 * Chromium flow with host access granted (see `fixtures/onboarding.ts`), so the
 * two UI languages are every variant it can reach. The flows phones really show,
 * Firefox's and Safari's, are fixed at build time and are not checked here (#701).
 */
import { expect, test } from '../fixtures/extension';
import { expectNoHorizontalScroll, PHONE_WIDTHS } from '../fixtures/horizontal-scroll';
import { openOnboarding } from '../fixtures/onboarding';

const LOCALES = [
  { name: 'en', priority: ['en', 'uk'], granted: 'Movar can read page content.' },
  { name: 'uk', priority: ['uk', 'en'], granted: 'Мовар може читати вміст сторінки.' },
] as const;

test.describe('extension onboarding — phone width', () => {
  for (const L of LOCALES) {
    test(`does not scroll sideways (${L.name})`, async ({
      movarContext,
      extensionId,
      setMovarSettings,
    }) => {
      await setMovarSettings({ priority: [...L.priority] });
      const page = await openOnboarding(movarContext, extensionId);
      // The last thing to render: the seeded locale and the permission line.
      await expect(page.getByText(L.granted)).toBeVisible();

      for (const width of PHONE_WIDTHS) {
        await page.setViewportSize({ width, height: 800 });
        await expectNoHorizontalScroll(page);
      }
      await page.close();
    });
  }
});
