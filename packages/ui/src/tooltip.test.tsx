import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import type { Ref } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Tooltip } from './tooltip';
import type { TooltipProps } from './tooltip';

/** jsdom has no ResizeObserver; this one never fires on its own. */
class SilentResizeObserver {
  observe(): void {}
  disconnect(): void {}
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('ResizeObserver', SilentResizeObserver);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function renderTooltip(props: Partial<TooltipProps> = {}) {
  return render(
    <Tooltip body="Hidden because it is in Russian" {...props}>
      <button type="button">Why?</button>
    </Tooltip>,
  );
}

const anchor = (): HTMLElement => screen.getByRole('button', { name: 'Why?' });
const tooltip = (): HTMLElement | null => screen.queryByRole('tooltip');
const wait = (milliseconds: number): void => {
  act(() => {
    vi.advanceTimersByTime(milliseconds);
  });
};
const focusAnchor = (): void => {
  act(() => {
    anchor().focus();
  });
};

const SHOW_IT = { label: 'Show it', onClick: () => {} };
const focusAction = (): void => {
  act(() => {
    screen.getByRole('button', { name: 'Show it' }).focus();
  });
};

const stubHover = (hasHover: boolean): void => {
  vi.stubGlobal('matchMedia', () => ({ matches: !hasHover }));
};

/** Every element measures as a 40 x 20 box whose top edge is `top()`. */
const measureAt = (top: () => number): void => {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
    () => ({ left: 100, top: top(), bottom: top() + 20, width: 40, height: 20 }) as DOMRect,
  );
};

describe('Tooltip hover', () => {
  it('opens only after a 200 ms dwell', () => {
    renderTooltip();

    fireEvent.mouseEnter(anchor());
    wait(199);
    expect(tooltip()).toBeNull();
    wait(1);

    expect(tooltip()?.textContent).toContain('Hidden because it is in Russian');
  });

  it('never opens when the pointer leaves before the dwell ends', () => {
    renderTooltip();

    fireEvent.mouseEnter(anchor());
    fireEvent.mouseLeave(anchor());
    wait(500);

    expect(tooltip()).toBeNull();
  });

  it('closes 150 ms after the pointer leaves', () => {
    renderTooltip();
    focusAnchor();

    fireEvent.mouseLeave(anchor());
    wait(149);
    expect(tooltip()).not.toBeNull();
    wait(1);

    expect(tooltip()).toBeNull();
  });

  it('stays open while the pointer is over the surface, then closes', () => {
    renderTooltip();
    focusAnchor();

    fireEvent.mouseLeave(anchor());
    fireEvent.mouseEnter(screen.getByRole('tooltip'));
    wait(500);
    expect(tooltip()).not.toBeNull();
    fireEvent.mouseLeave(screen.getByRole('tooltip'));
    wait(150);

    expect(tooltip()).toBeNull();
  });

  // Pressing the surface takes focus off the anchor, or off the action.
  it.each([
    ['anchor', focusAnchor],
    ['action', focusAction],
  ])('stays open under the pointer when a press blurs the %s', (_name, focusFirst) => {
    renderTooltip({ action: SHOW_IT });
    focusAnchor();
    focusFirst();
    fireEvent.mouseEnter(screen.getByRole('tooltip'));

    act(() => {
      (document.activeElement as HTMLElement).blur();
    });
    wait(500);
    expect(tooltip()).not.toBeNull();
    fireEvent.mouseLeave(screen.getByRole('tooltip'));
    wait(150);

    expect(tooltip()).toBeNull();
  });

  it('closes after blur again once Escape closed it under the pointer', () => {
    renderTooltip();
    focusAnchor();
    fireEvent.mouseEnter(screen.getByRole('tooltip'));
    fireEvent.keyDown(anchor(), { key: 'Escape' });
    act(() => {
      anchor().blur();
    });
    focusAnchor();
    expect(tooltip()).not.toBeNull();

    act(() => {
      anchor().blur();
    });
    wait(150);

    expect(tooltip()).toBeNull();
  });
});

describe('Tooltip keyboard', () => {
  it('opens at once on focus and describes the anchor', () => {
    renderTooltip();

    focusAnchor();

    expect(anchor().getAttribute('aria-describedby')).toBe(screen.getByRole('tooltip').id);
  });

  it('closes after blur', () => {
    renderTooltip();
    focusAnchor();

    act(() => {
      anchor().blur();
    });
    wait(150);

    expect(tooltip()).toBeNull();
    expect(anchor().getAttribute('aria-describedby')).toBeNull();
  });

  it('closes on Escape from the anchor without reaching enclosing handlers', () => {
    const outer = vi.fn();
    render(
      <div onKeyDown={outer}>
        <Tooltip body="Help">
          <button type="button">Why?</button>
        </Tooltip>
      </div>,
    );
    focusAnchor();

    fireEvent.keyDown(anchor(), { key: 'Escape' });

    expect(tooltip()).toBeNull();
    expect(outer).not.toHaveBeenCalled();
  });

  it('stays open on other keys', () => {
    renderTooltip();
    focusAnchor();

    fireEvent.keyDown(anchor(), { key: 'a' });
    fireEvent.keyDown(document.body, { key: 'a' });

    expect(tooltip()).not.toBeNull();
  });

  it('asks a controlled owner to close on Escape pressed elsewhere and focuses the anchor', () => {
    const onOpenChange = vi.fn();
    renderTooltip({ open: true, onOpenChange });

    fireEvent.keyDown(document.body, { key: 'Escape' });

    expect(onOpenChange).toHaveBeenLastCalledWith(false);
    expect(document.activeElement).toBe(anchor());
  });

  it('stays closed when Escape dismisses it while focus is elsewhere', () => {
    render(<input aria-label="Search" />);
    renderTooltip();
    act(() => {
      screen.getByRole('textbox').focus();
    });
    fireEvent.mouseEnter(anchor());
    wait(200);
    expect(tooltip()).not.toBeNull();

    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Escape' });
    wait(500);

    expect(tooltip()).toBeNull();
  });

  it('stays closed when Escape dismisses it from its action, and focuses the anchor', () => {
    renderTooltip({ action: SHOW_IT });
    focusAnchor();
    focusAction();

    fireEvent.keyDown(screen.getByRole('button', { name: 'Show it' }), { key: 'Escape' });
    wait(500);

    expect(tooltip()).toBeNull();
    expect(document.activeElement).toBe(anchor());
  });

  it('stays open while focus is on its action, then closes', () => {
    renderTooltip({ action: SHOW_IT });
    focusAnchor();

    focusAction();
    wait(500);
    expect(tooltip()).not.toBeNull();
    act(() => {
      screen.getByRole('button', { name: 'Show it' }).blur();
    });
    wait(150);

    expect(tooltip()).toBeNull();
  });
});

describe('Tooltip tap', () => {
  it('toggles on tap on a touch device', () => {
    stubHover(false);
    renderTooltip();

    fireEvent.click(anchor());
    expect(tooltip()).not.toBeNull();
    fireEvent.click(anchor());

    expect(tooltip()).toBeNull();
  });

  it('ignores clicks on a hover-capable device', () => {
    stubHover(true);
    renderTooltip();

    fireEvent.click(anchor());

    expect(tooltip()).toBeNull();
  });
});

describe('Tooltip anchor', () => {
  it("keeps the anchor's own handlers", () => {
    const handlers = {
      onMouseEnter: vi.fn(),
      onMouseLeave: vi.fn(),
      onFocus: vi.fn(),
      onBlur: vi.fn(),
      onKeyDown: vi.fn(),
      onClick: vi.fn(),
    };
    render(
      <Tooltip body="Help">
        <button type="button" {...handlers}>
          Why?
        </button>
      </Tooltip>,
    );

    fireEvent.mouseEnter(anchor());
    fireEvent.mouseLeave(anchor());
    fireEvent.focus(anchor());
    fireEvent.blur(anchor());
    fireEvent.keyDown(anchor(), { key: 'a' });
    fireEvent.click(anchor());

    for (const handler of Object.values(handlers)) expect(handler).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['', (id: string) => id],
    ['hint', (id: string) => `hint ${id}`],
  ])('adds its id to an aria-describedby of "%s"', (existing, expected) => {
    render(
      <Tooltip body="Help">
        <button type="button" aria-describedby={existing}>
          Why?
        </button>
      </Tooltip>,
    );

    focusAnchor();

    expect(anchor().getAttribute('aria-describedby')).toBe(
      expected(screen.getByRole('tooltip').id),
    );
  });

  const renderWithRef = (ref: Ref<HTMLButtonElement>) =>
    render(
      <Tooltip body="Help">
        <button type="button" ref={ref}>
          Why?
        </button>
      </Tooltip>,
    );

  it("fills the anchor's own ref object", () => {
    const ref = createRef<HTMLButtonElement>();

    const { unmount } = renderWithRef(ref);
    expect(ref.current).toBe(anchor());
    unmount();

    expect(ref.current).toBeNull();
  });

  it("calls the anchor's own ref callback on mount and unmount, not on open", () => {
    const ref = vi.fn();

    const { unmount } = renderWithRef(ref);
    const element = anchor();
    focusAnchor();
    expect(ref.mock.calls).toEqual([[element]]);
    unmount();

    expect(ref.mock.calls).toEqual([[element], [null]]);
  });

  it("runs the cleanup the anchor's own ref callback returns", () => {
    const cleanup = vi.fn();
    const ref = vi.fn(() => cleanup);

    const { unmount } = renderWithRef(ref);
    expect(cleanup).not.toHaveBeenCalled();
    unmount();

    expect(cleanup).toHaveBeenCalledTimes(1);
    expect(ref).toHaveBeenCalledTimes(1);
  });

  it('rejects children that are not a single element', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});

    expect(() => render(<Tooltip>{'text' as never}</Tooltip>)).toThrow(/single React element/);
  });
});

describe('Tooltip controlled mode', () => {
  it('follows the open prop and only reports requested changes', () => {
    const onOpenChange = vi.fn();
    renderTooltip({ open: false, onOpenChange });

    focusAnchor();

    expect(onOpenChange).toHaveBeenCalledWith(true);
    expect(tooltip()).toBeNull();
  });
});

describe('Tooltip content', () => {
  it('shows the title and body and runs the action', () => {
    const onClick = vi.fn();
    renderTooltip({ open: true, title: 'Hidden', action: { label: 'Show it', onClick } });

    fireEvent.click(screen.getByRole('button', { name: 'Show it' }));

    expect(screen.getByRole('tooltip').textContent).toContain('Hidden');
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('renders nothing but the surface for an empty title and no body', () => {
    render(
      <Tooltip open title="">
        <button type="button">Why?</button>
      </Tooltip>,
    );

    expect(screen.getByRole('tooltip').textContent).toBe('');
  });

  it.each(['neutral', 'accent'] as const)('exposes the %s tone', (tone) => {
    renderTooltip({ open: true, tone });

    expect(screen.getByRole('tooltip').dataset['tone']).toBe(tone);
  });
});

describe('Tooltip position', () => {
  it('flips below an anchor at the top of the viewport', () => {
    measureAt(() => 0);

    renderTooltip({ open: true });

    const surface = screen.getByRole('tooltip');
    expect(surface.dataset['placement']).toBe('bottom');
    expect(surface.style.top).toBe('28px');
    expect(surface.style.visibility).toBe('visible');
  });

  it.each(['scroll', 'resize'])('repositions on %s', (type) => {
    let top = 300;
    measureAt(() => top);
    renderTooltip({ open: true });
    expect(screen.getByRole('tooltip').style.top).toBe('272px');

    top = 200;
    act(() => {
      globalThis.dispatchEvent(new Event(type));
    });

    expect(screen.getByRole('tooltip').style.top).toBe('172px');
  });
});
