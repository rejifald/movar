import { beforeEach, describe, expect, it, vi } from 'vitest';
import { classifyBySnippet, getProfiles } from '@movar/lang-detect';
import type { LanguageCode } from '@movar/lang-detect';
import { francRung3Resolver } from '@movar/lang-detect/franc';
import { X_EXTRACTOR } from '@movar/page-content/x';
import { defaultSettings } from '@movar/settings';
import type { ConcealMode } from '@movar/settings';
import type { FilteredCard } from '@movar/page-content/types';
import {
  applyContentFilter,
  hideAllConcealed,
  revealAllNodes,
  revealNode,
} from './content-conceal';
import type { SnippetClassifier } from './content-conceal';
import { applyContentModification } from './content-modification';
import type { ContentPresenter } from './content-presenter';
import { createContentPresenterAdapter } from './content-presenter-factory';
import {
  CONTENT_BLURRED_ATTR,
  CURTAIN_HOST_ATTR,
  HIDDEN_ATTR,
  REVEALED_ATTR,
} from './movar-markers';
import { forgetShownKeys } from './revealed-keys';

vi.mock('./lang-detect-bridge', () => ({ classifySnippets: vi.fn() }));
const { classifySnippets } = await import('./lang-detect-bridge');

const CANDIDATES: LanguageCode[] = ['uk', 'ru'];
const CLEAR_RU = 'Сегодня мы пойдём гулять по городу, это будет прекрасный день.';
const CLEAR_UK = 'Сьогодні чудова погода, ходімо гуляти містом.';
const WEAK_RU = 'погода вообще не зимняя,все тает';

// Async as the worker round-trip is.
const classify: SnippetClassifier = async (items, codes) => {
  await Promise.resolve();
  const profiles = getProfiles(codes);
  return items.map((item) => classifyBySnippet(item.text, profiles, francRung3Resolver));
};

const block = (lang: string, text: string): string =>
  `<div dir="auto" lang="${lang}"><span>${text}</span></div>`;
const tweet = (inner: string, id = '1'): string =>
  `<article><a href="/a/status/${id}"><time>2 год</time></a>${inner}</article>`;
const quote = (inner: string): string => `<div role="link" tabindex="0">${inner}</div>`;

let presenter: ContentPresenter;
let reveals: (() => void)[];
let hideAlls: (undefined | (() => void))[];

beforeEach(() => {
  forgetShownKeys();
  reveals = [];
  hideAlls = [];
  const real = createContentPresenterAdapter({ getColorScheme: () => 'light' });
  presenter = {
    ...real,
    attachContentCurtain(request) {
      reveals.push(() => {
        request.reveal();
      });
      hideAlls.push(request.hideAll);
      return real.attachContentCurtain(request);
    },
  };
});

async function filter(concealMode: ConcealMode = 'curtain'): Promise<FilteredCard[]> {
  return applyContentFilter(X_EXTRACTOR.extract(document), {
    candidateCodes: CANDIDATES,
    enabled: new Set<LanguageCode>(['uk']),
    classify,
    concealMode,
    presenter,
  });
}

async function hiddenAfterFilter(html: string): Promise<boolean> {
  document.body.innerHTML = html;
  await filter();
  return document.querySelector('article')!.hasAttribute(CONTENT_BLURRED_ATTR);
}

const covered = (): string[] =>
  [...document.querySelectorAll(`[${CONTENT_BLURRED_ATTR}]`)].map((el) => el.tagName);

describe('the platform hint is a clue, not a verdict', () => {
  it.each([
    'Молодець',
    'Доброго ранку',
    'Машина',
    'Дуже круто!',
    'Каго Беларусь страціла ў 2026 годзе:',
  ])('keeps «%s» under a ru label', async (text) => {
    expect(await hiddenAfterFilter(tweet(block('ru', text)))).toBe(false);
  });

  it('hides weak Russian only when the hint agrees', async () => {
    expect(await hiddenAfterFilter(tweet(block('uk', WEAK_RU)))).toBe(false);
    expect(await hiddenAfterFilter(tweet(block('ru', WEAK_RU)))).toBe(true);
  });

  it('hides clear Russian labelled uk', async () => {
    expect(await hiddenAfterFilter(tweet(block('uk', CLEAR_RU)))).toBe(true);
  });

  it('judges a kept card again when its hint changes', async () => {
    expect(await hiddenAfterFilter(tweet(block('uk', WEAK_RU)))).toBe(false);
    document.querySelector('[lang]')!.setAttribute('lang', 'ru');
    await filter();

    expect(covered()).toEqual(['ARTICLE']);
  });
});

describe('translated posts', () => {
  const line =
    '<div dir="ltr"><svg></svg><span>Мова оригіналу: російська</span><button>Показати оригінал</button></div>';

  it('counts a post translated from Russian as Russian', async () => {
    expect(await hiddenAfterFilter(tweet(line + block('uk', CLEAR_UK)))).toBe(true);
  });

  it('hides it even when the worker does not answer', async () => {
    document.body.innerHTML = tweet(line + block('uk', CLEAR_UK));
    await applyContentFilter(X_EXTRACTOR.extract(document), {
      candidateCodes: CANDIDATES,
      enabled: new Set<LanguageCode>(['uk']),
      classify: async (items) => {
        await Promise.resolve();
        return items.map(() => null);
      },
      concealMode: 'curtain',
      presenter,
    });

    expect(covered()).toEqual(['ARTICLE']);
  });
});

describe('quoted posts', () => {
  it('covers only a Russian quote', async () => {
    document.body.innerHTML = tweet(block('uk', CLEAR_UK) + quote(block('ru', CLEAR_RU)));
    await filter();

    expect(covered()).toEqual(['DIV']);
  });

  it('gives the quote of a covered post no curtain, then or after Show', async () => {
    document.body.innerHTML = tweet(block('ru', CLEAR_RU) + quote(block('ru', CLEAR_RU)));
    await filter();
    await filter();
    expect(covered()).toEqual(['ARTICLE']);

    reveals[0]!();
    await filter();
    expect(reveals).toHaveLength(1);
  });
});

describe('Show is remembered per post', () => {
  const page =
    tweet(block('uk', CLEAR_UK) + quote(block('ru', CLEAR_RU))) + tweet(block('ru', CLEAR_RU), '2');

  it('keeps a rebuilt element visible, for the quote and the post', async () => {
    document.body.innerHTML = page;
    await filter();
    for (const reveal of reveals) reveal();

    document.body.innerHTML = page;
    await filter();

    expect(covered()).toEqual([]);
    expect(document.querySelectorAll(`[${REVEALED_ATTR}]`)).toHaveLength(2);
  });

  it('remembers revealNode too, and forgetShownKeys covers again', async () => {
    document.body.innerHTML = tweet(block('ru', CLEAR_RU));
    await filter();
    revealNode(X_EXTRACTOR.extract(document).nodes[0]!, presenter);

    document.body.innerHTML = tweet(block('ru', CLEAR_RU));
    await filter();
    expect(covered()).toEqual([]);

    forgetShownKeys();
    document.body.innerHTML = tweet(block('ru', CLEAR_RU));
    await filter();
    expect(covered()).toEqual(['ARTICLE']);
  });
});

describe('"Show everything" is remembered per post', () => {
  it('keeps a rebuilt element visible', async () => {
    const page =
      tweet(block('uk', CLEAR_UK) + quote(block('ru', CLEAR_RU))) +
      tweet(block('ru', CLEAR_RU), '2');
    document.body.innerHTML = page;
    await filter();
    revealAllNodes(document, presenter);

    document.body.innerHTML = page;
    await filter();

    expect(covered()).toEqual([]);
  });

  it('remembers a post that was hidden because its curtain did not come up', async () => {
    presenter = { ...presenter, attachContentCurtain: () => null };
    document.body.innerHTML = tweet(block('ru', CLEAR_RU), '3');
    await filter();
    expect(document.querySelectorAll(`[${HIDDEN_ATTR}]`)).toHaveLength(1);
    revealAllNodes(document, presenter);

    document.body.innerHTML = tweet(block('ru', CLEAR_RU), '3');
    await filter();

    expect(document.querySelectorAll(`[${HIDDEN_ATTR}]`)).toHaveLength(0);
  });
});

describe('a rebuilt post is one hit', () => {
  it('conceals it again but reports it once, for the post and the quote', async () => {
    const page =
      tweet(block('ru', CLEAR_RU), '4') +
      tweet(block('uk', CLEAR_UK) + quote(block('ru', CLEAR_RU)), '5');
    document.body.innerHTML = page;
    expect(await filter()).toHaveLength(2);

    document.body.innerHTML = page;

    expect(await filter()).toEqual([]);
    expect(covered()).toEqual(['ARTICLE', 'DIV']);
  });
});

describe('a click on the curtain', () => {
  it('does not reach the post or its quote', async () => {
    document.body.innerHTML =
      tweet(block('ru', CLEAR_RU), '6') +
      tweet(block('uk', CLEAR_UK) + quote(block('ru', CLEAR_RU)), '7');
    await filter();
    const opened = vi.fn();
    for (const el of document.querySelectorAll('article, [role="link"]')) {
      el.addEventListener('click', opened);
    }

    for (const host of document.querySelectorAll<HTMLElement>(`[${CURTAIN_HOST_ATTR}]`)) {
      host.shadowRoot!.querySelector<HTMLElement>('.curtain')!.click();
    }

    expect(opened).not.toHaveBeenCalled();
  });
});

describe('curtain-only cards', () => {
  const page = `<ul><li>${tweet(block('ru', CLEAR_RU))}</li></ul>`;

  it('uses the curtain in hide mode, offers no Hide all and collapses nothing', async () => {
    document.body.innerHTML = page;
    vi.mocked(classifySnippets).mockImplementation(classify);
    await applyContentModification({
      settings: {
        ...defaultSettings,
        contentModification: true,
        concealMode: 'hide',
        priority: ['uk'],
        blocked: ['ru'],
      },
      pageLang: 'uk',
      target: 'uk',
      pickers: [],
      model: X_EXTRACTOR.extract(document),
      presenter,
    });

    expect(covered()).toEqual(['ARTICLE']);
    expect(hideAlls).toEqual([undefined]);
    expect(document.querySelectorAll(`[${HIDDEN_ATTR}]`)).toHaveLength(0);
  });

  it('is not escalated by a hide sweep', async () => {
    document.body.innerHTML = page;
    await filter();
    hideAllConcealed(document, presenter);

    expect(covered()).toEqual(['ARTICLE']);
    expect(document.querySelectorAll(`[${HIDDEN_ATTR}]`)).toHaveLength(0);
  });
});
