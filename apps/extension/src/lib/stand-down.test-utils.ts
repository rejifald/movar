import { defaultSettings } from '@movar/settings';
import type { MovarSettings } from '@movar/settings';
import type { StandDownState } from './stand-down';

/** A stored state in which Movar stands down nowhere, plus what a test adds. */
export function standDownState(
  settings: Partial<MovarSettings> = {},
  rest: Partial<Omit<StandDownState, 'settings'>> = {},
): StandDownState {
  return {
    settings: { ...defaultSettings, ...settings },
    pause: { paused: false, until: null, indefinite: false },
    snoozed: [],
    untilUpdate: [],
    ...rest,
  };
}

/** Paused everywhere until someone resumes it. */
export const PAUSED: Pick<StandDownState, 'pause'> = {
  pause: { paused: true, until: null, indefinite: true },
};
