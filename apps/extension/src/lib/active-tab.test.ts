import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MockInstance } from 'vitest';
import { fakeBrowser } from 'wxt/testing';
import { browser } from 'wxt/browser';
import { activeTabId, activeTabUrl, reloadActiveTab, webPageUrl } from './active-tab';

interface Tab {
  id?: number;
  url?: string;
}

// fakeBrowser types the tabs API with the callback overload; widen the spies to
// the promise-returning shape the code under test consumes.
function queryReturns(tabs: Tab[]): MockInstance<(...args: unknown[]) => Promise<Tab[]>> {
  const spy = vi.spyOn(browser.tabs, 'query') as unknown as MockInstance<
    (...args: unknown[]) => Promise<Tab[]>
  >;
  spy.mockResolvedValue(tabs);
  return spy;
}

function sendSpy(): MockInstance<(...args: unknown[]) => Promise<unknown>> {
  return vi.spyOn(browser.tabs, 'sendMessage');
}

/** The content script answers `movar:getHidden` with `summary`'s fields. */
function answers(summary: {
  url?: string;
}): MockInstance<(...args: unknown[]) => Promise<unknown>> {
  const spy = sendSpy();
  spy.mockResolvedValue(summary);
  return spy;
}

beforeEach(() => {
  fakeBrowser.reset();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('activeTabId', () => {
  it('queries the active tab of the current window and returns its id', async () => {
    const query = queryReturns([{ id: 12 }]);
    expect(await activeTabId()).toBe(12);
    expect(query).toHaveBeenCalledWith({ active: true, currentWindow: true });
  });

  it('is undefined when there is no active tab', async () => {
    queryReturns([]);
    expect(await activeTabId()).toBeUndefined();
  });
});

describe('activeTabUrl', () => {
  it.each(['https://example.com/a', 'http://example.com', 'HTTPS://EXAMPLE.COM'])(
    'returns an http(s) url: %s',
    async (url) => {
      queryReturns([{ id: 1, url }]);
      expect(await activeTabUrl()).toBe(url);
    },
  );

  it.each([
    'chrome://extensions',
    'about:blank',
    'file:///tmp/a.pdf',
    'chrome-extension://x/a.html',
  ])('returns null for a non-web url: %s', async (url) => {
    queryReturns([{ id: 1, url }]);
    expect(await activeTabUrl()).toBeNull();
  });

  it('returns null when there is no tab', async () => {
    queryReturns([]);
    expect(await activeTabUrl()).toBeNull();
  });

  describe('when the tab URL is unreadable (Chromium without the optional host grant)', () => {
    it('falls back to the page URL the content script reports', async () => {
      queryReturns([{ id: 4 }]);
      const send = answers({ url: 'https://example.com/page' });
      expect(await activeTabUrl()).toBe('https://example.com/page');
      expect(send).toHaveBeenCalledWith(4, { type: 'movar:getHidden' });
    });

    it('is null when the content script reports a non-web URL', async () => {
      queryReturns([{ id: 4 }]);
      answers({ url: 'file:///tmp/a.html' });
      expect(await activeTabUrl()).toBeNull();
    });

    it('is null when an older content script answers without a URL', async () => {
      queryReturns([{ id: 4 }]);
      answers({});
      expect(await activeTabUrl()).toBeNull();
    });

    it('is null when nothing answers', async () => {
      queryReturns([{ id: 4 }]);
      sendSpy().mockRejectedValue(new Error('no receiver'));
      expect(await activeTabUrl()).toBeNull();
    });

    it('is null when the tab has no id to message', async () => {
      queryReturns([{}]);
      const send = sendSpy();
      expect(await activeTabUrl()).toBeNull();
      expect(send).not.toHaveBeenCalled();
    });
  });

  it('never asks the content script when the tab URL is readable, even a non-web one', async () => {
    queryReturns([{ id: 4, url: 'chrome://newtab' }]);
    const send = answers({ url: 'https://example.com/page' });
    expect(await activeTabUrl()).toBeNull();
    expect(send).not.toHaveBeenCalled();
  });
});

describe('webPageUrl', () => {
  it.each([
    ['https://example.com/a', 'https://example.com/a'],
    ['http://example.com', 'http://example.com'],
    ['chrome://extensions', null],
    ['about:blank', null],
    [undefined, null],
    [null, null],
  ])('%s -> %s', (url, expected) => {
    expect(webPageUrl(url)).toBe(expected);
  });
});

describe('reloadActiveTab', () => {
  let close: MockInstance<() => void>;
  beforeEach(() => {
    close = vi.spyOn(globalThis, 'close').mockImplementation(() => {});
  });

  function reloadSpy(): MockInstance<(...args: unknown[]) => Promise<void>> {
    return vi.spyOn(browser.tabs, 'reload');
  }

  it('reloads the active tab, then closes the popup', async () => {
    queryReturns([{ id: 5 }]);
    const reload = reloadSpy().mockResolvedValue();

    await reloadActiveTab();

    expect(reload).toHaveBeenCalledWith(5);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('still closes the popup when the tab refuses to reload', async () => {
    queryReturns([{ id: 5 }]);
    reloadSpy().mockRejectedValue(new Error('cannot reload'));

    await expect(reloadActiveTab()).resolves.toBeUndefined();

    expect(close).toHaveBeenCalledTimes(1);
  });

  it('skips the reload but closes the popup when there is no active tab', async () => {
    queryReturns([]);
    const reload = reloadSpy().mockResolvedValue();

    await reloadActiveTab();

    expect(reload).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalledTimes(1);
  });
});
