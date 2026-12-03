import { useI18n } from '@movar/i18n';
import { Button, Text } from '@movar/ui';

export interface SiteAccessPromptActions {
  /** Request host access to every site. */
  onGrantAll: () => void;
  /** Request host access to this page's origin only. */
  onGrantSite: () => void;
  /** Stop offering the prompt on this site. */
  onDecline: () => void;
}

interface SiteAccessPromptProps {
  /** The buttons' handlers; undefined renders nothing (the popup decides when
   *  to offer the prompt in `resolvePopupView`). */
  actions: SiteAccessPromptActions | undefined;
}

/**
 * Offers the optional host grant on a page Movar already works on. Chromium runs
 * the `<all_urls>` content script without that grant, so switching and hiding
 * work, but the language rules that act before a page loads don't apply
 * (docs/site-access-without-grant.md). Shown only where the browser can raise
 * its own prompt; the decision to show it lives in `resolvePopupView`.
 */
export function SiteAccessPrompt({ actions }: Readonly<SiteAccessPromptProps>) {
  const { t } = useI18n();
  if (actions == null) return null;
  const { onGrantAll, onGrantSite, onDecline } = actions;
  const copy = t.siteAccessPrompt;

  return (
    <section aria-labelledby="site-access-prompt-title" className="px-5 py-4">
      <Text as="h5" id="site-access-prompt-title" variant="eyebrow" tone="faint" className="mb-2">
        {copy.title}
      </Text>
      <p className="text-ink-soft text-ui-base mb-3">{copy.detail}</p>
      <div className="flex gap-2">
        <Button size="sm" onClick={onGrantAll} className="flex-1">
          {copy.allSites}
        </Button>
        <Button variant="secondary" size="sm" onClick={onGrantSite} className="flex-1">
          {copy.thisSite}
        </Button>
        <Button variant="secondary" size="sm" onClick={onDecline} className="flex-1">
          {copy.deny}
        </Button>
      </div>
    </section>
  );
}
