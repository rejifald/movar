/**
 * The redirect layer as `applyOnce` wires it: tier-7 detection, the session
 * choice and loop-guard escapes, the blocked-locale rewrite, the declared-
 * language interlock and the side effects the switch ladder reaches for. The
 * ladder's own decisions are unit-tested in language-switch.test.ts; these pin
 * the runtime's bindings to page state.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing';
import { browser } from 'wxt/browser';
import { defaultSettings } from '@movar/settings';
import type { MovarSettings } from '@movar/settings';
import type { CorrectionEvent } from '@movar/events';
import { RETRY_SETTLE_DELAY_MS } from './empty-results-retry';
import { getAttemptedUrls, markAttempt } from './loop-guard';
import { getPickerChoice, recordPickerChoice } from './session-choice';
import { getCorrectionEvents } from './events';
import { readStandDown } from './stand-down';
import {
  correctionSink,
  fakeConcealModule,
  installFakeChunks,
} from '../entrypoints/__tests__/content.test-utils';
import {
  recordBackgroundMessages,
  stubLocation,
  stubMutationObserver,
  useContentRuntime,
} from './content-runtime.test-utils';

const pageText = vi.hoisted(() => ({ sample: vi.fn(() => '') }));
vi.mock('./page-text', () => ({ sampleVisibleText: pageText.sample }));
vi.mock('./capability-loader', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  provisionCapabilities: vi.fn(),
}));

const h = useContentRuntime();

const ukFirst: MovarSettings = {
  ...defaultSettings,
  priority: ['uk'],
  blocked: ['ru'],
  contentModification: false,
};

/** jsdom can't dispatch a trusted click, so this forwards every click to the
 *  runtime's capture handler the way its trusted-only listener would. */
function forward(e: MouseEvent): void {
  h.runtime.handlePickerClickCapture(e);
}

function installConceal(
  corrections: { fromLang: 'ru'; toLang: 'uk' }[] = [],
): ReturnType<typeof fakeConcealModule> {
  const mod = fakeConcealModule();
  mod.applyContentModification.mockResolvedValue(corrections);
  installFakeChunks({ 'features/conceal.js': mod });
  return mod;
}

describe('tier-7 text detection', () => {
  it('falls back to the background engine when the page declares nothing, and stamps it on corrections', async () => {
    pageText.sample.mockReturnValue('Текст сторінки без жодних мовних позначок');
    recordBackgroundMessages((msg) => {
      if (msg.type === 'movar:detectText')
        return { language: 'ru', confidence: 0.9, engine: 'franc' };
      return correctionSink(msg);
    });
    installConceal([{ fromLang: 'ru', toLang: 'uk' }]);

    await h.runtime.applyOnce({ ...ukFirst, contentModification: true });

    expect(h.runtime.getHiddenSummary().pageLang).toBe('ru');
    const events = await getCorrectionEvents();
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject<Partial<CorrectionEvent>>({
      mechanism: 'dom',
      detectionEngine: 'franc',
    });
  });

  it('leaves the page language unknown when no engine recognises the sample', async () => {
    pageText.sample.mockReturnValue('12345 67890');
    const background = recordBackgroundMessages(() => null);

    expect(await h.runtime.applyOnce(ukFirst)).toBe(false);

    expect(background.types).toContain('movar:detectText');
    expect(h.runtime.getHiddenSummary().pageLang).toBeNull();
  });
});

describe('session picker choice', () => {
  it('stands down entirely when the page serves the language the visitor picked this session', async () => {
    // They clicked the site's own "Русский" earlier: switching back would undo
    // their click and filtering the picker would hide the entry they used.
    document.documentElement.lang = 'ru';
    const conceal = installConceal();
    recordPickerChoice(location.hostname, 'ru');

    expect(await h.runtime.applyOnce({ ...ukFirst, contentModification: true })).toBe(false);

    expect(conceal.applyContentModification).not.toHaveBeenCalled();
    expect(h.runtime.getHiddenSummary().switchSuppressed).toBe(true);
  });

  it('still runs the content pass on that page when the visitor picked nothing', async () => {
    document.documentElement.lang = 'ru';
    const conceal = installConceal();

    await h.runtime.applyOnce({ ...ukFirst, contentModification: true });

    expect(conceal.applyContentModification).toHaveBeenCalledOnce();
  });
});

describe('captcha interstitial (#251)', () => {
  // An entry URL (no hl/lr yet): only the enforce rewrite can correct it, and
  // the loop guard holds it as redirected-from from before the captcha.
  const preCaptcha = 'https://www.google.com/search?q=test';

  it('drops the loop guard while the visitor is on the interstitial', async () => {
    markAttempt(preCaptcha);
    stubLocation(`https://www.google.com/sorry/index?continue=${encodeURIComponent(preCaptcha)}`);

    await h.runtime.applyOnce(ukFirst);

    expect(getAttemptedUrls()).not.toContain(preCaptcha);
  });

  it('re-applies the enforce rewrite on the SERP the captcha returns to', async () => {
    // Without the referrer signal the pre-captcha URL reads as a redirect
    // bounce and the SERP stays in the blocked language.
    markAttempt(preCaptcha);
    const loc = stubLocation(preCaptcha);
    vi.spyOn(document, 'referrer', 'get').mockReturnValue('https://www.google.com/sorry/index');

    expect(await h.runtime.applyOnce(ukFirst)).toBe(true);

    expect(loc.replace).toHaveBeenCalledOnce();
    expect(new URL(loc.href).searchParams.get('hl')).toBe('uk');
  });

  it('keeps the guard (no rewrite) when the SERP was not reached through the captcha', async () => {
    markAttempt(preCaptcha);
    const loc = stubLocation(preCaptcha);

    expect(await h.runtime.applyOnce(ukFirst)).toBe(false);

    expect(loc.replace).not.toHaveBeenCalled();
  });
});

describe('blocked locale in the URL', () => {
  it('rewrites an explicit ?hl=ru to the top preference and skips the content pass', async () => {
    browser.runtime.onMessage.addListener(correctionSink as never);
    const loc = stubLocation('https://classroom.google.com/u/1/h?hl=ru');
    const conceal = installConceal();

    expect(await h.runtime.applyOnce({ ...ukFirst, contentModification: true })).toBe(true);

    expect(loc.replace).toHaveBeenCalledWith('https://classroom.google.com/u/1/h?hl=uk');
    expect(conceal.applyContentModification).not.toHaveBeenCalled();
    expect(await getCorrectionEvents()).toEqual([
      expect.objectContaining({ mechanism: 'redirect', fromLang: 'ru', toLang: 'uk' }),
    ]);
  });
});

describe('switch side effects', () => {
  it('reloads the page after a cookie-only switch so the server serves the new language', async () => {
    // electrica-shop's rule sets a `lang` cookie, then follows hreflang; with no
    // hreflang on the page only the cookie lands, which needs a reload to count.
    const loc = stubLocation('https://electrica-shop.com.ua/catalog');
    document.documentElement.lang = 'ru';

    expect(await h.runtime.applyOnce(ukFirst)).toBe(true);

    expect(loc.reload).toHaveBeenCalledOnce();
    expect(loc.replace).not.toHaveBeenCalled();
  });

  it('does not navigate off a page that declares the target language on a picker’s say-so', async () => {
    // The picker's bare "you are here" entry reads Russian, but the page itself
    // declares Ukrainian: following the picker would discard the visitor's URL
    // (the yato / hotline incidents).
    const loc = stubLocation('https://shop.example/search?q=hammer');
    document.documentElement.lang = 'uk';
    document.body.innerHTML = `
      <ul class="lang-switcher">
        <li><span>Русский</span></li>
        <li><a href="https://shop.example/uk/" hreflang="uk">Українська</a></li>
      </ul>`;

    expect(await h.runtime.applyOnce(ukFirst)).toBe(false);

    expect(h.runtime.getHiddenSummary().pageLang).toBe('ru');
    expect(loc.replace).not.toHaveBeenCalled();
  });

  it('clicks a button picker without recording the click as the visitor’s choice', async () => {
    // A form-POST switcher (bosch-centre style): the active entry is marked,
    // the other is a button the site's own handler acts on.
    document.body.innerHTML = `
      <form class="language">
        <button type="button" name="lang" value="ru" class="active" aria-current="true">RU</button>
        <button type="button" name="lang" value="uk" id="uk">UA</button>
      </form>`;
    const button = document.querySelector<HTMLButtonElement>('#uk');
    if (!button) throw new Error('picker did not render');
    let clicks = 0;
    button.addEventListener('click', () => {
      clicks += 1;
    });
    document.addEventListener('click', forward, { capture: true });
    try {
      expect(await h.runtime.applyOnce(ukFirst)).toBe(true);
      expect(clicks).toBe(1);
      expect(getPickerChoice(location.hostname)).toBeNull();

      // The same click from the visitor does count — the guard is what kept
      // Movar's own click out.
      button.click();
      expect(getPickerChoice(location.hostname)).toBe('uk');
    } finally {
      document.removeEventListener('click', forward, { capture: true });
    }
  });
});

/** Holds the runtime's storage reads until the returned function is called. */
function holdStorageReads(): () => void {
  let release: () => void = vi.fn();
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  const read = fakeBrowser.storage.local.get.bind(fakeBrowser.storage.local);
  vi.spyOn(fakeBrowser.storage.local, 'get').mockImplementation(async (keys) => {
    await released;
    return read(keys as never);
  });
  return () => {
    release();
  };
}

const otherSnoozed = { 'movar:snoozedHosts': { 'other.example': Date.now() + 3_600_000 } };

/** The listener reads in the background. By now it has read twice and acted. */
async function listenerIsDone(): Promise<void> {
  await readStandDown().catch(() => null);
  await new Promise((resolve) => setTimeout(resolve, 0));
}

describe('a pass overtaken during text detection', () => {
  const page = 'https://shop.example/catalog';

  /** Holds every `movar:detectText` reply until the test answers it. */
  interface HeldDetection {
    /** Resolves once the runtime has asked `count` times. */
    asked(count: number): Promise<void>;
    answer(language: string): void;
  }

  function holdDetection(): HeldDetection {
    const waiting: ((language: string) => void)[] = [];
    let askedCount = 0;
    recordBackgroundMessages((msg) => {
      if (msg.type !== 'movar:detectText') return correctionSink(msg);
      askedCount += 1;
      return new Promise((resolve) => {
        waiting.push((language) => {
          resolve({ language, confidence: 0.9, engine: 'franc' });
        });
      });
    });
    return {
      asked: async (count) =>
        vi.waitFor(() => {
          expect(askedCount).toBe(count);
        }),
      answer: (language) => {
        waiting.shift()?.(language);
      },
    };
  }

  beforeEach(() => {
    // The 150 ms budget is a real timer that fake timers don't control. Without
    // it, a slow machine can't time the detection out before the test answers.
    vi.spyOn(AbortSignal, 'timeout').mockReturnValue(new AbortController().signal);
    // No declared language, so the verdict has to come from the text.
    pageText.sample.mockReturnValue('Текст сторінки без жодних мовних позначок');
    document.head.innerHTML = `
      <link rel="alternate" hreflang="uk" href="https://shop.example/uk/catalog">
      <link rel="alternate" hreflang="en" href="https://shop.example/en/catalog">`;
  });

  afterEach(() => {
    document.head.innerHTML = '';
  });

  it('switches when nothing overtakes it', async () => {
    const loc = stubLocation(page);
    const detection = holdDetection();

    const pass = h.runtime.applyOnce(ukFirst);
    await detection.asked(1);
    detection.answer('ru');

    expect(await pass).toBe(true);
    expect(loc.replace).toHaveBeenCalledExactlyOnceWith('https://shop.example/uk/catalog');
  });

  it.each([
    ['a pause', { 'movar:pausedIndefinitely': true }],
    ['a snooze', { 'movar:snoozedHosts': { 'shop.example': Date.now() + 3_600_000 } }],
  ])('does not switch after %s', async (_what, stored) => {
    const loc = stubLocation(page);
    const detection = holdDetection();
    h.runtime.installStandDownListener({ current: ukFirst });

    const pass = h.runtime.applyOnce(ukFirst);
    await detection.asked(1);
    await fakeBrowser.storage.local.set(stored);
    // The listener started the same read first, so it has finished by now.
    await readStandDown();
    await new Promise((resolve) => setTimeout(resolve, 0));
    detection.answer('ru');

    expect(await pass).toBe(false);
    expect(loc.replace).not.toHaveBeenCalled();
    expect(getAttemptedUrls()).toEqual([]);
  });

  it.each([
    ['a pause', { 'movar:pausedIndefinitely': true }],
    ['a snooze', { 'movar:snoozedHosts': { 'shop.example': Date.now() + 3_600_000 } }],
  ])('does not switch while %s is still being read', async (_what, stored) => {
    const loc = stubLocation(page);
    const detection = holdDetection();
    h.runtime.installStandDownListener({ current: ukFirst });

    const pass = h.runtime.applyOnce(ukFirst);
    await detection.asked(1);
    const releaseReads = holdStorageReads();
    await fakeBrowser.storage.local.set(stored);
    detection.answer('ru');
    expect(await pass).toBe(false);
    // Nor does a pass the page asks for meanwhile, which needs no detection here.
    document.documentElement.lang = 'ru';
    expect(await h.runtime.applyOnce(ukFirst)).toBe(false);

    releaseReads();
    await readStandDown();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(loc.replace).not.toHaveBeenCalled();
    expect(getAttemptedUrls()).toEqual([]);
  });

  it('switches after all when the change turns out to be about another site', async () => {
    const loc = stubLocation(page);
    const detection = holdDetection();
    h.runtime.installStandDownListener({ current: ukFirst });

    const pass = h.runtime.applyOnce(ukFirst);
    await detection.asked(1);
    await fakeBrowser.storage.local.set({
      'movar:snoozedHosts': { 'other.example': Date.now() + 3_600_000 },
    });
    detection.answer('ru');
    expect(await pass).toBe(false);

    await detection.asked(2);
    detection.answer('ru');
    await vi.waitFor(() => {
      expect(loc.replace).toHaveBeenCalledExactlyOnceWith('https://shop.example/uk/catalog');
    });
  });

  it.each([
    [
      'turned off until the next update',
      { 'movar:disabledUntilUpdateHosts': ['shop.example'] },
      {},
    ],
    ['exempt, and another site is snoozed', otherSnoozed, { allowlist: ['shop.example'] }],
    ['off with Movar, and another site is snoozed', otherSnoozed, { enabled: false }],
  ])('is followed by nothing when this site is %s', async (_what, stored, settings) => {
    const loc = stubLocation(page);
    const detection = holdDetection();
    h.runtime.installStandDownListener({ current: ukFirst });

    const pass = h.runtime.applyOnce(ukFirst);
    await detection.asked(1);
    await fakeBrowser.storage.sync.set({ settings: { ...ukFirst, ...settings } });
    await fakeBrowser.storage.local.set(stored);
    // A second pass would need no detection, only this.
    document.documentElement.lang = 'ru';
    detection.answer('ru');

    expect(await pass).toBe(false);
    await listenerIsDone();
    expect(loc.replace).not.toHaveBeenCalled();
    expect(getAttemptedUrls()).toEqual([]);
  });

  it('is followed by nothing on a page that keeps changing, once the site is turned off', async () => {
    const loc = stubLocation(page);
    document.documentElement.lang = 'ru';
    h.runtime.installStandDownListener({ current: ukFirst });

    await fakeBrowser.storage.local.set({ 'movar:disabledUntilUpdateHosts': ['shop.example'] });
    await listenerIsDone();

    // What the mutation observer asks for until the crash screen's reload arrives.
    expect(await h.runtime.applyOnce(ukFirst)).toBe(false);
    expect(loc.replace).not.toHaveBeenCalled();
  });

  it('goes by the last change when the reads answer out of order', async () => {
    const loc = stubLocation(page);
    document.documentElement.lang = 'ru';
    h.runtime.installStandDownListener({ current: ukFirst });
    const answers: ((stored: Record<string, unknown>) => void)[] = [];
    vi.spyOn(fakeBrowser.storage.local, 'get').mockImplementation(
      async () =>
        new Promise((resolve) => {
          answers.push(resolve);
        }),
    );

    await fakeBrowser.storage.local.set({ 'movar:pausedUntil': Date.now() - 1 });
    const readsOfFirst = answers.length;
    await fakeBrowser.storage.local.set({ 'movar:pausedIndefinitely': true });
    expect(answers.length).toBe(2 * readsOfFirst);
    for (const answer of answers.slice(readsOfFirst)) answer({ 'movar:pausedIndefinitely': true });
    await new Promise((resolve) => setTimeout(resolve, 0));
    for (const answer of answers.slice(0, readsOfFirst)) answer({});
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(loc.replace).not.toHaveBeenCalled();
  });

  it('does not switch, or detect again, after "Show everything"', async () => {
    const loc = stubLocation(page);
    const detection = holdDetection();

    const pass = h.runtime.applyOnce(ukFirst);
    await detection.asked(1);
    h.runtime.restoreAll();
    detection.answer('ru');

    expect(await pass).toBe(false);
    await new Promise((resolve) => setTimeout(resolve, 0));
    await detection.asked(1);
    expect(loc.replace).not.toHaveBeenCalled();
    expect(getAttemptedUrls()).toEqual([]);
  });

  it('does not click a language button after "Show everything"', async () => {
    // No entry is marked active, so the switcher doesn't give the language away.
    stubLocation(page);
    document.head.innerHTML = '';
    document.body.innerHTML = `
      <form class="language">
        <button type="button" name="lang" value="ru">RU</button>
        <button type="button" name="lang" value="uk" id="uk">UA</button>
      </form>`;
    const onClick = vi.fn();
    document.querySelector('#uk')?.addEventListener('click', onClick);
    const detection = holdDetection();

    const pass = h.runtime.applyOnce(ukFirst);
    await detection.asked(1);
    h.runtime.restoreAll();
    detection.answer('ru');

    expect(await pass).toBe(false);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('leaves the loop guard armed even when the page turns out to be fine', async () => {
    stubLocation(page);
    markAttempt('https://shop.example/ru/catalog');
    const detection = holdDetection();

    const pass = h.runtime.applyOnce(ukFirst);
    await detection.asked(1);
    h.runtime.restoreAll();
    detection.answer('uk');
    await pass;

    expect(getAttemptedUrls()).toEqual(['https://shop.example/ru/catalog']);
  });

  it('judges the new address by its own language after a route change', async () => {
    const loc = stubLocation(page);
    const detection = holdDetection();

    const pass = h.runtime.applyOnce(ukFirst);
    await detection.asked(1);
    // The site's router lands on another page, and that one is in Ukrainian.
    const next = 'https://shop.example/about';
    loc.href = next;
    loc.pathname = '/about';
    h.runtime.handleLocationChange({ current: ukFirst }, new URL(next), new URL(page));
    detection.answer('ru');

    expect(await pass).toBe(false);
    await detection.asked(2);
    detection.answer('uk');
    await vi.waitFor(() => {
      expect(h.runtime.getHiddenSummary().pageLang).toBe('uk');
    });
    expect(loc.replace).not.toHaveBeenCalled();
    expect(getAttemptedUrls()).toEqual([]);
  });

  // Without the Navigation API, WXT polls the address once a second, so the
  // event can land long after the detection that ran across the change.
  it.each(['ru', 'uk'])(
    'does nothing to an address that changed before anyone said so (verdict: %s)',
    async (verdict) => {
      const loc = stubLocation(page);
      const earlier = 'https://shop.example/ru/catalog';
      markAttempt(earlier);
      const detection = holdDetection();

      const pass = h.runtime.applyOnce(ukFirst);
      await detection.asked(1);
      const next = 'https://shop.example/about';
      loc.href = next;
      loc.pathname = '/about';
      detection.answer(verdict);

      expect(await pass).toBe(false);
      expect(loc.replace).not.toHaveBeenCalled();
      expect(getAttemptedUrls()).toEqual([earlier]);
      expect(h.runtime.getHiddenSummary().pageLang).toBeNull();

      // The poll catches up, and the new address gets a pass of its own.
      h.runtime.handleLocationChange({ current: ukFirst }, new URL(next), new URL(page));
      await detection.asked(2);
      detection.answer('ru');
      await vi.waitFor(() => {
        expect(loc.replace).toHaveBeenCalledExactlyOnceWith('https://shop.example/uk/catalog');
      });
    },
  );

  it('judges the page again when the address was away only between two looks', async () => {
    const loc = stubLocation(page);
    const detection = holdDetection();

    const pass = h.runtime.applyOnce(ukFirst);
    await detection.asked(1);
    loc.href = 'https://shop.example/about';
    detection.answer('ru');
    expect(await pass).toBe(false);
    // Back before the poll: it sees the address it knew and reports nothing.
    loc.href = page;

    await vi.waitFor(async () => detection.asked(2), { timeout: 3000 });
    detection.answer('ru');
    await vi.waitFor(() => {
      expect(loc.replace).toHaveBeenCalledExactlyOnceWith('https://shop.example/uk/catalog');
    });
  });

  it.each([
    ['turn Movar off', { enabled: false }],
    ['exempt this site', { allowlist: ['shop.example'] }],
  ])('is followed by nothing when the new settings %s', async (_what, change) => {
    const loc = stubLocation(page);
    const detection = holdDetection();
    h.runtime.installSettingsListener({ current: ukFirst });

    const pass = h.runtime.applyOnce(ukFirst);
    await detection.asked(1);
    // The new priority would ask for a pass by itself, hiding being switched on.
    const next = { ...ukFirst, contentModification: true, priority: ['en'], ...change };
    void fakeBrowser.storage.onChanged.trigger({ settings: { newValue: next } }, 'sync');
    detection.answer('ru');

    expect(await pass).toBe(false);
    await new Promise((resolve) => setTimeout(resolve, 0));
    await detection.asked(1);
    expect(loc.replace).not.toHaveBeenCalled();
  });

  it('switches to the new first language when the priority changes, with hiding off', async () => {
    const loc = stubLocation(page);
    const detection = holdDetection();
    h.runtime.installSettingsListener({ current: ukFirst });

    const pass = h.runtime.applyOnce(ukFirst);
    await detection.asked(1);
    void fakeBrowser.storage.onChanged.trigger(
      { settings: { newValue: { ...ukFirst, priority: ['en', 'uk'] } } },
      'sync',
    );
    detection.answer('ru');

    expect(await pass).toBe(false);
    await detection.asked(2);
    detection.answer('ru');
    await vi.waitFor(() => {
      expect(loc.replace).toHaveBeenCalledExactlyOnceWith('https://shop.example/en/catalog');
    });
  });
});

/** Make the next `count` reads of the stand-down state fail. */
function failReads(count: number): void {
  const get = vi.spyOn(fakeBrowser.storage.sync, 'get');
  for (let i = 0; i < count; i += 1) get.mockRejectedValueOnce(new Error('storage is gone'));
}

describe('a stored change that cannot be read', () => {
  const page = 'https://shop.example/catalog';
  const hereSnoozed = { 'movar:snoozedHosts': { 'shop.example': Date.now() + 3_600_000 } };

  function openPage(): ReturnType<typeof stubLocation> {
    const loc = stubLocation(page);
    document.documentElement.lang = 'ru';
    document.head.innerHTML =
      '<link rel="alternate" hreflang="uk" href="https://shop.example/uk/catalog">';
    return loc;
  }

  afterEach(() => {
    document.head.innerHTML = '';
  });

  it.each([
    ['once', 1],
    ['twice', 2],
  ])('leaves Movar working when it is about another site and fails %s', async (_what, count) => {
    const loc = openPage();
    h.runtime.installStandDownListener({ current: ukFirst });
    failReads(count);

    await fakeBrowser.storage.local.set(otherSnoozed);
    await listenerIsDone();

    expect(loc.replace).toHaveBeenCalledExactlyOnceWith('https://shop.example/uk/catalog');
  });

  it.each([
    ['a pause', { 'movar:pausedIndefinitely': true }],
    ['a timed pause', { 'movar:pausedUntil': Date.now() + 3_600_000 }],
    ['a snooze of this site', hereSnoozed],
    ['a snooze of its parent', { 'movar:snoozedHosts': { example: Date.now() + 3_600_000 } }],
    ['turning this site off', { 'movar:disabledUntilUpdateHosts': ['shop.example'] }],
  ])('stands down for %s all the same', async (_what, stored) => {
    const loc = openPage();
    document.documentElement.lang = 'uk';
    const conceal = installConceal();
    const filtering = { ...ukFirst, contentModification: true };
    h.runtime.installStandDownListener({ current: filtering });
    await h.runtime.applyOnce(filtering);
    failReads(2);

    await fakeBrowser.storage.local.set(stored);
    await listenerIsDone();

    expect(conceal.teardownContentModification).toHaveBeenCalledOnce();
    document.documentElement.lang = 'ru';
    expect(await h.runtime.applyOnce(filtering)).toBe(false);
    expect(loc.replace).not.toHaveBeenCalled();
  });

  it('remembers a snooze of this site when a change to another key follows', async () => {
    const loc = openPage();
    h.runtime.installStandDownListener({ current: ukFirst });
    failReads(4);

    await fakeBrowser.storage.local.set(hereSnoozed);
    await fakeBrowser.storage.local.set({ 'movar:disabledUntilUpdateHosts': ['other.example'] });
    await listenerIsDone();

    expect(loc.replace).not.toHaveBeenCalled();
  });

  it('leaves the site off when it was turned off before', async () => {
    const loc = openPage();
    h.runtime.installStandDownListener({ current: ukFirst });
    await fakeBrowser.storage.local.set({ 'movar:disabledUntilUpdateHosts': ['shop.example'] });
    await listenerIsDone();
    failReads(2);

    await fakeBrowser.storage.local.set(otherSnoozed);
    await listenerIsDone();

    expect(loc.replace).not.toHaveBeenCalled();
  });

  it('works again when the change ends the snooze', async () => {
    const loc = openPage();
    h.runtime.installStandDownListener({ current: ukFirst });
    await fakeBrowser.storage.local.set(hereSnoozed);
    await listenerIsDone();
    expect(loc.replace).not.toHaveBeenCalled();
    failReads(2);

    await fakeBrowser.storage.local.set({ 'movar:snoozedHosts': {} });
    await listenerIsDone();

    expect(loc.replace).toHaveBeenCalledExactlyOnceWith('https://shop.example/uk/catalog');
  });

  it('keeps a tab that opened paused as it was', async () => {
    const loc = openPage();
    await fakeBrowser.storage.sync.set({ settings: ukFirst });
    await fakeBrowser.storage.local.set({ 'movar:pausedIndefinitely': true });
    stubMutationObserver();
    await h.runtime.main();
    failReads(2);

    await fakeBrowser.storage.local.set(otherSnoozed);
    await listenerIsDone();

    expect(loc.replace).not.toHaveBeenCalled();
  });
});

describe('a pass overtaken while it hides content', () => {
  it('leaves the last word to "Show everything" for screen readers', async () => {
    document.documentElement.lang = 'uk';
    const conceal = installConceal();
    // The picker entries were hidden before the wait, so they are still reported.
    conceal.applyContentModification.mockImplementation(async () => {
      await vi.waitFor(() => {
        expect(h.runtime.getHiddenSummary().userOverride).toBe(true);
      });
      return [{ fromLang: 'ru', toLang: 'uk' }];
    });

    const pass = h.runtime.applyOnce({ ...ukFirst, contentModification: true });
    await vi.waitFor(() => {
      expect(conceal.applyContentModification).toHaveBeenCalledOnce();
    });
    const announce = vi.spyOn(await import('./live-region'), 'announce');
    h.runtime.restoreAll();
    await pass;

    expect(announce.mock.calls).toHaveLength(1);
  });
});

describe('an armed empty-results retry', () => {
  it('survives a settings change that asks for nothing else', async () => {
    const pinned = 'https://www.google.com/search?q=a&hl=uk&lr=lang_uk';
    const loc = stubLocation(pinned);
    document.documentElement.lang = 'uk';
    document.body.innerHTML = '<div id="search"><div id="rso"></div></div>';
    recordBackgroundMessages((msg) => correctionSink(msg));
    h.runtime.installSettingsListener({ current: ukFirst });
    vi.useFakeTimers();

    expect(await h.runtime.applyOnce(ukFirst)).toBe(false);
    // An "always skip" entry for another site.
    void fakeBrowser.storage.onChanged.trigger(
      { settings: { newValue: { ...ukFirst, allowlist: ['other.example'] } } },
      'sync',
    );
    await vi.advanceTimersByTimeAsync(1000);

    expect(loc.replace).toHaveBeenCalledExactlyOnceWith('https://www.google.com/search?q=a&hl=uk');
  });

  it('survives a settings change that lands while it waits for the worker', async () => {
    const loc = stubLocation('https://www.google.com/search?q=a&hl=uk&lr=lang_uk');
    document.documentElement.lang = 'uk';
    document.body.innerHTML = '<div id="search"><div id="rso"></div></div>';
    const sent: string[] = [];
    const answers: ((hold: string) => void)[] = [];
    recordBackgroundMessages((msg) => {
      sent.push(msg.type === 'movar:releaseGoogleRedirect' ? `release ${msg.hold}` : msg.type);
      if (msg.type !== 'movar:suspendGoogleRedirect') return correctionSink(msg);
      return new Promise((resolve) => {
        answers.push(resolve);
      });
    });
    h.runtime.installSettingsListener({ current: ukFirst });
    vi.useFakeTimers();

    await h.runtime.applyOnce(ukFirst);
    await vi.advanceTimersByTimeAsync(RETRY_SETTLE_DELAY_MS);
    expect(answers).toHaveLength(1);
    void fakeBrowser.storage.onChanged.trigger(
      { settings: { newValue: { ...ukFirst, allowlist: ['other.example'] } } },
      'sync',
    );
    answers[0]?.('first');
    await vi.advanceTimersByTimeAsync(0);
    expect(loc.replace).not.toHaveBeenCalled();
    expect(sent).toContain('release first');

    await vi.advanceTimersByTimeAsync(RETRY_SETTLE_DELAY_MS);
    answers[1]?.('second');
    await vi.advanceTimersByTimeAsync(0);
    expect(loc.replace).toHaveBeenCalledExactlyOnceWith('https://www.google.com/search?q=a&hl=uk');
    expect(sent).not.toContain('release second');
  });
});
