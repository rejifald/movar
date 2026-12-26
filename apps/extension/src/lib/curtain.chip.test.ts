import { describe, expect, it, vi } from 'vitest';
import { attachCurtain } from './curtain';
import type { ActionContext, CurtainOptions } from './curtain';
import { setBody, getHost, getShadow } from './dom.test-utils';
import { trustedClick } from '../test/trusted-click';

// Global setup in test-setup.ts clears body/head/lang before each test and
// invokes detachAllCurtains in afterEach when a [data-movar-curtain] host
// remains — see apps/extension/src/lib/test-setup.ts.

describe('attachCurtain — chip skin', () => {
  it('renders icon + label inside a button when actions are provided', () => {
    setBody('<div id="parent"><span id="t">orig</span></div>');
    const target = document.querySelector<HTMLElement>('#t')!;

    attachCurtain(target, {
      mode: 'replace',
      skin: 'chip',
      icon: '⚑',
      title: 'Українська',
      description: 'Мовар — Українська. Click to show.',
      actions: [{ label: 'Show', onClick: () => {} }],
    });

    const host = getHost()!;
    expect(host.dataset['skin']).toBe('chip');
    const shadow = getShadow(host);
    const chip = shadow.querySelector<HTMLButtonElement>('button.chip')!;
    expect(chip).not.toBeNull();
    expect(chip.tagName).toBe('BUTTON');
    expect(chip.type).toBe('button');
    expect(shadow.querySelector('.chip__icon')?.textContent).toBe('⚑');
    expect(shadow.querySelector('.chip__label')?.textContent).toBe('Українська');
    // Pill-skin nodes don't exist for a chip.
    expect(shadow.querySelector('.pill')).toBeNull();
  });

  it('omits the icon node when icon is not provided', () => {
    setBody('<div id="parent"><span id="t">orig</span></div>');
    const target = document.querySelector<HTMLElement>('#t')!;

    attachCurtain(target, {
      mode: 'replace',
      skin: 'chip',
      title: 'EN',
      description: 'desc',
      actions: [{ label: 'Show', onClick: () => {} }],
    });

    const shadow = getShadow(getHost()!);
    expect(shadow.querySelector('.chip__icon')).toBeNull();
    expect(shadow.querySelector('.chip__label')?.textContent).toBe('EN');
  });

  it('omits the label node when title is empty (sigil-only)', () => {
    // Sigil-only is the zero-survivor degradation — the chip stays an icon,
    // the aria-label still carries the explanation.
    setBody('<div id="parent"><span id="t">orig</span></div>');
    const target = document.querySelector<HTMLElement>('#t')!;

    attachCurtain(target, {
      mode: 'replace',
      skin: 'chip',
      icon: '⚑',
      title: '',
      description: 'Movar hid this picker.',
      actions: [{ label: 'Show', onClick: () => {} }],
    });

    const shadow = getShadow(getHost()!);
    expect(shadow.querySelector('.chip__label')).toBeNull();
    expect(shadow.querySelector('.chip__icon')).not.toBeNull();
    expect(shadow.querySelector('.chip')?.getAttribute('aria-label')).toBe(
      'Movar hid this picker.',
    );
  });

  it('clicking the chip invokes the first action with a detach-capable context', () => {
    setBody('<div id="parent"><span id="t">orig</span></div>');
    const target = document.querySelector<HTMLElement>('#t')!;

    const onClick = vi.fn((ctx: ActionContext) => {
      ctx.detach();
    });
    attachCurtain(target, {
      mode: 'replace',
      skin: 'chip',
      icon: '⚑',
      title: 'EN',
      description: 'desc',
      actions: [{ label: 'Show', onClick }],
    });

    const chip = getShadow(getHost()!).querySelector<HTMLButtonElement>('button.chip')!;
    trustedClick(chip);

    expect(onClick).toHaveBeenCalledTimes(1);
    expect(document.querySelector('[data-movar-curtain]')).toBeNull();
  });

  it('degrades to a non-interactive <span> when no actions are provided', () => {
    // A chip without restore behaviour is a marker, not a button. Render
    // semantically rather than ship a button that does nothing.
    setBody('<div id="parent"><span id="t">orig</span></div>');
    const target = document.querySelector<HTMLElement>('#t')!;

    attachCurtain(target, {
      mode: 'replace',
      skin: 'chip',
      icon: '⚑',
      title: 'EN',
      description: 'marker',
      actions: [],
    });

    const shadow = getShadow(getHost()!);
    expect(shadow.querySelector('button.chip')).toBeNull();
    expect(shadow.querySelector('span.chip')).not.toBeNull();
  });

  it('stops click propagation so site delegates do not fire', () => {
    setBody('<div id="parent"><span id="t">x</span></div>');
    const target = document.querySelector<HTMLElement>('#t')!;
    const parent = document.querySelector<HTMLElement>('#parent')!;
    const parentHandler = vi.fn();
    parent.addEventListener('click', parentHandler);

    attachCurtain(target, {
      mode: 'replace',
      skin: 'chip',
      icon: '⚑',
      title: 'EN',
      description: 'desc',
      actions: [{ label: 'Show', onClick: vi.fn() }],
    });
    const chip = getShadow(getHost()!).querySelector<HTMLButtonElement>('button.chip')!;
    trustedClick(chip);

    expect(parentHandler).not.toHaveBeenCalled();
  });

  it('mirrors the description as the host `title` attribute for sighted hover', () => {
    // Native browser tooltip on the host node, not buried inside the
    // shadow root — keeps discoverability at hover-delay friction level.
    setBody('<div id="parent"><span id="t">x</span></div>');
    const target = document.querySelector<HTMLElement>('#t')!;

    attachCurtain(target, {
      mode: 'replace',
      skin: 'chip',
      icon: '⚑',
      title: 'EN',
      description: 'Hover explanation',
      actions: [{ label: 'Show', onClick: () => {} }],
    });

    expect(getHost()!.title).toBe('Hover explanation');
  });

  it('falls back to title for the host title when no description is provided', () => {
    setBody('<div id="parent"><span id="t">x</span></div>');
    const target = document.querySelector<HTMLElement>('#t')!;

    attachCurtain(target, {
      mode: 'replace',
      skin: 'chip',
      icon: '⚑',
      title: 'EN',
      actions: [{ label: 'Show', onClick: () => {} }],
    });

    expect(getHost()!.title).toBe('EN');
  });

  it('respects an explicit ariaLabel override on the chip', () => {
    setBody('<div id="parent"><span id="t">x</span></div>');
    const target = document.querySelector<HTMLElement>('#t')!;

    attachCurtain(target, {
      mode: 'replace',
      skin: 'chip',
      icon: '⚑',
      title: 'EN',
      description: 'desc',
      ariaLabel: 'screen reader copy',
      actions: [{ label: 'Show', onClick: () => {} }],
    });

    expect(getShadow(getHost()!).querySelector('.chip')?.getAttribute('aria-label')).toBe(
      'screen reader copy',
    );
  });
});

/** Base chip options, rebuilt per call — `actions` must stay a mutable array. */
function chipOpts(): Pick<CurtainOptions, 'skin' | 'icon' | 'title' | 'actions'> {
  return {
    skin: 'chip',
    icon: '⚑',
    title: 'Movar: hidden',
    actions: [{ label: 'Show', onClick: () => {} }],
  };
}

describe('chip skin — block replace', () => {
  it('marks the host so the full-width CSS applies', () => {
    setBody('<div id="parent"><span id="t">x</span></div>');
    attachCurtain(document.querySelector<HTMLElement>('#t')!, {
      mode: 'replace',
      block: true,
      ...chipOpts(),
    });
    expect(getHost()!.dataset['block']).toBe('true');
  });

  it('stays content-sized by default — a header strip must not get a band', () => {
    // The picker-CONTAINER chip sits in a line of other items; a full-width
    // band there would blow the strip apart. Opt-in, never inferred.
    setBody('<div id="parent"><span id="t">x</span></div>');
    attachCurtain(document.querySelector<HTMLElement>('#t')!, { mode: 'replace', ...chipOpts() });
    expect(getHost()!.dataset['block']).toBeUndefined();
  });

  it('ignores block in cover mode, where the host already fills the target', () => {
    setBody('<div id="parent"><div id="t">x</div></div>');
    attachCurtain(document.querySelector<HTMLElement>('#t')!, {
      mode: 'cover',
      block: true,
      ...chipOpts(),
    });
    expect(getHost()!.dataset['block']).toBeUndefined();
  });
});
