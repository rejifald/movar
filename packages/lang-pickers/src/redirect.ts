import type { LanguageCode } from '@movar/lang-detect';
import { isSameSiteUrl } from './same-site';
import type { Picker, PickedRedirect, RedirectTarget } from './types';

/**
 * Attributes and roles that mark an element as a *disclosure control* — its job
 * is to REVEAL the picker, not to choose a language. Bootstrap's
 * `data-toggle="dropdown"` (3/4) and `data-bs-toggle` (5), plus the ARIA
 * disclosure and combobox patterns, cover the shapes seen in the wild.
 *
 * This matters most on a page that is ALREADY serving the preferred language,
 * because a collapsed switcher labels its toggle with the language you are
 * currently in (`<button class="dropdown-toggle">УКР</button>`). That toggle is
 * then the first — often only — entry matching the top of the priority list, so
 * a naive match hands it back as the redirect target and activating it merely
 * pops the menu open in the visitor's face. Nothing clicked on such a page
 * before `trySatisfyLanguageGate` existed, which is why it surfaced with it.
 */
const DISCLOSURE_SELECTOR = [
  '[aria-haspopup]:not([aria-haspopup="false"])',
  '[aria-expanded]',
  '[data-toggle~="dropdown"]',
  '[data-bs-toggle~="dropdown"]',
  '[role="combobox"]',
].join(',');

function isDisclosureControl(el: Element): boolean {
  return el.matches(DISCLOSURE_SELECTOR);
}

/** The element to activate for one classified entry, or null when the entry
 *  offers no way to switch INTO its language — a bare "you are here" marker, a
 *  wrapper with nothing interactive inside, or a control that only opens the
 *  menu (see {@link DISCLOSURE_SELECTOR}). */
function activatableTarget(el: HTMLElement): RedirectTarget | null {
  const clickable =
    el instanceof HTMLAnchorElement || el instanceof HTMLButtonElement
      ? el
      : // Wrapper element (e.g. <li data-lang>) — look inside for an anchor or button.
        el.querySelector<HTMLAnchorElement | HTMLButtonElement>('a[href], button');
  if (clickable === null) return null;
  return isDisclosureControl(clickable) ? null : clickable;
}

/** Where a submit button sends its form; null for a button that submits nothing
 *  or only runs a `javascript:` action. A form without an action submits to the
 *  page itself, whatever `<base>` says.
 *  Read from the attributes: a field named `action` shadows `form.action`. */
function submitUrl(button: HTMLButtonElement, currentUrl: string): string | null {
  if (button.type !== 'submit' || button.form === null) return null;
  const action = button.getAttribute('formaction') ?? button.form.getAttribute('action') ?? '';
  if (action === '') return currentUrl;
  const base = button.ownerDocument.querySelector('base[href]') ? button.baseURI : currentUrl;
  try {
    const url = new URL(action, base);
    return url.protocol === 'javascript:' ? null : url.href;
  } catch {
    return ''; // unparseable: on no site at all
  }
}

/** False for an anchor or a form button that leads to another site, or to a scheme that is not a
 *  page at all. A switcher entry selects a language of the site it is on.
 *
 *  An anchor without a usable `href`, and a `javascript:` one, stay: those are
 *  button-like entries whose click handler does the switching. Whether an `href`
 *  may be NAVIGATED to is the caller's own, stricter check. */
function staysOnSite(target: RedirectTarget, currentUrl: string): boolean {
  if (!(target instanceof HTMLAnchorElement)) {
    const url = submitUrl(target, currentUrl);
    return url === null || isSameSiteUrl(url, currentUrl);
  }
  if (['http:', 'https:'].includes(target.protocol)) return isSameSiteUrl(target.href, currentUrl);
  return target.protocol === 'javascript:' || target.protocol === ':' || target.protocol === '';
}

/** Returns the clickable element for the highest-priority language the picker
 *  actually has a *usable* entry for, paired with that matched language — `lang`
 *  here, NOT `priority[0]`, since an earlier priority language may have no link
 *  at all. Callers must record the returned `language`, not the priority list's
 *  head (issue #299). Entries that lead to another site are ignored, as if the
 *  picker did not have them. */
export function pickRedirectTarget(
  pickers: Picker[],
  priority: LanguageCode[],
  currentUrl: string = location.href,
): PickedRedirect | null {
  const all = pickers
    .flatMap((p) => p.links)
    .map((link) => ({ language: link.language, target: activatableTarget(link.el) }))
    .filter(({ target }) => target === null || staysOnSite(target, currentUrl));
  for (const lang of priority) {
    const matches = all.filter((l) => l.language === lang);
    // Language absent from every picker — try the next preference down.
    if (matches.length === 0) continue;
    for (const { target } of matches) {
      if (target) return { target, language: lang };
    }
    // The page OFFERS this language but nothing here switches INTO it: every
    // entry is an inert marker or a menu opener, which is exactly what a picker
    // looks like when the page is already serving that language. Stop instead
    // of falling through — activating a lower-priority language would DOWNGRADE
    // a page that is already at the best one on offer (uk → en on an
    // already-Ukrainian page).
    return null;
  }
  return null;
}
