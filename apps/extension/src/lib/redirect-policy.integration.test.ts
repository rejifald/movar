/**
 * The redirect loop policy, one case per row of the table in `loop-guard.ts`,
 * each over several page loads against the REAL sessionStorage-backed guard:
 * the first attempt, then what happens when the site sends the visitor back.
 * A page load is the test setting `loc.href`; only the guard's storage
 * survives between loads, as it does in a tab.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultSettings } from '@movar/settings';
import type { Picker } from '@movar/lang-pickers/types';
import type { SiteRule } from '../sites/types';
import { applyStrategy } from './strategy';
import {
  attemptLanguageSwitch,
  tryBlockedLocaleParam,
  tryHreflangRedirect,
  tryPickerRedirect,
  tryStrategySwitch,
} from './language-switch';
import type { LanguageSwitchDeps } from './language-switch';
import { clearAttempt, getAttemptedUrls, isAttemptedUrl, markAttempt } from './loop-guard';
import { RETRY_SETTLE_DELAY_MS, maybeScheduleEmptyResultsRetry } from './empty-results-retry';
import type { EmptyResultsRetryDeps } from './empty-results-retry';

const BLOCKED_PAGE = 'https://example.com/ru/';
const UKRAINIAN_PAGE = 'https://example.com/ua/';
const OTHER_PAGE = 'https://example.com/ru/other';

/** The tab's `location`. As in a browser, `replace` leaves `href` alone until
 *  the next load, so a mark written after navigating still names this page. */
const loc = {
  href: BLOCKED_PAGE,
  replace: vi.fn<(url: string) => void>(),
  reload: vi.fn(),
};

/** The ladder wired as the content script wires it, with `loc` as the URL. */
const deps: LanguageSwitchDeps = {
  isAttemptedUrl,
  markAttempt: (href = loc.href) => {
    markAttempt(href);
  },
  record: async () => {},
  applyStrategy,
  loopGuardCtx: {
    getUrl: () => new URL(loc.href),
    navigate: (url) => {
      loc.replace(url);
    },
    isAttemptedUrl,
  },
  declaredLanguage: () => null,
  location: loc,
  setSimulatedClick: () => {},
};

function publishAlternate(href: string): void {
  document.head.innerHTML = `<link rel="alternate" hreflang="uk" href="${href}">`;
}

function pickerOf(el: HTMLElement): Picker {
  return {
    container: document.createElement('div'),
    links: [{ el, language: 'uk' }],
    layout: 'inline',
  };
}

function linkTo(href: string): Picker {
  const anchor = document.createElement('a');
  anchor.href = href;
  return pickerOf(anchor);
}

beforeEach(() => {
  clearAttempt();
  loc.href = BLOCKED_PAGE;
  loc.replace.mockClear();
  loc.reload.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
  clearAttempt();
  document.head.innerHTML = '';
  document.body.innerHTML = '';
});

describe('redirect loop policy', () => {
  it('site rule: leaves a page once, remembers that page only', async () => {
    const rule: SiteRule = { match: 'example.com', strategy: { type: 'hreflang' } };
    publishAlternate(UKRAINIAN_PAGE);

    expect(await tryStrategySwitch(deps, rule, 'ru', ['uk'])).toBe(true);
    expect(loc.replace).toHaveBeenLastCalledWith(UKRAINIAN_PAGE);
    expect(getAttemptedUrls()).toEqual([BLOCKED_PAGE]);

    // Bounced back.
    loc.href = BLOCKED_PAGE;
    expect(await tryStrategySwitch(deps, rule, 'ru', ['uk'])).toBe(false);
    expect(loc.replace).toHaveBeenCalledTimes(1);

    // The target was not remembered, so another page may still go there.
    loc.href = OTHER_PAGE;
    expect(await tryStrategySwitch(deps, rule, 'ru', ['uk'])).toBe(true);
    expect(loc.replace).toHaveBeenCalledTimes(2);

    // An hreflang step also skips a target that is a page already left.
    loc.href = 'https://example.com/ru/third';
    publishAlternate(BLOCKED_PAGE);
    expect(await tryStrategySwitch(deps, rule, 'ru', ['uk'])).toBe(false);
  });

  it('site rule: a write that needs a reload is remembered before the reload, once', async () => {
    const rule: SiteRule = { match: 'example.com', strategy: { type: 'cookie', name: 'lang' } };
    const markedAtReload: string[][] = [];
    loc.reload.mockImplementation(() => {
      markedAtReload.push(getAttemptedUrls());
    });

    expect(await tryStrategySwitch(deps, rule, 'ru', ['uk'])).toBe(true);
    // The server ignored the cookie: the same page again, and no second reload.
    expect(await tryStrategySwitch(deps, rule, 'ru', ['uk'])).toBe(false);

    expect(markedAtReload).toEqual([[BLOCKED_PAGE]]);
  });

  it('site rule: a click that does not navigate remembers nothing', async () => {
    const rule: SiteRule = { match: 'example.com', strategy: { type: 'click', selector: '#lang' } };
    const clicked = vi.fn();
    document.body.innerHTML = '<button id="lang">UA</button>';
    document.querySelector('#lang')?.addEventListener('click', clicked);

    expect(await tryStrategySwitch(deps, rule, 'ru', ['uk'])).toBe(true);
    expect(getAttemptedUrls()).toEqual([]);

    // The same page again: nothing blocks a later switch.
    expect(await tryStrategySwitch(deps, rule, 'ru', ['uk'])).toBe(true);
    expect(clicked).toHaveBeenCalledTimes(2);
  });

  it('hreflang: blocked by this page and by the target, remembers this page', async () => {
    publishAlternate(UKRAINIAN_PAGE);

    expect(await tryHreflangRedirect(deps, 'ru', ['uk'])).toBe(true);
    expect(getAttemptedUrls()).toEqual([BLOCKED_PAGE]);

    // Bounced back: this page is blocked even for a target not tried yet.
    loc.href = BLOCKED_PAGE;
    publishAlternate('https://example.com/uk/');
    expect(await tryHreflangRedirect(deps, 'ru', ['uk'])).toBe(false);

    // A tried target is skipped from another page.
    loc.href = OTHER_PAGE;
    publishAlternate(BLOCKED_PAGE);
    expect(await tryHreflangRedirect(deps, 'ru', ['uk'])).toBe(false);
    expect(loc.replace).toHaveBeenCalledTimes(1);
  });

  it('locale parameter: blocked by the target only, remembers this page and the target', async () => {
    const from = 'https://example.com/search?hl=ru';
    const target = 'https://example.com/search?hl=uk';
    loc.href = from;

    expect(await tryBlockedLocaleParam(deps, defaultSettings, 'hl')).toBe(true);
    expect(loc.replace).toHaveBeenLastCalledWith(target);
    expect(getAttemptedUrls()).toEqual([from, target]);

    // The server bounces back: one wasted load, no second one.
    expect(await tryBlockedLocaleParam(deps, defaultSettings, 'hl')).toBe(false);
    expect(loc.replace).toHaveBeenCalledTimes(1);

    // A page already left, whose target is untried, is not blocked.
    loc.href = 'https://example.com/search?q=b&hl=ru';
    markAttempt(loc.href);
    expect(await tryBlockedLocaleParam(deps, defaultSettings, 'hl')).toBe(true);
  });

  it('picker link: blocked by the target only, remembers this page and the target', async () => {
    const pickers = [linkTo(UKRAINIAN_PAGE)];

    expect(await tryPickerRedirect(deps, pickers, 'ru', ['uk'])).toBe(true);
    expect(loc.replace).toHaveBeenLastCalledWith(UKRAINIAN_PAGE);
    expect(getAttemptedUrls()).toEqual([BLOCKED_PAGE, UKRAINIAN_PAGE]);

    // Bounced back.
    expect(await tryPickerRedirect(deps, pickers, 'ru', ['uk'])).toBe(false);
    expect(loc.replace).toHaveBeenCalledTimes(1);
  });

  it('picker link: rescues a site whose own hreflang bounces back, once', async () => {
    const broken = 'https://example.com/ua/ru/';
    const pickers = [linkTo(UKRAINIAN_PAGE)];
    publishAlternate(broken);
    const attempt = async () =>
      attemptLanguageSwitch(deps, defaultSettings, undefined, 'ru', 'uk', pickers);

    expect(await attempt()).toBe(true);
    expect(loc.replace).toHaveBeenLastCalledWith(broken);

    // The site 301s back: hreflang is blocked here, the picker link is not.
    expect(await attempt()).toBe(true);
    expect(loc.replace).toHaveBeenLastCalledWith(UKRAINIAN_PAGE);

    // A second bounce ends it.
    expect(await attempt()).toBe(false);
    expect(loc.replace).toHaveBeenCalledTimes(2);
  });

  it('picker button: blocked by this page, remembers this page', async () => {
    const button = document.createElement('button');
    const clicked = vi.fn();
    button.addEventListener('click', clicked);
    const pickers = [pickerOf(button)];

    expect(await tryPickerRedirect(deps, pickers, 'ru', ['uk'])).toBe(true);
    expect(getAttemptedUrls()).toEqual([BLOCKED_PAGE]);

    // The form post lands back on the same URL.
    expect(await tryPickerRedirect(deps, pickers, 'ru', ['uk'])).toBe(false);
    expect(clicked).toHaveBeenCalledTimes(1);
  });

  it('empty results: once per page, and the site rule does not add the filter back', async () => {
    vi.useFakeTimers();
    const filtered = 'https://example.com/search?q=a&lr=uk';
    const unfiltered = 'https://example.com/search?q=a';
    const rule: SiteRule = {
      match: 'example.com',
      enforce: true,
      strategy: { type: 'query', param: 'lr' },
    };
    const retry = { dropParam: 'lr', containerSelector: '#results', resultsSelector: '.hit' };
    const retryDeps: EmptyResultsRetryDeps = {
      location: loc,
      countMatches: (selector) => document.querySelectorAll(selector).length,
      whenSettled: (fn) => {
        fn();
      },
      isAttemptedUrl,
      markAttempt,
      record: async () => {},
      suspendRedirect: vi.fn().mockResolvedValue(vi.fn()),
      isActive: () => true,
      pending: { href: null },
    };
    document.body.innerHTML = '<div id="results"></div>';
    loc.href = filtered;

    maybeScheduleEmptyResultsRetry(retry, 'uk', retryDeps);
    await vi.advanceTimersByTimeAsync(RETRY_SETTLE_DELAY_MS);
    expect(loc.replace).toHaveBeenLastCalledWith(unfiltered);
    expect(getAttemptedUrls()).toEqual([filtered, unfiltered]);

    // The retried page: the rule would add the filter, the target mark stops it.
    loc.href = unfiltered;
    expect(await tryStrategySwitch(deps, rule, 'uk', ['uk'])).toBe(false);

    // Back on the filtered page: it is not retried again.
    loc.href = filtered;
    maybeScheduleEmptyResultsRetry(retry, 'uk', retryDeps);
    await vi.runAllTimersAsync();
    expect(loc.replace).toHaveBeenCalledTimes(1);
  });
});
