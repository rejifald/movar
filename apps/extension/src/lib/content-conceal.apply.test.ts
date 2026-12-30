import { beforeEach, describe, expect, it, vi } from 'vitest';
import { classifyBySnippet, getProfiles } from '@movar/lang-detect';
import type { LanguageCode, SnippetVerdict } from '@movar/lang-detect';
import { francRung3Resolver } from '@movar/lang-detect/franc';
import type { SnippetClassifier } from './content-conceal';
import { clearAllMarks, isConcealed, applyContentFilter } from './content-conceal';
import type { ContentNode, PageContentModel } from '@movar/page-content/types';
import {
  directClassify,
  FILTER_LANGS,
  runFilter,
  makeNode,
  setBody,
} from './content-conceal.test-utils';
import { trustedClick } from '../test/trusted-click';

/** A one-node, flat-hide PageContentModel from `text` — for franc-tier tests. */
function oneNodeModel(text: string): PageContentModel {
  const el = document.createElement('div');
  document.body.append(el);
  return { extractor: 'test', nodes: [makeNode(el, { hideMode: 'hide', text })] };
}

/** Whether the gate hides a card on `verdict`, stated outright so that each bar
 *  is tested by itself. */
async function hidesOn(verdict: Partial<SnippetVerdict>): Promise<boolean> {
  const classify = vi
    .fn<SnippetClassifier>()
    .mockResolvedValue([{ language: 'ru', margin: 1, rung: 1, discriminating: true, ...verdict }]);
  const hits = await applyContentFilter(oneNodeModel('Лампа'), {
    candidateCodes: FILTER_LANGS,
    enabled: new Set(['uk', 'en']),
    classify,
    concealMode: 'hide',
  });
  return hits.length > 0;
}

function findRevealButton(el: HTMLElement): HTMLButtonElement | null {
  const host = el.querySelector<HTMLElement>('[data-movar-curtain]');
  if (!host?.shadowRoot) return null;
  return host.shadowRoot.querySelector<HTMLButtonElement>('button');
}

/** A Google-shaped result card carrying a page declaration, appended to the
 *  document so the conceal path has a real element to hide. */
function declaredNode(
  text: string,
  declared: LanguageCode,
): { el: HTMLElement; node: ContentNode } {
  const el = document.createElement('div');
  el.textContent = text;
  document.body.append(el);
  return { el, node: { el, kind: 'result', hideMode: 'hide', text, declaredLang: declared } };
}

beforeEach(() => {
  document.body.innerHTML = '';
});

// ─── isConcealed / isRevealed ─────────────────────────────────────────────

describe('applyContentFilter', () => {
  it('returns empty array when ru is not in blocked', async () => {
    const el = document.createElement('div');
    document.body.append(el);
    const model: PageContentModel = {
      extractor: 'test',
      nodes: [makeNode(el, { text: 'Всё о программировании на русском языке' })],
    };
    expect(await runFilter(model, [])).toHaveLength(0);
    expect(await runFilter(model, ['uk'])).toHaveLength(0);
  });

  it('conceals a Russian-language node', async () => {
    const el = document.createElement('div');
    document.body.append(el);
    const model: PageContentModel = {
      extractor: 'test',
      nodes: [makeNode(el, { text: 'Всё о программировании на русском языке', hideMode: 'blur' })],
    };
    const hits = await runFilter(model, ['ru']);
    expect(hits).toHaveLength(1);
    expect(hits[0]?.fromLang).toBe('ru');
    expect(el.getAttribute('data-movar-content-blurred')).toBe('ru');
  });

  it('does not conceal a Ukrainian-language node', async () => {
    const el = document.createElement('div');
    document.body.append(el);
    const model: PageContentModel = {
      extractor: 'test',
      nodes: [makeNode(el, { text: 'Як писати тести українською мовою' })],
    };
    expect(await runFilter(model, ['ru'])).toHaveLength(0);
  });

  it('skips a node with empty text (lazy load)', async () => {
    const el = document.createElement('div');
    document.body.append(el);
    const model: PageContentModel = {
      extractor: 'test',
      nodes: [makeNode(el, { text: '' })],
    };
    await runFilter(model, ['ru']);
    // NOT marked checked — next pass can re-scan once text hydrates.
    expect(el.hasAttribute('data-movar-content-checked')).toBe(false);
  });

  it('skips already-concealed nodes (idempotent)', async () => {
    const el = document.createElement('div');
    el.setAttribute('data-movar-content-blurred', 'ru');
    document.body.append(el);
    const model: PageContentModel = {
      extractor: 'test',
      nodes: [makeNode(el, { text: 'Всё о программировании на русском языке' })],
    };
    expect(await runFilter(model, ['ru'])).toHaveLength(0);
  });

  it('skips user-revealed nodes', async () => {
    const el = document.createElement('div');
    el.setAttribute('data-movar-revealed', 'true');
    document.body.append(el);
    const model: PageContentModel = {
      extractor: 'test',
      nodes: [makeNode(el, { text: 'Всё о программировании на русском языке' })],
    };
    expect(await runFilter(model, ['ru'])).toHaveLength(0);
  });

  it('dispatches to hide mode when the user selected hide', async () => {
    const el = document.createElement('div');
    document.body.append(el);
    const model: PageContentModel = {
      extractor: 'test',
      nodes: [
        makeNode(el, {
          kind: 'channel',
          hideMode: 'hide',
          text: 'Русский канал — всё о коде',
        }),
      ],
    };
    const hits = await runFilter(model, ['ru'], 'hide');
    expect(hits).toHaveLength(1);
    expect(el.style.display).toBe('none');
    expect(el.querySelector('[data-movar-curtain]')).toBeNull();
  });

  it('the curtain reveal button marks the card REVEALED and removes the curtain', async () => {
    const el = document.createElement('div');
    document.body.append(el);
    const model: PageContentModel = {
      extractor: 'test',
      nodes: [
        makeNode(el, {
          text: 'Всё о программировании на русском языке',
          hideMode: 'blur',
        }),
      ],
    };
    await runFilter(model, ['ru']);
    const btn = findRevealButton(el);
    expect(btn).not.toBeNull();
    trustedClick(btn!);
    expect(el.hasAttribute('data-movar-content-blurred')).toBe(false);
    expect(el.getAttribute('data-movar-revealed')).toBe('true');
    expect(el.querySelector('[data-movar-curtain]')).toBeNull();
  });
});

describe('applyContentFilter — post-await staleness gate', () => {
  it('conceals nothing when the tick is superseded during the classify round-trip', async () => {
    const el = document.createElement('div');
    document.body.append(el);
    const model: PageContentModel = {
      extractor: 'test',
      nodes: [makeNode(el, { text: 'Всё о программировании на русском языке', hideMode: 'hide' })],
    };

    // A settings change / "Show everything" / pause lands while classify is in
    // flight: simulate by flipping the staleness flag inside the classifier (it
    // resolves AFTER the change), then asserting nothing was concealed.
    let stale = false;
    const classify: SnippetClassifier = async (items, candidateCodes) => {
      const profiles = getProfiles([...candidateCodes]);
      const verdicts = items.map((it) => classifyBySnippet(it.text, profiles, francRung3Resolver));
      await Promise.resolve(); // model the worker round-trip's microtask boundary
      stale = true; // the tick is superseded before the conceal loop runs
      return verdicts;
    };

    const hits = await applyContentFilter(model, {
      candidateCodes: FILTER_LANGS,
      enabled: new Set(['uk', 'en']),
      classify,
      concealMode: 'hide',
      isStale: () => stale,
    });

    expect(hits).toHaveLength(0);
    expect(el.style.display).not.toBe('none');
    expect(el.hasAttribute('data-movar-hidden')).toBe(false);
  });

  it('does not leave a stale CHECKED mark on a superseded tick, so the next pass re-evaluates the card (#289)', async () => {
    // Some supersede paths never call clearAllMarks — a settings reaction with
    // {teardown:false} (a conceal-mode flip) and a query-only SPA route change
    // both only bump the apply generation. If the superseded tick's CHECKED
    // stamp survives, the next pass reads that input as already judged and the
    // card never gets (re-)evaluated for blocking again.
    const el = document.createElement('div');
    document.body.append(el);
    const model: PageContentModel = {
      extractor: 'test',
      nodes: [makeNode(el, { text: 'Всё о программировании на русском языке', hideMode: 'hide' })],
    };

    let stale = false;
    const classify: SnippetClassifier = async (items, candidateCodes) => {
      const profiles = getProfiles([...candidateCodes]);
      const verdicts = items.map((it) => classifyBySnippet(it.text, profiles, francRung3Resolver));
      await Promise.resolve(); // model the worker round-trip's microtask boundary
      stale = true; // superseded before the conceal loop runs, no teardown
      return verdicts;
    };

    const firstPass = await applyContentFilter(model, {
      candidateCodes: FILTER_LANGS,
      enabled: new Set(['uk', 'en']),
      classify,
      concealMode: 'hide',
      isStale: () => stale,
    });
    expect(firstPass).toHaveLength(0);
    expect(el.hasAttribute('data-movar-content-checked')).toBe(false);

    // A later, non-stale pass — e.g. the very re-apply the settings reaction or
    // route change kicked off — must still be able to scan and conceal it.
    const secondPass = await applyContentFilter(model, {
      candidateCodes: FILTER_LANGS,
      enabled: new Set(['uk', 'en']),
      classify: directClassify,
      concealMode: 'hide',
      isStale: () => false,
    });
    expect(secondPass).toHaveLength(1);
    expect(el.style.display).toBe('none');
  });

  it('still conceals when the tick stays current (isStale never trips)', async () => {
    const el = document.createElement('div');
    document.body.append(el);
    const model: PageContentModel = {
      extractor: 'test',
      nodes: [makeNode(el, { text: 'Всё о программировании на русском языке', hideMode: 'hide' })],
    };
    const hits = await applyContentFilter(model, {
      candidateCodes: FILTER_LANGS,
      enabled: new Set(['uk', 'en']),
      classify: directClassify,
      concealMode: 'hide',
      isStale: () => false,
    });
    expect(hits).toHaveLength(1);
    expect(el.style.display).toBe('none');
  });
});

describe('applyContentFilter — rung-3 franc hide threshold (calibration)', () => {
  // The franc backstop (rung 3) decides the distinctive-free residual — titles
  // with no ru/uk-unique letters and no marker words. minHideMargin(3) = 0.22.
  // Since rung 2c, the two Russian titles below carry two endings each and are
  // decided there; franc's own bar is pinned under "curated evidence".
  it('hides a distinctive-free Russian residual via franc (ru-1 from the YT fixture)', async () => {
    // No ы/ё, no marker words → franc backstop, ru margin ~0.24 (above 0.22).
    const hits = await runFilter(
      oneNodeModel('Обзор нового смартфона — подробное сравнение характеристик Технологии Сегодня'),
      ['ru'],
    );
    expect(hits).toHaveLength(1);
    expect(hits[0]!.fromLang).toBe('ru');
  });

  it('hides a clearly-Russian residual with a comfortable franc margin', async () => {
    const hits = await runFilter(
      oneNodeModel('Подробная инструкция по сборке компьютера для домашнего использования'),
      ['ru'],
    );
    expect(hits).toHaveLength(1);
  });

  it('keeps a distinctive-free Ukrainian residual (reaches franc, but franc ranks uk)', async () => {
    expect(
      await runFilter(oneNodeModel('Смачна домашня страва покроково за десять простих хвилин'), [
        'ru',
      ]),
    ).toHaveLength(0);
  });
});

describe('applyContentFilter — curated evidence (docs/markerless-russian-titles.md)', () => {
  it('hides on rung 2c only with a lead of two', async () => {
    expect(await hidesOn({ rung: '2c', margin: 1, pieces: 1 })).toBe(false);
    expect(await hidesOn({ rung: '2c', margin: 2, pieces: 2 })).toBe(true);
  });

  it.each([
    ['over the bar with a piece', 0.22, 1, true],
    ['over the bar with none', 0.9, 0, false],
    ['over the bar with the evidence against it', 0.9, -1, false],
    ['under the bar with a piece', 0.21, 1, false],
  ])('franc %s', async (_case, margin, pieces, hidden) => {
    expect(await hidesOn({ rung: 3, margin, pieces })).toBe(hidden);
  });

  it('keeps on a franc verdict that carries no count at all', async () => {
    expect(await hidesOn({ rung: 3, margin: 0.9 })).toBe(false);
  });

  it.each([
    'Сумка женская кожаная',
    'Перчатки мужские зимние',
    'Рюкзак городской для ноутбука',
    'Лампа настольная светодиодная',
    // One ending; the curated words «набор» and «цепи» decide it.
    'Набор для разборки мотоциклетной цепи 13ед.',
  ])('hides «%s»', async (text) => {
    expect(await runFilter(oneNodeModel(text), ['ru'])).toHaveLength(1);
  });

  it.each([
    // franc alone put this Ukrainian title over its bar.
    ['a Ukrainian title only franc calls Russian', 'Лампа настольна для школяра'],
    ['a quoted Russian brand', 'Крем "Чистая вечерняя линия"'],
    // Unquoted: one ending. «линия» is not a curated word because of this brand.
    ['an unquoted Russian brand with one ending', 'Крем Чистая линия'],
    ['a Russian title with one curated word', 'Набор для бара'],
  ])('keeps %s', async (_case, text) => {
    expect(await runFilter(oneNodeModel(text), ['ru'])).toHaveLength(0);
  });

  it('lets two endings overrule a card the page declares Ukrainian', async () => {
    const { node } = declaredNode('Сумка женская кожаная', 'uk');
    expect(await runFilter({ extractor: 'google', nodes: [node] }, ['ru'])).toHaveLength(1);
  });
});

// ─── Conceal-mode (curtain vs. hide) ──────────────────────────────────────

describe('applyContentFilter — a declaration outside the roster never conceals', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    clearAllMarks(document);
  });

  /** Roster a Ukrainian user actually ships with: priority [uk] plus the
   *  imposer overlay [ru]. Deliberately EXCLUDES `en` — the shared `runFilter`
   *  helper keeps `en` a candidate, which is exactly why this class of bug was
   *  invisible to every other test in this file. */
  const UK_ROSTER = ['uk', 'ru'];

  async function runNarrowFilter(model: PageContentModel): ReturnType<typeof applyContentFilter> {
    return applyContentFilter(model, {
      candidateCodes: UK_ROSTER,
      enabled: new Set(['uk']),
      classify: directClassify,
      concealMode: 'hide',
    });
  }

  it.each([
    ['en', 'Voltage relay DS1 white — buy online, free delivery'],
    ['de', 'Spannungsrelais kaufen — schnelle Lieferung ab Lager'],
    ['pl', 'Przekaznik napiecia — sklep internetowy, szybka dostawa'],
  ])('keeps a card declared %s when the roster is uk/ru', async (declared, text) => {
    const { el, node } = declaredNode(text, declared);
    const hits = await runNarrowFilter({ extractor: 'google', nodes: [node] });
    expect(hits).toHaveLength(0);
    expect(isConcealed(node)).toBe(false);
    expect(el.style.display).not.toBe('none');
  });

  it('still conceals a card declared ru — the roster language the user blocked', async () => {
    const { node } = declaredNode('Реле напряжения ColorWay DS1, белое', 'ru');
    const hits = await runNarrowFilter({ extractor: 'google', nodes: [node] });
    expect(hits).toHaveLength(1);
    expect(hits[0]?.fromLang).toBe('ru');
    expect(isConcealed(node)).toBe(true);
  });

  it('keeps a Ukrainian card that Google mislabels ru — text still overrides', async () => {
    const { node } = declaredNode('Реле напруги ColorWay DS1, біле — купити в Києві', 'ru');
    const hits = await runNarrowFilter({ extractor: 'google', nodes: [node] });
    expect(hits).toHaveLength(0);
    expect(isConcealed(node)).toBe(false);
  });

  it('keeps an out-of-roster declaration even with no text to correct it', async () => {
    // The worst shape: a declaration-only card. Before the candidate gate the
    // fusion returned `en` verbatim at 0.752 and the card was hidden outright,
    // with nothing in its own text able to argue back.
    const { node } = declaredNode('', 'en');
    const hits = await runNarrowFilter({ extractor: 'google', nodes: [node] });
    expect(hits).toHaveLength(0);
    expect(isConcealed(node)).toBe(false);
  });
});

// ─── Judgments keyed on what was judged ───────────────────────────────────
//
// The CHECKED stamp records the input a card was judged on (its declaration and
// its text), so a card whose content changes after Movar's first look — a
// streamed answer, a hydrated snippet, a recycled element — is judged again.

const RUSSIAN = 'Всё о программировании на русском языке для начинающих разработчиков';
const UKRAINIAN = 'Усе про програмування українською мовою для розробників-початківців';

/** A classifier that records every batch it is handed. */
function countingClassify(): { classify: SnippetClassifier; batches: string[][] } {
  const batches: string[][] = [];
  const classify: SnippetClassifier = async (items, candidateCodes) => {
    batches.push(items.map((item) => item.text));
    return directClassify(items, candidateCodes);
  };
  return { classify, batches };
}

async function filterWith(
  model: PageContentModel,
  classify: SnippetClassifier,
  isStale?: () => boolean,
) {
  return applyContentFilter(model, {
    candidateCodes: FILTER_LANGS,
    enabled: new Set(['uk', 'en']),
    classify,
    concealMode: 'hide',
    ...(isStale ? { isStale } : {}),
  });
}

describe('applyContentFilter — judgments keyed on their input', () => {
  it('does not classify a kept card again while what it says is unchanged', async () => {
    const el = document.body.appendChild(document.createElement('div'));
    const { classify, batches } = countingClassify();
    const model: PageContentModel = {
      extractor: 'test',
      nodes: [makeNode(el, { text: UKRAINIAN })],
    };
    await filterWith(model, classify);
    await filterWith(model, classify);
    expect(batches).toEqual([[UKRAINIAN]]);
  });

  it('judges a kept card again when its text changes, and conceals it once it reads Russian', async () => {
    const el = document.body.appendChild(document.createElement('div'));
    const { classify, batches } = countingClassify();
    expect(
      await filterWith({ extractor: 'test', nodes: [makeNode(el, { text: UKRAINIAN })] }, classify),
    ).toHaveLength(0);
    const hits = await filterWith(
      { extractor: 'test', nodes: [makeNode(el, { text: RUSSIAN })] },
      classify,
    );
    expect(hits).toHaveLength(1);
    expect(el.style.display).toBe('none');
    expect(batches).toEqual([[UKRAINIAN], [RUSSIAN]]);
  });

  it('puts the prior stamp back on a superseded tick, so the change is judged on the next pass', async () => {
    const el = document.body.appendChild(document.createElement('div'));
    await filterWith(
      { extractor: 'test', nodes: [makeNode(el, { text: UKRAINIAN })] },
      directClassify,
    );
    const keptStamp = el.getAttribute('data-movar-content-checked');
    expect(keptStamp).not.toBeNull();

    const changed: PageContentModel = {
      extractor: 'test',
      nodes: [makeNode(el, { text: RUSSIAN })],
    };
    expect(await filterWith(changed, directClassify, () => true)).toHaveLength(0);
    expect(el.getAttribute('data-movar-content-checked')).toBe(keptStamp);

    expect(await filterWith(changed, directClassify)).toHaveLength(1);
  });

  it('never judges a card again once it was concealed on its own text', async () => {
    const el = document.body.appendChild(document.createElement('div'));
    const { classify, batches } = countingClassify();
    await filterWith({ extractor: 'test', nodes: [makeNode(el, { text: RUSSIAN })] }, classify);
    // What Movar's own concealment does to a card's read must never feed back.
    await filterWith({ extractor: 'test', nodes: [makeNode(el, { text: UKRAINIAN })] }, classify);
    await filterWith({ extractor: 'test', nodes: [makeNode(el, { text: '' })] }, classify);
    expect(batches).toEqual([[RUSSIAN]]);
    expect(el.style.display).toBe('none');
  });

  it('lifts a conceal made on the declaration alone once the card reads Ukrainian, emptied ancestor included', async () => {
    setBody('<section id="wrap"><div id="card"></div></section><p>Інший вміст сторінки.</p>');
    const wrap = document.querySelector<HTMLElement>('#wrap')!;
    const el = document.querySelector<HTMLElement>('#card')!;
    const declared = (text: string): PageContentModel => ({
      extractor: 'test',
      nodes: [{ el, kind: 'ai-answer', hideMode: 'hide', text, declaredLang: 'ru' }],
    });

    expect(await filterWith(declared(''), directClassify)).toHaveLength(1);
    expect(el.style.display).toBe('none');
    expect(wrap.getAttribute('data-movar-hidden')).toBe('content-filter:container:empty');

    expect(await filterWith(declared(UKRAINIAN), directClassify)).toHaveLength(0);
    expect(el.hasAttribute('data-movar-hidden')).toBe(false);
    expect(el.style.display).toBe('');
    expect(wrap.hasAttribute('data-movar-hidden')).toBe(false);
    expect(wrap.style.display).toBe('');
    // Movar's own call, not the user's: the card stays under the filter.
    expect(el.hasAttribute('data-movar-revealed')).toBe(false);
    expect(await filterWith(declared(RUSSIAN), directClassify)).toHaveLength(1);
  });

  it('judges a declaration-only conceal once more, then never again', async () => {
    const el = document.body.appendChild(document.createElement('div'));
    const { classify, batches } = countingClassify();
    const declared = (text: string): PageContentModel => ({
      extractor: 'test',
      nodes: [{ el, kind: 'ai-answer', hideMode: 'hide', text, declaredLang: 'ru' }],
    });
    await filterWith(declared(''), classify);
    await filterWith(declared(RUSSIAN), classify);
    await filterWith(declared(`${RUSSIAN} ${UKRAINIAN}`), classify);
    expect(batches).toEqual([[''], [RUSSIAN]]);
    expect(el.style.display).toBe('none');
  });
});
