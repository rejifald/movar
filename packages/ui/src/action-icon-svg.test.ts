import { describe, expect, it } from 'vitest';

import {
  ACTION_ICON_STATES,
  actionIconSvg,
  defaultActionIconSvg,
  wearsIdleHead,
} from './action-icon-svg';
import type { ActionIconState } from './action-icon-svg';

const COLOUR_HEAD =
  '<?xml version="1.0"?>\n<svg viewBox="0 0 10 10"><path id="colour-head"/></svg>\n';
const IDLE_HEAD = '<?xml version="1.0"?>\n<svg viewBox="0 0 10 10"><path id="idle-head"/></svg>\n';
const ART = { head: COLOUR_HEAD, headIdle: IDLE_HEAD };

const COLOUR_STATES: ActionIconState[] = ['active', 'blocking'];
const IDLE_STATES: ActionIconState[] = ['paused', 'off', 'exempt', 'attention'];

describe('actionIconSvg', () => {
  it.each(COLOUR_STATES)('%s returns the colour head unchanged', (state) => {
    expect(actionIconSvg(state, ART)).toBe(COLOUR_HEAD);
  });

  it.each(IDLE_STATES)('%s returns the idle head unchanged', (state) => {
    expect(actionIconSvg(state, ART)).toBe(IDLE_HEAD);
  });

  it('covers every state in the catalogue', () => {
    expect(ACTION_ICON_STATES.map(({ key }) => key).toSorted()).toEqual(
      [...COLOUR_STATES, ...IDLE_STATES].toSorted(),
    );
  });

  it('returns the colour head unchanged for the default', () => {
    expect(defaultActionIconSvg(ART)).toBe(COLOUR_HEAD);
  });
});

describe('wearsIdleHead', () => {
  it.each(IDLE_STATES)('%s wears the idle head', (state) => {
    expect(wearsIdleHead(state)).toBe(true);
  });

  it.each(COLOUR_STATES)('%s wears the colour head', (state) => {
    expect(wearsIdleHead(state)).toBe(false);
  });
});
