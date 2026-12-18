import { beforeEach, describe, expect, it } from 'vitest';
import { GOOGLE_EXTRACTOR } from './google';
import { setBody } from './google.test-utils';

beforeEach(() => {
  document.body.innerHTML = '';
});

// ─── Host matching ────────────────────────────────────────────────────────

describe('GOOGLE_EXTRACTOR.matches', () => {
  it('matches google.com and the www host', () => {
    expect(GOOGLE_EXTRACTOR.matches('google.com')).toBe(true);
    expect(GOOGLE_EXTRACTOR.matches('www.google.com')).toBe(true);
  });

  it('matches every google ccTLD (SERP structure is identical across them)', () => {
    expect(GOOGLE_EXTRACTOR.matches('google.de')).toBe(true);
    expect(GOOGLE_EXTRACTOR.matches('google.co.uk')).toBe(true);
  });

  it('matches non-SERP google properties too (harmless — extract finds no #rso there)', () => {
    expect(GOOGLE_EXTRACTOR.matches('mail.google.com')).toBe(true);
  });

  it('does not match non-Google hosts or substring lookalikes', () => {
    expect(GOOGLE_EXTRACTOR.matches('example.com')).toBe(false);
    expect(GOOGLE_EXTRACTOR.matches('notgoogle.com')).toBe(false);
  });
});

// ─── Organic result extraction ─────────────────────────────────────────────

describe('GOOGLE_EXTRACTOR.extract — organic results', () => {
  it('anchors each #rso <h3> to its data-hveid card as a hide-mode result node', () => {
    setBody(`
      <div id="rso">
        <div data-hveid="aaa"><h3>Перший результат</h3><span>опис результату</span></div>
        <div data-hveid="bbb"><h3>Другий результат</h3></div>
      </div>
    `);
    const model = GOOGLE_EXTRACTOR.extract(document);
    expect(model.extractor).toBe('google');
    expect(model.nodes).toHaveLength(2);
    for (const node of model.nodes) {
      expect(node.kind).toBe('result');
      expect(node.hideMode).toBe('hide');
    }
    expect(model.nodes[0]!.text).toContain('Перший результат');
    expect(model.nodes[0]!.text).toContain('опис результату');
  });

  it('ignores an <h3> with no data-hveid ancestor (no card boundary to hide)', () => {
    setBody(`<div id="rso"><h3>Заголовок без картки</h3></div>`);
    expect(GOOGLE_EXTRACTOR.extract(document).nodes).toHaveLength(0);
  });

  it('ignores titles outside the #rso results list (anchor is scoped to #rso)', () => {
    setBody(`<div data-hveid="x"><h3>Поза #rso</h3></div>`);
    expect(GOOGLE_EXTRACTOR.extract(document).nodes).toHaveLength(0);
  });

  it('collapses a nested data-hveid (sitelink) into its outer result card', () => {
    setBody(`
      <div id="rso">
        <div data-hveid="outer"><h3>Зовнішній</h3>
          <div data-hveid="inner"><h3>Сайтлінк</h3></div>
        </div>
      </div>
    `);
    const model = GOOGLE_EXTRACTOR.extract(document);
    expect(model.nodes).toHaveLength(1);
    expect(model.nodes[0]!.el.getAttribute('data-hveid')).toBe('outer');
  });

  it('does not climb past the extraction root (closest walks the live tree)', () => {
    // The data-hveid card lives ABOVE the scope root; the h3 is inside it.
    // organicCardFor must reject a card that escapes the root subtree.
    setBody(
      `<div data-hveid="card"><div id="scope"><div id="rso"><h3>Заголовок</h3></div></div></div>`,
    );
    const scope = document.querySelector<HTMLElement>('#scope')!;
    expect(GOOGLE_EXTRACTOR.extract(scope).nodes).toHaveLength(0);
  });
});

// ─── Content allow-list vs injected UI-language chrome ──────────────────────

describe('GOOGLE_EXTRACTOR.extract — classifies result content, not chrome', () => {
  it('serializes only the title+snippet, excluding chrome (known or future) for free', () => {
    // Primary path: a rich result card. Being an allow-list, it drops the known
    // chrome (translate link, data-sncf="2" annotations) AND a hypothetical
    // future annotation row — so new chrome needs no ignore-list entry.
    setBody(`
      <div id="rso">
        <div data-hveid="r1">
          <h3>Заголовок результату</h3>
          <a href="https://translate.google.com/translate?u=https://example.com&sl=ru&tl=uk">Перекласти цю сторінку</a>
          <div data-sncf="1">достатньо довгий опис результату власною мовою, що впевнено перевищує поріг довжини у сто символів і веде основним шляхом</div>
          <div data-sncf="2">4,8 оцінка магазину (49 тис.) · Магазин поблизу (3,6 км) · Безкоштовна доставка</div>
          <div data-sncf="9">майбутня чужорідна анотація, якої ще немає у блок-листі</div>
        </div>
      </div>
    `);
    const text = GOOGLE_EXTRACTOR.extract(document).nodes[0]!.text;
    expect(text).toContain('Заголовок результату');
    expect(text).toContain('опис результату власною мовою');
    expect(text).not.toContain('Перекласти'); // translate link
    expect(text).not.toContain('оцінка магазину'); // data-sncf="2" annotations
    expect(text).not.toContain('майбутня чужорідна'); // unknown future chrome — excluded for free
  });

  it('falls back to whole-card-minus-chrome when the snippet anchor is missing', () => {
    // data-sncf="1" rotated away: the allow-list yields only a short title, so we
    // widen to the whole card with the KNOWN chrome (translate link, data-sncf=2)
    // pruned — recovering the body text without re-admitting the chrome.
    setBody(`
      <div id="rso">
        <div data-hveid="r1">
          <h3>Реле напряжения</h3>
          <a href="https://translate.google.com/translate?u=https://x&sl=ru&tl=uk">Перекласти цю сторінку</a>
          <div class="snippet-without-anchor">Реле напряжения отсекатель для защиты приборов в розетку, защита от скачков напряжения в сети</div>
          <div data-sncf="2">4,8 оцінка магазину (49 тис.) · Магазин поблизу · Безкоштовна доставка</div>
        </div>
      </div>
    `);
    const text = GOOGLE_EXTRACTOR.extract(document).nodes[0]!.text;
    expect(text).toContain('защиты приборов'); // body recovered via fallback
    expect(text).not.toContain('Перекласти'); // known chrome still pruned
    expect(text).not.toContain('оцінка магазину');
  });

  it('represents a shopping-result-shaped foreign result by its own content only', () => {
    // The real bug: a Russian shopping result whose only Ukrainian text is
    // Google's injected chrome. Classified on the Russian title+snippet alone.
    setBody(`
      <div id="rso">
        <div data-hveid="CCQQAA">
          <h3>Реле напряжения</h3>
          <a href="https://translate.google.com/translate?u=https://shop.example/rele&sl=ru&tl=uk">Перекласти цю сторінку</a>
          <div data-sncf="1">Реле напряжения отсекатель для защиты приборов в розетку HLP02 16А до 3500Вт. Защита от скачков напряжения.</div>
          <div data-sncf="2"><span aria-label="Оцінка 4,8 з 5">4,8</span> оцінка магазину (49 тис.) · Магазин поблизу (3,6 км) · Безкоштовна доставка</div>
        </div>
      </div>
    `);
    const text = GOOGLE_EXTRACTOR.extract(document).nodes[0]!.text;
    expect(text).not.toMatch(/Перекласти|оцінка магазину|поблизу|Безкоштовна/);
    expect(text).toContain('Реле напряжения');
    expect(text).toContain('защиты приборов');
  });
});

// ─── People-also-ask extraction ─────────────────────────────────────────────

describe('GOOGLE_EXTRACTOR.extract — People also ask', () => {
  it('emits one result node per related-question-pair row', () => {
    setBody(`
      <div class="related-question-pair">Що таке тестування?</div>
      <div class="related-question-pair">Як це працює?</div>
    `);
    const model = GOOGLE_EXTRACTOR.extract(document);
    expect(model.nodes).toHaveLength(2);
    expect(model.nodes.every((n) => n.kind === 'result' && n.hideMode === 'hide')).toBe(true);
    expect(model.nodes[0]!.text).toContain('Що таке тестування?');
  });
});

// ─── Sponsored text ads ─────────────────────────────────────────────────────

describe('GOOGLE_EXTRACTOR.extract — sponsored ads', () => {
  it('emits one hide-mode ad node per [data-text-ad] card', () => {
    setBody(`
      <div id="tads">
        <div data-text-ad="1" data-hveid="ad1">
          <div role="heading" aria-level="3"><span>Перше оголошення</span></div>
        </div>
      </div>
      <div id="bottomads">
        <div data-text-ad="1" data-hveid="ad2">
          <div role="heading" aria-level="3"><span>Друге оголошення</span></div>
        </div>
      </div>
    `);
    const model = GOOGLE_EXTRACTOR.extract(document);
    expect(model.nodes).toHaveLength(2);
    for (const node of model.nodes) {
      expect(node.kind).toBe('ad');
      expect(node.hideMode).toBe('hide');
    }
    expect(model.nodes[0]!.text).toContain('Перше оголошення');
  });

  it('classifies an ad from its headline ALONE, excluding the injected location extension', () => {
    // The real bug: a Russian ad whose Google-injected location extension
    // (address, weekday hours, visit count) is rendered in the Ukrainian Search
    // UI. Whole-card text is Ukrainian-dominant and would flip the verdict; the
    // headline-only sample stays Russian.
    setBody(`
      <div id="tads">
        <div data-text-ad="1">
          <a href="https://shop.example/">
            <div role="heading" aria-level="3"><span>Электротовары — интернет-магазин качественной электрики</span></div>
          </a>
          <div class="p4wth">Электротовары — качественная электропродукция для дома и офиса</div>
          <div class="m7Bbyf">
            <span>вул. Прикладна, 1, Київ</span>
            <span>Відчинено сьогодні · 09:00–19:00</span>
            <div>понеділок</div><div>вівторок</div><div>середа</div><div>четвер</div>
            <div>пʼятниця</div><div>субота</div><div>неділя</div>
            <div>Понад 100 000 відвідувань за останній місяць</div>
          </div>
        </div>
      </div>
    `);
    const text = GOOGLE_EXTRACTOR.extract(document).nodes[0]!.text;
    expect(text).toContain('качественной электрики'); // Russian headline
    expect(text).not.toContain('Прикладна'); // injected address
    expect(text).not.toContain('Відчинено'); // injected opening hours
    expect(text).not.toContain('відвідувань'); // injected visit count
    expect(text).not.toContain('электропродукция'); // description has no durable anchor — not sampled
  });

  it('fails open when the headline is absent (empty text → kept, never a whole-card read)', () => {
    // No [role="heading"] to anchor on: the allow-list yields nothing and — with
    // no whole-card fallback — the ad's localized chrome stays out. Empty text
    // classifies as unknown downstream, so the ad is kept rather than mislabelled.
    setBody(`
      <div id="tads">
        <div data-text-ad="1">
          <div class="m7Bbyf"><span>вул. Прикладна, 1, Київ</span></div>
        </div>
      </div>
    `);
    const model = GOOGLE_EXTRACTOR.extract(document);
    expect(model.nodes).toHaveLength(1);
    expect(model.nodes[0]!.kind).toBe('ad');
    expect(model.nodes[0]!.text).toBe('');
  });

  it('matches ads by attribute presence, not the "1" value', () => {
    setBody(`
      <div data-text-ad data-hveid="ad0">
        <div role="heading" aria-level="3"><span>Оголошення без значення</span></div>
      </div>
    `);
    const model = GOOGLE_EXTRACTOR.extract(document);
    expect(model.nodes).toHaveLength(1);
    expect(model.nodes[0]!.kind).toBe('ad');
  });
});

// ─── Sponsored product tiles («Рекламовані товари») ─────────────────────────

const tile = (pos: number, title: string, merchant: string) => `
  <div data-pla-slot-pos="${pos}" data-offer-id="offer${pos}">
    <a href="/aclk?x=${pos}"></a>
    <div>
      <div role="heading"><div>${title}</div></div>
      <div><span>1 499,00 грн</span></div>
      <div data-atc-merchant="true"><div>${merchant}</div></div>
    </div>
  </div>`;

describe('GOOGLE_EXTRACTOR.extract — sponsored product tiles', () => {
  it('emits one ad node per tile, never the carousel container itself', () => {
    setBody(`
      <div id="atvcap">
        <div data-pla="1" data-pla-slot="4">
          <g-scrolling-carousel>
            <div>
              ${tile(1, 'Автоматичний вогнегасник AFO', 'Prom')}
              ${tile(2, 'Автоматический порошковый вогнегасник', 'joypoint.ua')}
            </div>
          </g-scrolling-carousel>
        </div>
      </div>
      <div id="rso"><div data-hveid="aaa"><h3>Результат</h3></div></div>
    `);
    const model = GOOGLE_EXTRACTOR.extract(document);
    const ads = model.nodes.filter((n) => n.kind === 'ad');
    expect(ads).toHaveLength(2);
    const carousel = document.querySelector('[data-pla]')!;
    expect(model.nodes.some((n) => n.el === carousel || n.el.contains(carousel))).toBe(false);
    expect(ads.map((n) => n.el.getAttribute('data-pla-slot-pos'))).toEqual(['1', '2']);
  });

  it('classifies a tile on its title alone — price and merchant stay out of the sample', () => {
    setBody(`
      <div data-pla="1">${tile(1, 'Автоматический порошковый вогнегасник', 'Магазин')}</div>
    `);
    const [node] = GOOGLE_EXTRACTOR.extract(document).nodes;
    expect(node!.text).toBe('Автоматический порошковый вогнегасник');
    expect(node!.text).not.toContain('грн');
    expect(node!.text).not.toContain('Магазин');
  });

  it('fails open when the tile has no heading (empty text → kept)', () => {
    setBody(`<div data-pla="1"><div data-pla-slot-pos="1"><span>1 303,00 грн</span></div></div>`);
    const [node] = GOOGLE_EXTRACTOR.extract(document).nodes;
    expect(node!.kind).toBe('ad');
    expect(node!.text).toBe('');
  });

  it('ignores a slot-pos element outside a data-pla carousel', () => {
    setBody(`<div data-pla-slot-pos="1"><div role="heading">Заголовок</div></div>`);
    expect(GOOGLE_EXTRACTOR.extract(document).nodes).toHaveLength(0);
  });
});

// ─── Empty / non-SERP pages ─────────────────────────────────────────────────

describe('GOOGLE_EXTRACTOR.extract — no results', () => {
  it('returns zero nodes on a page with no #rso results and no PAA', () => {
    setBody(`<div id="searchform"><input name="q" /></div>`);
    const model = GOOGLE_EXTRACTOR.extract(document);
    expect(model.extractor).toBe('google');
    expect(model.nodes).toHaveLength(0);
  });
});
