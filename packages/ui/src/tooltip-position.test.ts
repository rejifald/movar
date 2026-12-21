import { afterEach, describe, expect, it, vi } from 'vitest';

import { computeTooltipPosition } from './tooltip-position';
import type { ComputeTooltipPositionOptions } from './tooltip-position';

afterEach(() => {
  vi.unstubAllGlobals();
});

function rect(left: number, top: number, width: number, height: number): DOMRectReadOnly {
  return { left, top, width, height, bottom: top + height } as DOMRectReadOnly;
}

const VIEWPORT = { width: 400, height: 300 };
const SURFACE = rect(0, 0, 100, 50);

function place(overrides: Partial<ComputeTooltipPositionOptions> = {}) {
  return computeTooltipPosition({
    anchor: rect(180, 140, 40, 20),
    tooltip: SURFACE,
    preferred: 'top',
    viewport: VIEWPORT,
    ...overrides,
  });
}

describe('computeTooltipPosition', () => {
  it('centres above the anchor with an 8 px gap', () => {
    expect(place()).toEqual({ top: 82, left: 150, arrowLeft: 50, placement: 'top' });
  });

  it('sits below the anchor when bottom is preferred', () => {
    expect(place({ preferred: 'bottom' })).toMatchObject({ top: 168, placement: 'bottom' });
  });

  it.each([
    ['top', 'bottom', 0],
    ['bottom', 'top', 280],
  ] as const)('flips %s to %s when that side has no room', (preferred, expected, anchorTop) => {
    const result = place({ preferred, anchor: rect(180, anchorTop, 40, 20) });

    expect(result.placement).toBe(expected);
  });

  it.each(['top', 'bottom'] as const)('keeps %s when neither side fits', (preferred) => {
    const result = place({
      preferred,
      viewport: { width: 400, height: 60 },
      anchor: rect(0, 20, 40, 20),
    });

    expect(result.placement).toBe(preferred);
  });

  it.each([
    ['left', 0, 8, 12],
    ['right', 360, 292, 88],
  ])('clamps at the %s edge with the arrow on the anchor', (_edge, anchorLeft, left, arrow) => {
    const result = place({ anchor: rect(anchorLeft, 140, 40, 20) });

    expect(result).toMatchObject({ left, arrowLeft: arrow });
  });

  it('honours a custom offset and viewport padding', () => {
    const result = place({ anchor: rect(0, 140, 40, 20), offset: 20, viewportPadding: 30 });

    expect(result).toMatchObject({ top: 70, left: 30 });
  });

  it('reads the window size when no viewport is given', () => {
    vi.stubGlobal('innerWidth', 250);
    vi.stubGlobal('innerHeight', 300);

    const result = computeTooltipPosition({
      anchor: rect(200, 140, 40, 20),
      tooltip: SURFACE,
      preferred: 'top',
    });

    expect(result.left).toBe(142);
  });
});
