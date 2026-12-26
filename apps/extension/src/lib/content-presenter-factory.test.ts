import { afterEach, describe, expect, it, vi } from 'vitest';
import { setContentLocale } from './i18n/content';
import { createContentPresenterAdapter } from './content-presenter-factory';
import { getHost, getShadow, setBody } from './dom.test-utils';
import { trustedClick } from '../test/trusted-click';

const RealDisplayNames = Intl.DisplayNames;

function buttonNamed(root: ParentNode, label: string): HTMLButtonElement {
  const button = [...root.querySelectorAll<HTMLButtonElement>('button')].find(
    (candidate) => candidate.textContent === label,
  );
  if (!button) throw new Error(`button not found: ${label}`);
  return button;
}

function setDisplayNames(value: typeof Intl.DisplayNames): void {
  Object.defineProperty(Intl, 'DisplayNames', {
    configurable: true,
    writable: true,
    value,
  });
}

afterEach(() => {
  setDisplayNames(RealDisplayNames);
});

describe('createContentPresenterAdapter', () => {
  it('attaches a localized content curtain and wires both actions', () => {
    setContentLocale('en');
    setBody('<article id="card">Новина</article>');
    const presenter = createContentPresenterAdapter({ getColorScheme: () => 'dark' });
    const reveal = vi.fn();
    const hideAll = vi.fn();

    presenter.attachContentCurtain({
      target: document.querySelector<HTMLElement>('#card')!,
      language: 'ru',
      reveal,
      hideAll,
    });

    const shadow = getShadow(getHost()!);
    expect(shadow.textContent).toContain('Russian');
    expect(shadow.host.getAttribute('data-movar-color-scheme')).toBe('dark');

    // "Show" is the PRIMARY action, "Hide all" the secondary (ghost). The pill's
    // responsive collapse sheds the ghost first and keeps the primary, so this
    // is what keeps a reveal control reachable as the target narrows — guard it
    // so the reveal action can't silently regress to a ghost and vanish with it.
    const showButton = buttonNamed(shadow, 'Show');
    expect(showButton.className).toContain('pill__action--primary');
    expect(buttonNamed(shadow, 'Hide all').className).toContain('pill__action--ghost');

    trustedClick(showButton);
    expect(reveal).toHaveBeenCalledOnce();
    expect(getHost()).toBeNull();

    presenter.attachContentCurtain({
      target: document.querySelector<HTMLElement>('#card')!,
      language: 'ru',
      reveal,
      hideAll,
    });
    trustedClick(buttonNamed(getShadow(getHost()!), 'Hide all'));
    expect(hideAll).toHaveBeenCalledOnce();
  });

  it('stands a chip in the hidden row, and restores the picker after the chip is down', () => {
    setContentLocale('en');
    setBody('<ul><li id="row">Русский</li></ul>');
    const presenter = createContentPresenterAdapter({ getColorScheme: () => 'light' });
    const calls: string[] = [];

    presenter.attachPickerEntryCurtain({
      entry: document.querySelector<HTMLElement>('#row')!,
      language: 'ru',
      slotHeight: 0,
      restore: () => calls.push('restore'),
      onDetach: () => calls.push('detach'),
    });

    const host = getHost()!;
    expect(host.dataset['mode']).toBe('replace');
    expect(host.title).toContain('русский');
    trustedClick(getShadow(host).querySelector('button')!);
    expect(calls).toEqual(['detach', 'restore']);
  });

  it('attaches a survivor tooltip and wires restore', () => {
    setContentLocale('en');
    setBody('<a id="anchor" href="#">English</a>');
    const presenter = createContentPresenterAdapter({ getColorScheme: () => 'dark' });
    const restore = vi.fn();

    presenter.attachPickerSurvivorTooltip({
      anchor: document.querySelector<HTMLAnchorElement>('#anchor')!,
      hiddenLanguages: ['ru', 'be'],
      restore,
    });

    const host = document.querySelector<HTMLElement>('[data-movar-tooltip]')!;
    expect(host.getAttribute('data-movar-color-scheme')).toBe('dark');
    const shadow = getShadow(host);
    expect(shadow.textContent).toContain('русский');
    expect(shadow.textContent).toContain('беларуская');

    trustedClick(buttonNamed(shadow, 'Show hidden options'));
    expect(restore).toHaveBeenCalledOnce();

    presenter.detachAllTooltips();
    expect(document.querySelector('[data-movar-tooltip]')).toBeNull();
  });

  it('falls back to the language code when Intl has no display name', () => {
    setDisplayNames(function MissingDisplayNames() {
      return { of: () => {} };
    } as unknown as typeof Intl.DisplayNames);
    setContentLocale('en');
    setBody('<a id="anchor" href="#">English</a>');
    const presenter = createContentPresenterAdapter({ getColorScheme: () => 'light' });

    presenter.attachPickerSurvivorTooltip({
      anchor: document.querySelector<HTMLAnchorElement>('#anchor')!,
      hiddenLanguages: ['ru'],
      restore: () => {},
    });

    const host = document.querySelector<HTMLElement>('[data-movar-tooltip]')!;
    expect(getShadow(host).textContent).toContain('ru');
  });

  it('falls back to the language code when Intl.DisplayNames throws', () => {
    setDisplayNames(function ThrowingDisplayNames() {
      throw new Error('display names unavailable');
    } as unknown as typeof Intl.DisplayNames);
    setContentLocale('en');
    setBody('<a id="anchor" href="#">English</a>');
    const presenter = createContentPresenterAdapter({ getColorScheme: () => 'light' });

    presenter.attachPickerSurvivorTooltip({
      anchor: document.querySelector<HTMLAnchorElement>('#anchor')!,
      hiddenLanguages: ['ru'],
      restore: () => {},
    });

    expect(
      getShadow(document.querySelector<HTMLElement>('[data-movar-tooltip]')!).textContent,
    ).toContain('ru');
  });
});
