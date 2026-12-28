/**
 * A Cloudflare challenge page is the site's bot gate: the runtime leaves it
 * alone, while an ordinary page behind Cloudflare is switched and filtered as
 * before. The challenge is a real one, saved and scrubbed
 * (packages/page-content/fixtures/challenge); the blocked `<html lang>` and the
 * picker are added here, so that without the check there is plenty to act on.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing';
import { defaultSettings } from '@movar/settings';
import type { MovarSettings } from '@movar/settings';
import { getAttemptedUrls, markAttempt } from './loop-guard';
import { readStandDown } from './stand-down';
import { resolveActionIconState, resolveHero } from './status-resolver';
import { fakeConcealModule, installFakeChunks } from '../entrypoints/__tests__/content.test-utils';
import {
  stubLocation,
  stubMutationObserver,
  useContentRuntime,
} from './content-runtime.test-utils';

vi.mock('./page-text', () => ({ sampleVisibleText: () => '' }));
vi.mock('./capability-loader', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  provisionCapabilities: vi.fn(),
}));

const h = useContentRuntime();

const settings: MovarSettings = {
  ...defaultSettings,
  priority: ['uk'],
  blocked: ['ru'],
  contentModification: true,
};

const CHALLENGE = readFileSync(
  path.resolve(
    __dirname,
    '../../../../packages/page-content/fixtures/challenge/cloudflare-001.fixture.html',
  ),
  'utf8',
);

const PAGE = 'https://example.com/page';

const PICKER = `<ul class="languages">
  <li><a href="https://example.com/page" hreflang="ru" aria-current="true">Русский</a></li>
  <li><a href="https://example.com/uk/page" hreflang="uk">Українська</a></li>
</ul>`;

/** Mount the saved document. Its scripts stay as elements and never run. */
function mount(html: string): void {
  const saved = new DOMParser().parseFromString(html, 'text/html');
  document.documentElement.innerHTML = saved.documentElement.innerHTML;
}

/** What a blocked-language page offers Movar to act on. */
function addBlockedLanguageAndPicker(): void {
  document.documentElement.lang = 'ru';
  document.body.insertAdjacentHTML('beforeend', PICKER);
}

function installConceal(): ReturnType<typeof fakeConcealModule> {
  const mod = fakeConcealModule();
  mod.applyContentModification.mockResolvedValue([]);
  installFakeChunks({ 'features/conceal.js': mod });
  return mod;
}

/** One pass over the mounted page, standing on {@link PAGE}. */
async function pass(): Promise<{
  conceal: ReturnType<typeof fakeConcealModule>;
  loc: ReturnType<typeof stubLocation>;
  navigated: boolean;
}> {
  const conceal = installConceal();
  const loc = stubLocation(PAGE);
  const navigated = await h.runtime.applyOnce(settings);
  return { conceal, loc, navigated };
}

function expectLeftAlone({ conceal, loc, navigated }: Awaited<ReturnType<typeof pass>>): void {
  expect(navigated).toBe(false);
  expect(loc.replace).not.toHaveBeenCalled();
  expect(loc.reload).not.toHaveBeenCalled();
  expect(conceal.applyContentModification).not.toHaveBeenCalled();
  expect(document.querySelectorAll('[data-movar-hidden], [data-movar-curtain]')).toHaveLength(0);
}

describe('Cloudflare challenge page', () => {
  it('hides nothing and navigates nowhere, blocked language and picker notwithstanding', async () => {
    mount(CHALLENGE);
    addBlockedLanguageAndPicker();

    expectLeftAlone(await pass());

    expect(getAttemptedUrls()).toEqual([]);
  });

  it('neither clears nor adds loop-guard marks', async () => {
    mount(CHALLENGE);
    // A page in an acceptable language clears the guard; a challenge must not.
    document.documentElement.lang = 'uk';
    markAttempt(PAGE);

    await pass();

    expect(getAttemptedUrls()).toEqual([PAGE]);
  });

  it('is still recognised once only the orchestrator it loaded is left', async () => {
    mount(CHALLENGE);
    for (const script of document.querySelectorAll('body > script')) script.remove();
    const orchestrator = document.createElement('script');
    orchestrator.setAttribute(
      'src',
      '/cdn-cgi/challenge-platform/h/g/orchestrate/chl_page/v1?ray=0',
    );
    document.head.append(orchestrator);
    addBlockedLanguageAndPicker();

    expectLeftAlone(await pass());

    expect(getAttemptedUrls()).toEqual([]);
  });

  it('reads as a quiet page in the popup and on the toolbar, not as one to reload', async () => {
    mount(CHALLENGE);
    addBlockedLanguageAndPicker();
    await pass();
    const summary = h.runtime.getHiddenSummary();
    const standDown = await readStandDown();

    expect(summary.pageLang).toBeNull();
    expect(resolveHero(null, summary, true, settings)).toEqual({ kind: 'clean' });
    expect(resolveActionIconState(standDown, summary, PAGE)).toBe('active');
  });
});

describe('Cloudflare challenge page that is still loading', () => {
  it('keeps its loop-guard marks when a snooze of another site changes', async () => {
    await fakeBrowser.storage.sync.set({ settings });
    const conceal = installConceal();
    const loc = stubLocation(PAGE);
    stubMutationObserver();
    markAttempt(PAGE);
    // The parser has not reached the script that gives the challenge away.
    mount(CHALLENGE);
    for (const script of document.querySelectorAll('script')) script.remove();
    document.documentElement.lang = 'uk';
    const readyState = vi.spyOn(document, 'readyState', 'get').mockReturnValue('loading');
    const addListener = vi.spyOn(document, 'addEventListener');
    const done = h.runtime.main();
    await vi.waitFor(() => {
      expect(addListener.mock.calls.some(([type]) => type === 'DOMContentLoaded')).toBe(true);
    });

    await fakeBrowser.storage.local.set({
      'movar:snoozedHosts': { 'other.example': Date.now() + 3_600_000 },
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(getAttemptedUrls()).toEqual([PAGE]);

    mount(CHALLENGE);
    addBlockedLanguageAndPicker();
    readyState.mockReturnValue('interactive');
    document.dispatchEvent(new Event('DOMContentLoaded'));
    await done;

    expectLeftAlone({ conceal, loc, navigated: false });
    expect(getAttemptedUrls()).toEqual([PAGE]);
  });
});

describe('ordinary page behind Cloudflare', () => {
  // JavaScript Detections: a script from the same /cdn-cgi/challenge-platform/.
  const DETECTIONS = `<script>window.__CF$cv$params={r:'0',t:'0'};</script>
    <script src="/cdn-cgi/challenge-platform/scripts/jsd/main.js"></script>`;
  // A page about challenges, quoting one in text and in a data block.
  const QUOTE = `<pre>(function(){window._cf_chl_opt = {}; // /orchestrate/chl_page/v1</pre>
    <script type="application/ld+json">{"text":"(function(){window._cf_chl_opt = {}"}</script>`;

  function mountOrdinary(lang: string, body = ''): void {
    mount(`<!DOCTYPE html><html><head></head><body>${DETECTIONS}${QUOTE}${body}</body></html>`);
    document.documentElement.lang = lang;
  }

  it('is switched away from a blocked language as before', async () => {
    mountOrdinary('ru', PICKER);

    const { loc, navigated } = await pass();

    expect(navigated).toBe(true);
    expect(loc.replace).toHaveBeenCalledWith('https://example.com/uk/page');
  });

  it('is filtered as before', async () => {
    mountOrdinary('uk');

    const { conceal } = await pass();

    expect(conceal.applyContentModification).toHaveBeenCalledOnce();
  });
});
