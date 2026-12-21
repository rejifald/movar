import { afterEach, describe, expect, it, vi } from 'vitest';

import { isTouchEnvironment } from './is-touch';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('isTouchEnvironment', () => {
  it('is false where matchMedia does not exist', () => {
    vi.stubGlobal('matchMedia', null);

    expect(isTouchEnvironment()).toBe(false);
  });

  it.each([true, false])('is %s when the (hover: none) query matches that', (matches) => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(hover: none)' && matches,
    }));

    expect(isTouchEnvironment()).toBe(matches);
  });
});
