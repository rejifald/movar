import type { JSX } from 'react';
import { TriangleAlert } from 'lucide-react';
import { BRAND_NAME } from '@movar/brand';
import { iconSize } from '@movar/theme';
import { BrandLockup, Button, cn, Text } from '@movar/ui';
import { messagesEn, messagesUk } from '@movar/i18n';
// Pure literal module (no imports of its own) — safe for this crash backstop.
import { POPUP_WIDTH_CLASS } from './popup-shell';

/** Crash copy and the name's spelling, picked from `document.documentElement.lang` WITHOUT the i18n
 *  context. This renders when the primary crash card — which needs an
 *  I18nProvider — has itself thrown, so it must call into nothing. Mirrors
 *  app-shell's `pickFallbackCopy`; falls back to English when lang isn't `uk`. */
function crashCopy(): { t: typeof messagesEn.errorBoundary; brandName: string } {
  const lang = document.documentElement.lang.toLowerCase();
  return lang.startsWith('uk')
    ? { t: messagesUk.errorBoundary, brandName: BRAND_NAME.uk }
    : { t: messagesEn.errorBoundary, brandName: BRAND_NAME.en };
}

/**
 * The popup's ultimate crash backstop, rendered by {@link PopupCrashFallback}'s
 * inner ErrorBoundary if the primary crash card (a crashed StatusHeader) throws
 * too. It reproduces that card's LOOK — brand bar + a muted warning badge + hero
 * + full-width reload — but using ONLY dependency-free primitives: no
 * StatusHeader, no I18nProvider, no settings read. The markup deliberately
 * mirrors `StatusHeader`'s crash hero so the two crash surfaces read identically;
 * kept in sync by hand (the crash screen is stable, and coupling this to the
 * i18n-dependent StatusHeader is exactly what it exists to avoid).
 *
 * `role="alert"` matches the minimal panel it replaces, so assistive tech still
 * announces the crash.
 */
export function SafeCrashCard(): JSX.Element {
  const { t: copy, brandName } = crashCopy();

  return (
    <div
      role="alert"
      className={cn(
        'bg-surface text-ink-strong text-ui-md max-w-full font-sans',
        POPUP_WIDTH_CLASS,
      )}
    >
      {/* Brand bar — mirrors StatusHeader's. */}
      <header className="border-border flex items-center gap-3 border-b px-5 py-4">
        <BrandLockup size={20} name={brandName} />
      </header>

      {/* Hero — mirrors StatusHeader's muted HeroBody: badge + title + subtitle,
          then a full-width reload button. */}
      <section className="border-border border-b px-5 py-5">
        <div className="flex items-center gap-3">
          <div className="bg-surface-3 text-ink-soft flex size-8 flex-shrink-0 items-center justify-center rounded-full">
            {/* Mirrors StatusHeader's badge: `md` (16) fills the 32px circle at
                the 1:2 ratio the badge was designed at. Keep the two in step. */}
            <TriangleAlert size={iconSize.md} strokeWidth={2.5} aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <Text as="div" variant="title" tone="strong">
              {copy.title}
            </Text>
            <Text as="div" variant="body" tone="soft" className="mt-1">
              {copy.description}
            </Text>
          </div>
        </div>

        <div className="mt-4">
          <Button
            variant="secondary"
            size="sm"
            fullWidth
            onClick={() => {
              location.reload();
            }}
          >
            {copy.reload}
          </Button>
        </div>
      </section>
    </div>
  );
}
