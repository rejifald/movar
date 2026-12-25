import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing';
import { browser } from 'wxt/browser';

import { forgetHeard, recallHeard, rememberHeard } from './heard-summary';
import type { HiddenSummary } from './messaging';

const TAB = 7;
const PAGE = 'https://example.com/x';
const KEY = `movar:heard:${TAB}`;

function makeHidden(over: Partial<HiddenSummary> = {}): HiddenSummary {
  return {
    languages: [],
    containers: 0,
    feedCurtained: 0,
    feedHidden: 0,
    pageLang: null,
    userOverride: false,
    switchSuppressed: false,
    ...over,
  };
}

function stubVersion(version: string): void {
  vi.spyOn(browser.runtime, 'getManifest').mockReturnValue({ version } as never);
}

beforeEach(() => {
  fakeBrowser.reset();
  vi.restoreAllMocks();
  stubVersion('1.0.0');
});

describe('recallHeard', () => {
  it('returns what the page in the tab last reported', async () => {
    const summary = makeHidden({ feedCurtained: 3 });
    await rememberHeard(TAB, summary, PAGE);

    expect(await recallHeard(TAB, PAGE)).toEqual(summary);
  });

  it('returns the later of two reports', async () => {
    await rememberHeard(TAB, makeHidden({ feedCurtained: 3 }), PAGE);
    await rememberHeard(TAB, makeHidden({ feedCurtained: 0 }), PAGE);

    expect(await recallHeard(TAB, PAGE)).toEqual(makeHidden());
  });

  it('returns null for a tab that never reported', async () => {
    expect(await recallHeard(TAB, PAGE)).toBeNull();
  });

  it('keeps tabs apart', async () => {
    await rememberHeard(TAB, makeHidden(), PAGE);

    expect(await recallHeard(TAB + 1, PAGE)).toBeNull();
  });

  it('applies to another page of the same origin', async () => {
    await rememberHeard(TAB, makeHidden(), PAGE);

    expect(await recallHeard(TAB, 'https://example.com/other?q=1#top')).toEqual(makeHidden());
  });

  it.each([
    ['another site', 'https://other.example/x'],
    ['another scheme of the same host', 'http://example.com/x'],
    ['a subdomain', 'https://docs.example.com/x'],
  ])('returns null and drops the record once the tab is on %s', async (_name, url) => {
    await rememberHeard(TAB, makeHidden(), PAGE);

    expect(await recallHeard(TAB, url)).toBeNull();
    expect(await recallHeard(TAB, PAGE)).toBeNull();
  });

  it.each([
    ['undefined', undefined],
    ['null', null],
    ['a browser page', 'safari-web-extension://abc/popup.html'],
  ])('returns null and keeps the record when the address is %s', async (_name, url) => {
    await rememberHeard(TAB, makeHidden(), PAGE);

    expect(await recallHeard(TAB, url)).toBeNull();
    expect(await recallHeard(TAB, PAGE)).toEqual(makeHidden());
  });

  it('returns null for a record another Movar version stored', async () => {
    await rememberHeard(TAB, makeHidden(), PAGE);
    stubVersion('1.0.1');

    expect(await recallHeard(TAB, PAGE)).toBeNull();
  });

  it('returns null for a stored value of the wrong shape', async () => {
    await browser.storage.session.set({ [KEY]: { origin: 'https://example.com' } });

    expect(await recallHeard(TAB, PAGE)).toBeNull();
  });

  it('returns null when session storage cannot be read', async () => {
    await rememberHeard(TAB, makeHidden(), PAGE);
    vi.spyOn(browser.storage.session, 'get').mockRejectedValue(new Error('no session storage'));

    expect(await recallHeard(TAB, PAGE)).toBeNull();
  });
});

describe('rememberHeard', () => {
  it('takes the origin from the address the page reports, over the tab address', async () => {
    await rememberHeard(TAB, makeHidden({ url: 'https://example.com/reported' }), null);

    expect(await recallHeard(TAB, PAGE)).toEqual(
      makeHidden({ url: 'https://example.com/reported' }),
    );
  });

  it('keeps nothing, and drops an older record, when no address is known', async () => {
    await rememberHeard(TAB, makeHidden(), PAGE);

    await rememberHeard(TAB, makeHidden({ feedCurtained: 1 }), null);

    expect(await recallHeard(TAB, PAGE)).toBeNull();
  });

  it('does not write an unchanged report again', async () => {
    await rememberHeard(TAB, makeHidden(), PAGE);
    const set = vi.spyOn(browser.storage.session, 'set');

    await rememberHeard(TAB, makeHidden(), PAGE);

    expect(set).not.toHaveBeenCalled();
  });

  it('writes a report that changed', async () => {
    await rememberHeard(TAB, makeHidden(), PAGE);
    const set = vi.spyOn(browser.storage.session, 'set');

    await rememberHeard(TAB, makeHidden({ feedHidden: 2 }), PAGE);

    expect(set).toHaveBeenCalledOnce();
  });

  it('does not throw when session storage refuses the write', async () => {
    vi.spyOn(browser.storage.session, 'set').mockRejectedValue(new Error('no session storage'));

    await expect(rememberHeard(TAB, makeHidden(), PAGE)).resolves.toBeUndefined();
  });

  it('still works where the manifest cannot be read', async () => {
    vi.spyOn(browser.runtime, 'getManifest').mockImplementation(() => {
      throw new Error('not available');
    });
    await rememberHeard(TAB, makeHidden(), PAGE);

    expect(await recallHeard(TAB, PAGE)).toEqual(makeHidden());
  });
});

describe('forgetHeard', () => {
  it('drops the record of the tab and leaves other tabs alone', async () => {
    await rememberHeard(TAB, makeHidden(), PAGE);
    await rememberHeard(TAB + 1, makeHidden(), PAGE);

    await forgetHeard(TAB);

    expect(await recallHeard(TAB, PAGE)).toBeNull();
    expect(await recallHeard(TAB + 1, PAGE)).toEqual(makeHidden());
  });

  it('does not throw when session storage refuses', async () => {
    vi.spyOn(browser.storage.session, 'remove').mockRejectedValue(new Error('no session storage'));

    await expect(forgetHeard(TAB)).resolves.toBeUndefined();
  });
});
