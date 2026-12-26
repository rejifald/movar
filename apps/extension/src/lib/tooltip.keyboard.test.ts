/**
 * Keyboard focus on the tooltip's action: when it holds the tooltip open, and
 * how Tab reaches it and leaves it.
 *
 * jsdom has no Tab key: a dispatched keydown moves nothing by itself. So these
 * assert what Movar does with the key and whether it leaves the browser's own
 * move in place (`defaultPrevented`). Where that move then lands is asserted in
 * Chromium by apps/e2e/src/offline/tooltip.behavior.spec.ts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { attachTooltip, HOVER_CLOSE_DELAY_MS, HOVER_OPEN_DELAY_MS } from './tooltip';
import type { TooltipAction, TooltipHandle } from './tooltip';
import { trustedClick } from '../test/trusted-click';

const LONG_AFTER_MS = 10 * (HOVER_OPEN_DELAY_MS + HOVER_CLOSE_DELAY_MS);
const SHOW: TooltipAction = { label: 'Show', onClick: () => {} };

function byId(id: string): HTMLElement {
  return document.querySelector<HTMLElement>(`#${id}`)!;
}

function attach(id: string, action: TooltipAction = SHOW): TooltipHandle {
  return attachTooltip(byId(id), { title: id, action });
}

function actionOf(handle: TooltipHandle): HTMLButtonElement {
  return handle.host.shadowRoot!.querySelector<HTMLButtonElement>('.action')!;
}

function isOpen(handle: TooltipHandle): boolean {
  return handle.host.dataset['state'] === 'open';
}

function hasFocus(handle: TooltipHandle): boolean {
  return handle.host.shadowRoot!.activeElement === actionOf(handle);
}

/** Press a key where focus is. Returns the event, to read `defaultPrevented`. */
function press(key: string, init: KeyboardEventInit = {}): KeyboardEvent {
  const focused = document.activeElement!;
  const event = new KeyboardEvent('keydown', {
    key,
    bubbles: true,
    cancelable: true,
    composed: true,
    ...init,
  });
  (focused.shadowRoot?.activeElement ?? focused).dispatchEvent(event);
  return event;
}

/** Focus the anchor, then Tab onto its tooltip's action. */
function tabOntoAction(id: string, handle: TooltipHandle): void {
  byId(id).focus();
  press('Tab');
  if (!hasFocus(handle)) throw new Error('Tab did not reach the action');
}

/** jsdom never matches `:focus-visible` after a scripted focus. A browser does
 *  when the focus came from the keyboard. */
function showFocusRing(handle: TooltipHandle): void {
  vi.spyOn(actionOf(handle), 'matches').mockImplementation((s) => s === ':focus-visible');
}

/** jsdom lays nothing out, so by default no element looks rendered. */
function renderEverything(): void {
  vi.spyOn(Element.prototype, 'getClientRects').mockReturnValue([{}] as unknown as DOMRectList);
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('attachTooltip — focus on the action', () => {
  it('keeps the action out of the page tab order', () => {
    document.body.innerHTML = '<a id="uk" href="#">UA</a>';
    expect(actionOf(attach('uk')).tabIndex).toBe(-1);
  });

  it('stays open while focus is on the action', () => {
    document.body.innerHTML = '<a id="uk" href="#">UA</a>';
    const handle = attach('uk');
    byId('uk').focus();
    actionOf(handle).focus();
    vi.advanceTimersByTime(LONG_AFTER_MS);
    expect(isOpen(handle)).toBe(true);
  });

  it('stays open when the pointer leaves while focus is on the action', () => {
    document.body.innerHTML = '<a id="uk" href="#">UA</a>';
    const handle = attach('uk');
    byId('uk').focus();
    actionOf(handle).focus();
    handle.host.dispatchEvent(new MouseEvent('mouseenter'));
    handle.host.dispatchEvent(new MouseEvent('mouseleave'));
    vi.advanceTimersByTime(LONG_AFTER_MS);
    expect(isOpen(handle)).toBe(true);
  });

  it('closes the full close-delay after focus leaves the action', () => {
    document.body.innerHTML = '<a id="uk" href="#">UA</a><button id="next">Next</button>';
    const handle = attach('uk');
    byId('uk').focus();
    actionOf(handle).focus();
    vi.advanceTimersByTime(LONG_AFTER_MS);
    byId('next').focus();
    vi.advanceTimersByTime(HOVER_CLOSE_DELAY_MS - 1);
    expect(isOpen(handle)).toBe(true);
    vi.advanceTimersByTime(1);
    expect(isOpen(handle)).toBe(false);
  });
});

describe('attachTooltip — Tab into the action', () => {
  it('moves from the open anchor to the action', () => {
    document.body.innerHTML = '<a id="uk" href="#">UA</a><button id="next">Next</button>';
    const handle = attach('uk');
    byId('uk').focus();
    expect(press('Tab').defaultPrevented).toBe(true);
    expect(hasFocus(handle)).toBe(true);
  });

  it.each([
    ['Shift+Tab', { shiftKey: true }],
    ['Ctrl+Tab', { ctrlKey: true }],
    ['Cmd+Tab', { metaKey: true }],
  ])('leaves %s to the browser', (_name, init) => {
    document.body.innerHTML = '<a id="uk" href="#">UA</a>';
    const handle = attach('uk');
    byId('uk').focus();
    expect(press('Tab', init).defaultPrevented).toBe(false);
    expect(hasFocus(handle)).toBe(false);
  });

  it('leaves Tab to the browser once Escape closed the tooltip', () => {
    document.body.innerHTML = '<a id="uk" href="#">UA</a>';
    const handle = attach('uk');
    byId('uk').focus();
    press('Escape');
    expect(press('Tab').defaultPrevented).toBe(false);
    expect(hasFocus(handle)).toBe(false);
  });

  it('leaves Tab to a site that already handled it', () => {
    document.body.innerHTML = '<a id="uk" href="#">UA</a>';
    const handle = attach('uk');
    byId('uk').addEventListener('keydown', (e) => {
      e.preventDefault();
    });
    byId('uk').focus();
    press('Tab');
    expect(hasFocus(handle)).toBe(false);
  });

  it('leaves Tab to the browser when the page pulls focus back', () => {
    // A focus trap around a modal picker. Claiming the key here would pin the
    // user to the anchor for good.
    document.body.innerHTML = '<a id="uk" href="#">UA</a>';
    const handle = attach('uk');
    byId('uk').focus();
    const trap = (e: FocusEvent): void => {
      if (e.target === handle.host) byId('uk').focus();
    };
    document.addEventListener('focusin', trap);
    const event = press('Tab');
    document.removeEventListener('focusin', trap);
    expect(event.defaultPrevented).toBe(false);
  });

  it('goes in from the last of neighbouring anchors only', () => {
    renderEverything();
    document.body.innerHTML =
      '<a id="uk" href="#">UA</a><a id="en" href="#">EN</a><button id="next">Next</button>';
    const uk = attach('uk');
    const en = attach('en');

    byId('uk').focus();
    expect(press('Tab').defaultPrevented).toBe(false);
    expect(hasFocus(uk)).toBe(false);

    byId('en').focus();
    expect(press('Tab').defaultPrevented).toBe(true);
    expect(hasFocus(en)).toBe(true);
  });

  it('does not wait for a neighbouring anchor Tab cannot stop on', () => {
    renderEverything();
    document.body.innerHTML =
      '<a id="uk" href="#">UA</a><a id="en" href="#" style="visibility: hidden">EN</a>';
    const uk = attach('uk');
    attach('en');
    byId('uk').focus();
    press('Tab');
    expect(hasFocus(uk)).toBe(true);
  });
});

describe('attachTooltip — Tab out of the action', () => {
  it('Shift+Tab goes back to the anchor and keeps the tooltip open', () => {
    document.body.innerHTML = '<a id="uk" href="#">UA</a>';
    const handle = attach('uk');
    tabOntoAction('uk', handle);
    expect(press('Tab', { shiftKey: true }).defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(byId('uk'));
    vi.advanceTimersByTime(LONG_AFTER_MS);
    expect(isOpen(handle)).toBe(true);
  });

  it('Tab hands the browser the anchor to go on from', () => {
    document.body.innerHTML = '<a id="uk" href="#">UA</a><button id="next">Next</button>';
    tabOntoAction('uk', attach('uk'));
    expect(press('Tab').defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(byId('uk'));
  });

  // A menu that closes when focus leaves it takes the anchor with it.
  it('Tab steps past an anchor the site has removed', () => {
    document.body.innerHTML = '<a id="uk" href="#">UA</a><button id="next">Next</button>';
    tabOntoAction('uk', attach('uk'));
    byId('uk').remove();
    expect(press('Tab').defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(byId('next'));
  });

  it('Shift+Tab goes back from where a removed anchor stood', () => {
    document.body.innerHTML = '<a id="uk" href="#">UA</a><button id="next">Next</button>';
    tabOntoAction('uk', attach('uk'));
    byId('uk').remove();
    // From `next` the browser's own Shift+Tab lands before the removed anchor.
    expect(press('Tab', { shiftKey: true }).defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(byId('next'));
  });
});

describe('attachTooltip — focus when the tooltip goes away', () => {
  it('close() from the action returns focus to the anchor and stays closed', () => {
    document.body.innerHTML = '<a id="uk" href="#">UA</a>';
    const handle = attach('uk', {
      label: 'OK',
      onClick: (ctx) => {
        ctx.close();
      },
    });
    tabOntoAction('uk', handle);
    trustedClick(actionOf(handle));
    vi.advanceTimersByTime(LONG_AFTER_MS);
    expect(document.activeElement).toBe(byId('uk'));
    expect(isOpen(handle)).toBe(false);
  });

  it('detach() from the action returns keyboard focus to the anchor', () => {
    document.body.innerHTML = '<a id="uk" href="#">UA</a>';
    const handle = attach('uk', {
      label: 'Show',
      onClick: (ctx) => {
        ctx.detach();
      },
    });
    tabOntoAction('uk', handle);
    showFocusRing(handle);
    trustedClick(actionOf(handle));
    expect(document.activeElement).toBe(byId('uk'));
  });

  it('detach() from a mouse press leaves the anchor alone', () => {
    document.body.innerHTML = '<a id="uk" href="#">UA</a>';
    const handle = attach('uk');
    byId('uk').focus();
    actionOf(handle).focus();
    const focusSpy = vi.spyOn(byId('uk'), 'focus');
    handle.detach();
    expect(focusSpy).not.toHaveBeenCalled();
  });

  it('Escape never leaves focus on the closed action, even with the anchor gone', () => {
    document.body.innerHTML = '<a id="uk" href="#">UA</a>';
    const handle = attach('uk');
    tabOntoAction('uk', handle);
    byId('uk').remove();
    press('Escape');
    expect(isOpen(handle)).toBe(false);
    expect(hasFocus(handle)).toBe(false);
  });
});

describe('attachTooltip — listeners', () => {
  it('detach() removes every listener it added outside its own host', () => {
    document.body.innerHTML = '<a id="uk" href="#">UA</a><button id="next">Next</button>';
    const targets: EventTarget[] = [byId('uk'), document, globalThis];
    const added = targets.map((target) => vi.spyOn(target, 'addEventListener'));
    const removed = targets.map((target) => vi.spyOn(target, 'removeEventListener'));

    const PASSES = 3;
    for (let pass = 0; pass < PASSES; pass += 1) {
      const handle = attach('uk');
      tabOntoAction('uk', handle);
      handle.detach();
    }

    const typesOf = (spy: (typeof added)[number]): string[] =>
      spy.mock.calls.map(([type]) => type).toSorted();
    expect(added.map((spy) => typesOf(spy))).toEqual(removed.map((spy) => typesOf(spy)));
    expect(added.every((spy) => spy.mock.calls.length > 0)).toBe(true);
    // Nor a close timer. Advancing by 0 runs jsdom's own selection-change timers.
    vi.advanceTimersByTime(0);
    expect(vi.getTimerCount()).toBe(0);
  });
});
