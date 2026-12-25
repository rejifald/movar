import { colorDark, colorLight } from '@movar/theme';
import { describe, expect, it } from 'vitest';

import { ACTION_ICON_STATES, actionIconSvg, defaultActionIconSvg } from './action-icon-svg';
import type { ActionIconState } from './action-icon-svg';

const HEAD_SHAPES = '<path id="head"/>';
const HEAD = `<?xml version="1.0"?>\n<svg id="root" viewBox="-3 17 182 182">${HEAD_SHAPES}</svg>\n`;
const ART = { head: HEAD };

const PLAIN_STATES: ActionIconState[] = ['active', 'blocking', 'off', 'exempt', 'attention'];
const SIGNED_STATES: ActionIconState[] = ['paused'];

describe('actionIconSvg', () => {
  it.each(PLAIN_STATES)('%s returns the head unchanged', (state) => {
    expect(actionIconSvg(state, ART)).toBe(HEAD);
  });

  it('covers every state in the catalogue', () => {
    expect(ACTION_ICON_STATES.map(({ key }) => key).toSorted()).toEqual(
      [...PLAIN_STATES, ...SIGNED_STATES].toSorted(),
    );
  });

  it('returns the head unchanged for the default', () => {
    expect(defaultActionIconSvg(ART)).toBe(HEAD);
  });
});

describe('the paused picture', () => {
  const paused = actionIconSvg('paused', ART);
  const rootEnd = HEAD.lastIndexOf('</svg>');

  it('passes the head on untouched, and closes the root after the sign', () => {
    expect(paused.startsWith(HEAD.slice(0, rootEnd))).toBe(true);
    expect(paused.endsWith(HEAD.slice(rootEnd))).toBe(true);
  });

  it('adds one thing, after the last shape of the head', () => {
    const added = paused.slice(rootEnd, paused.length - HEAD.slice(rootEnd).length);

    expect(added.startsWith('<svg ')).toBe(true);
    expect(added.endsWith('</svg>')).toBe(true);
    expect(added.match(/<svg\b/g)).toHaveLength(1);
  });

  it('lays the sign over the whole view box of the head', () => {
    expect(paused).toContain('<svg x="-3" y="17" width="182" height="182" viewBox="0 0 32 32">');
  });

  // A keyline, the chip, and two bars, in the theme's brand colours. The module
  // holds them as literals, so this is what keeps them from drifting.
  it.each([
    ['light', colorLight],
    ['dark', colorDark],
  ] as const)('draws the sign in the brand colours of the %s theme', (_theme, colours) => {
    const fills = [...paused.matchAll(/<rect\b[^>]*\bfill="([^"]+)"/g)].map((match) => match[1]);

    expect(fills).toEqual([
      colours['brand-linen'],
      colours['brand-umber'],
      colours['brand-white'],
      colours['brand-white'],
    ]);
  });

  it('keeps the sign in the lower left, clear of the eye and the beak', () => {
    const rects = [...paused.matchAll(/<rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)"/g)].map(
      ([, x, y, width]) => ({ right: Number(x) + Number(width), top: Number(y) }),
    );

    // On the 32-unit grid the eye starts near x 15 and the beak near x 19.
    expect(Math.max(...rects.map(({ right }) => right))).toBeLessThanOrEqual(14);
    expect(Math.min(...rects.map(({ top }) => top))).toBeGreaterThanOrEqual(18);
  });

  it('reads the root view box, not a nested one', () => {
    const nestedFirst = '<svg id="root"><svg viewBox="0 0 1 1"/></svg>';

    expect(() => actionIconSvg('paused', { head: nestedFirst })).toThrow(/viewBox/);
  });

  it('refuses a head it cannot lay the sign over', () => {
    expect(() => actionIconSvg('paused', { head: '<svg viewBox="0 0 10 10">' })).toThrow(/viewBox/);
  });
});
