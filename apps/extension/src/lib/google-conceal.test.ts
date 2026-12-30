import { beforeEach, describe, expect, it } from 'vitest';
import { buildDeclaredClassifier, classifyBySnippet, getProfiles } from '@movar/lang-detect';
import { francRung3Resolver } from '@movar/lang-detect/franc';
import type { ConcealMode } from '@movar/settings';
import type { SnippetClassifier } from './content-conceal';
import { GOOGLE_EXTRACTOR } from '@movar/page-content/google';
import { applyContentFilter } from './content-conceal';
import { testContentPresenter } from './dom.test-utils';

// Tests run franc's rung-3 directly (no background worker) so the 'unknown'
// residual behaves exactly as the in-process classifier used to.
// eslint-disable-next-line @typescript-eslint/require-await -- sync in-process classifier behind the async SnippetClassifier contract; nothing to await
const directClassify: SnippetClassifier = async (items, candidateCodes) => {
  const profiles = getProfiles([...candidateCodes]);
  const fuseDeclared = buildDeclaredClassifier(profiles);
  return items.map((it) =>
    it.declared === undefined
      ? classifyBySnippet(it.text, profiles, francRung3Resolver)
      : fuseDeclared(it.text, it.declared),
  );
};

// Bridges old blocklist-style call sites to the allowlist filter: conceal iff a
// card's detected language ∈ `blocked`. candidates = uk/ru/en; enabled =
// everything not blocked.
const FILTER_LANGS = ['uk', 'ru', 'en'];
async function runFilter(
  model: Parameters<typeof applyContentFilter>[0],
  blocked: readonly string[],
  concealMode: ConcealMode = 'curtain',
): ReturnType<typeof applyContentFilter> {
  return applyContentFilter(model, {
    candidateCodes: FILTER_LANGS,
    enabled: new Set(FILTER_LANGS.filter((c) => !blocked.includes(c))),
    classify: directClassify,
    concealMode,
    ...(concealMode === 'curtain' ? { presenter: testContentPresenter } : {}),
  });
}

function setBody(html: string): void {
  document.body.innerHTML = html;
}

// ─── Fixture builders ───────────────────────────────────────────────────────
// These mirror the *reliable* SERP structure the extractor keys on, not the
// rotating styling classes. The class on each card is deliberately a nonsense
// hash to prove extraction never depends on it.

/** One organic result card: the data-hveid logging boundary with an <h3> title
 *  link inside it — the shape every Google web result has had for years. */
function organic({
  title,
  snippet = '',
  id,
}: {
  title: string;
  snippet?: string;
  id?: string;
}): string {
  return `
    <div data-hveid="CAEQAA" class="zZrot9"${id != null && id !== '' ? ` id="${id}"` : ''}>
      <a href="https://example.com"><h3>${title}</h3></a>
      <div>${snippet}</div>
    </div>`;
}

/** Wrap result cards in the #rso results list (the stable container id). */
function rso(...cards: string[]): string {
  return `<div id="rso">${cards.join('')}</div>`;
}

/** A "People also ask" block: one related-question-pair row per question. */
function paa(questions: { q: string; id?: string }[]): string {
  const rows = questions
    .map(
      ({ q, id }) =>
        `<div class="related-question-pair"${id != null && id !== '' ? ` id="${id}"` : ''}><span>${q}</span></div>`,
    )
    .join('');
  return `<div class="people-also-ask">${rows}</div>`;
}

/** A sponsored text ad: the [data-text-ad] card with a [role="heading"] headline
 *  inside the #tads rail. `chrome` mimics Google's injected location extension
 *  (address, weekday hours) — rendered in the Ukrainian UI, and the exact text
 *  the extractor must NOT fold into the ad's language sample. */
function ad({
  headline,
  chrome = '',
  id,
}: {
  headline: string;
  chrome?: string;
  id?: string;
}): string {
  return `
    <div id="tads" role="region" aria-label="Реклама">
      <div data-text-ad="1"${id != null && id !== '' ? ` id="${id}"` : ''}>
        <a href="https://example.com"><div role="heading" aria-level="3">${headline}</div></a>
        <div>${chrome}</div>
      </div>
    </div>`;
}

beforeEach(() => {
  document.body.innerHTML = '';
});

// ─── Host matching ────────────────────────────────────────────────────────

describe('GOOGLE_EXTRACTOR.matches', () => {
  it('matches google.com', () => {
    expect(GOOGLE_EXTRACTOR.matches('google.com')).toBe(true);
  });

  it('matches www.google.com subdomain', () => {
    expect(GOOGLE_EXTRACTOR.matches('www.google.com')).toBe(true);
  });

  it('matches google.com.ua', () => {
    expect(GOOGLE_EXTRACTOR.matches('google.com.ua')).toBe(true);
  });

  it('matches google.de', () => {
    expect(GOOGLE_EXTRACTOR.matches('google.de')).toBe(true);
  });

  it('matches google.co.uk', () => {
    expect(GOOGLE_EXTRACTOR.matches('google.co.uk')).toBe(true);
  });

  it('does not match youtube.com', () => {
    expect(GOOGLE_EXTRACTOR.matches('youtube.com')).toBe(false);
  });

  it('does not match example.com', () => {
    expect(GOOGLE_EXTRACTOR.matches('example.com')).toBe(false);
  });

  it('does not match a fake google domain (notgoogle.com)', () => {
    expect(GOOGLE_EXTRACTOR.matches('notgoogle.com')).toBe(false);
  });

  // Broadened: any google.* ccTLD, not a fixed allowlist — SERP structure is
  // identical across ccTLDs, so an unlisted one filters just as well.
  it('matches an unlisted ccTLD (google.es)', () => {
    expect(GOOGLE_EXTRACTOR.matches('google.es')).toBe(true);
  });

  it('matches an unlisted two-label ccTLD (google.com.br)', () => {
    expect(GOOGLE_EXTRACTOR.matches('google.com.br')).toBe(true);
  });

  it('matches a subdomain on an unlisted ccTLD (news.google.co.jp)', () => {
    expect(GOOGLE_EXTRACTOR.matches('news.google.co.jp')).toBe(true);
  });

  it('does not match a google label buried mid-host (google.com.evil.com)', () => {
    expect(GOOGLE_EXTRACTOR.matches('google.com.evil.com')).toBe(false);
  });
});

// ─── Node extraction ──────────────────────────────────────────────────────

describe('GOOGLE_EXTRACTOR.extract — node structure', () => {
  it('extracts an organic result via the #rso <h3> → data-hveid climb', () => {
    // The card's class is a nonsense hash — extraction relies only on the
    // stable #rso + <h3> + data-hveid signals.
    setBody(
      rso(
        organic({ title: 'Some result title', snippet: 'A snippet about the result.', id: 'card' }),
      ),
    );
    const model = GOOGLE_EXTRACTOR.extract(document);
    expect(model.extractor).toBe('google');
    expect(model.nodes).toHaveLength(1);
    const node = model.nodes[0]!;
    expect(node.el.id).toBe('card');
    expect(node.el.getAttribute('data-hveid')).toBe('CAEQAA');
    expect(node.kind).toBe('result');
    expect(node.hideMode).toBe('hide');
    expect(node.text).toContain('Some result title');
    expect(node.text).toContain('A snippet about the result.');
  });

  it('produces one node per "People also ask" question (div.related-question-pair)', () => {
    setBody(
      paa([{ q: 'Для чего нужно реле напряжения?' }, { q: 'Для чого ставлять реле напруги?' }]),
    );
    const model = GOOGLE_EXTRACTOR.extract(document);
    expect(model.nodes).toHaveLength(2);
    expect(model.nodes[0]!.kind).toBe('result');
    expect(model.nodes[0]!.text).toContain('Для чего нужно реле напряжения');
  });

  it('ignores a bare <h3> with no data-hveid card (no false result)', () => {
    setBody(`<div id="rso"><h3>Orphan heading with no card</h3></div>`);
    expect(GOOGLE_EXTRACTOR.extract(document).nodes).toHaveLength(0);
  });

  it('ignores an organic card rendered outside #rso (e.g. ads, knowledge panel)', () => {
    // data-hveid + <h3> present, but not inside the #rso results list.
    setBody(organic({ title: 'Sponsored result outside #rso' }));
    expect(GOOGLE_EXTRACTOR.extract(document).nodes).toHaveLength(0);
  });

  it('collapses nested result cards to the outermost (sitelinks)', () => {
    // A main result whose sitelink sub-card carries its own data-hveid + <h3>.
    setBody(
      rso(`
        <div data-hveid="CAEQAA" id="main">
          <a href="#"><h3>Main result</h3></a>
          <div data-hveid="CAIQAA"><a href="#"><h3>Sitelink</h3></a></div>
        </div>
      `),
    );
    const model = GOOGLE_EXTRACTOR.extract(document);
    expect(model.nodes).toHaveLength(1);
    expect(model.nodes[0]!.el.id).toBe('main');
  });

  it('returns zero nodes for an empty page', () => {
    setBody('');
    expect(GOOGLE_EXTRACTOR.extract(document).nodes).toHaveLength(0);
  });

  it('produces a node per result for multiple results', () => {
    setBody(
      rso(
        organic({ title: 'Card one' }),
        organic({ title: 'Card two' }),
        organic({ title: 'Card three' }),
      ),
    );
    expect(GOOGLE_EXTRACTOR.extract(document).nodes).toHaveLength(3);
  });

  it('uses the provided root, not document', () => {
    setBody(`
      ${paa([{ q: 'Зовнішнє питання, що лежить поза областю пошуку.' }])}
      <section id="scope">${paa([{ q: 'Внутрішнє питання у межах заданої області.' }])}</section>
    `);
    const scope = document.querySelector<HTMLElement>('#scope')!;
    const model = GOOGLE_EXTRACTOR.extract(scope);
    expect(model.nodes).toHaveLength(1);
    expect(model.nodes[0]!.text).toContain('Внутрішнє питання');
  });
});

// ─── Full filter integration (extractor + applyContentFilter) ────────────

describe('GOOGLE_EXTRACTOR — applyContentFilter integration', () => {
  it('curtains a Russian organic result in curtain mode', async () => {
    setBody(
      rso(
        organic({
          title: 'Купить картину в Москве',
          snippet: 'Большой выбор картин разных стилей и эпох.',
          id: 'ru-card',
        }),
      ),
    );
    const hits = await runFilter(GOOGLE_EXTRACTOR.extract(document), ['ru']);
    expect(hits).toHaveLength(1);
    const card = document.querySelector<HTMLElement>('#ru-card')!;
    // Concealed purely via the stable signals — the card's class is a junk hash.
    expect(card.className).toBe('zZrot9');
    expect(card.style.display).toBe('');
    expect(card.getAttribute('data-movar-content-blurred')).toBe('ru');
    expect(card.querySelector('[data-movar-curtain]')).not.toBeNull();
  });

  it('hides a Russian organic result in hide mode', async () => {
    setBody(
      rso(
        organic({
          title: 'Купить картину в Москве',
          snippet: 'Большой выбор картин разных стилей и эпох.',
          id: 'ru-card',
        }),
      ),
    );
    const hits = await runFilter(GOOGLE_EXTRACTOR.extract(document), ['ru'], 'hide');
    expect(hits).toHaveLength(1);
    const card = document.querySelector<HTMLElement>('#ru-card')!;
    expect(card.style.display).toBe('none');
    expect(card.getAttribute('data-movar-hidden')).toMatch(/^content-filter:result:ru$/);
    expect(card.querySelector('[data-movar-curtain]')).toBeNull();
  });

  it('hides a Russian sponsored ad, ignoring its injected Ukrainian location chrome', async () => {
    // The ad body is Russian; Google's injected location extension (address +
    // weekday hours + visit count) is Ukrainian and would flip a whole-card
    // read. Headline-only classification keeps the verdict ru → hide.
    setBody(
      ad({
        headline: 'Электротовары — интернет-магазин качественной электрики',
        chrome:
          'вул. Прикладна, 1, Київ · Відчинено сьогодні · 09:00–19:00 понеділок вівторок середа четвер пʼятниця субота неділя Понад 100 000 відвідувань за останній місяць',
        id: 'ru-ad',
      }),
    );
    const hits = await runFilter(GOOGLE_EXTRACTOR.extract(document), ['ru'], 'hide');
    expect(hits).toHaveLength(1);
    const card = document.querySelector<HTMLElement>('#ru-ad')!;
    expect(card.style.display).toBe('none');
    expect(card.getAttribute('data-movar-hidden')).toMatch(/^content-filter:ad:ru$/);
  });

  it('hides a lang="ru" product card whose snippet slot is shifted by a thumbnail row', async () => {
    // Live regression: a Russian product/shopping result (no <h3> — its title is
    // a role="heading" div). Google embeds a thumbnail row at data-sncf="1" (the
    // snippet's usual slot) and shifts the Russian snippet to data-sncf="2". The
    // card's only Ukrainian text is Google's UI chrome — the "Люди також шукають"
    // pivots, the rich-annotation row. Classified allow-list-only, the unreachable
    // snippet yields empty text and the ru declaration drives the hide, instead of
    // the chrome flipping the verdict to uk and the card surviving.
    setBody(`
      <div id="rso"><div id="ru-product" class="zZrot9"><div lang="ru">
        <div><div data-hveid="CAEQAA">
          <div data-snf="x5WNvb"><div role="heading" aria-level="3"><span>Реле напряжения</span></div></div>
          <div data-snf="pXOgFf" data-sncf="1"><a aria-label="зображення"><img alt=""><img alt=""></a></div>
          <div data-snf="nke7rc" data-sncf="2"><div>Реле напряжения отсекатель берет на себя функцию непрерывного мониторинга сети</div></div>
          <div data-snf="mCCBcf" data-sncf="3"><div>4,8 оцінка магазину · Магазин поблизу · Безкоштовна доставка</div></div>
          <div style="grid-area:bvRFlf"><div role="heading" aria-level="4">Люди також шукають</div><a>реле відсікач напруги</a><a>купити реле напруги</a></div>
        </div></div>
      </div></div></div>
    `);
    const hits = await runFilter(GOOGLE_EXTRACTOR.extract(document), ['ru'], 'hide');
    expect(hits).toHaveLength(1);
    const card = document.querySelector<HTMLElement>('#ru-product')!;
    expect(card.style.display).toBe('none');
    expect(card.getAttribute('data-movar-hidden')).toMatch(/^content-filter:result:ru$/);
  });

  it('leaves a Ukrainian sponsored ad alone', async () => {
    setBody(ad({ headline: 'Електротовари, знижки, акції, нова електропродукція', id: 'uk-ad' }));
    const hits = await runFilter(GOOGLE_EXTRACTOR.extract(document), ['ru']);
    expect(hits).toHaveLength(0);
    expect(document.querySelector<HTMLElement>('#uk-ad')!.style.display).toBe('');
  });

  it('leaves a Ukrainian result alone', async () => {
    setBody(
      rso(
        organic({
          title: 'Купити картину в Києві',
          snippet: 'Великий вибір картин різних стилів та епох.',
          id: 'uk-card',
        }),
      ),
    );
    const hits = await runFilter(GOOGLE_EXTRACTOR.extract(document), ['ru']);
    expect(hits).toHaveLength(0);
    expect(document.querySelector<HTMLElement>('#uk-card')!.style.display).toBe('');
  });

  it('leaves an English result alone', async () => {
    setBody(
      rso(
        organic({
          title: 'Buy artwork online',
          snippet: 'A wide selection of paintings from many eras.',
          id: 'en-card',
        }),
      ),
    );
    expect(await runFilter(GOOGLE_EXTRACTOR.extract(document), ['ru'])).toHaveLength(0);
    expect(document.querySelector<HTMLElement>('#en-card')!.style.display).toBe('');
  });

  it('is idempotent — second pass returns no new hits', async () => {
    setBody(
      rso(
        organic({
          title: 'Что-то по-русски',
          snippet: 'Какой-то очень русский текст здесь.',
          id: 'ru-card',
        }),
      ),
    );
    const first = await runFilter(GOOGLE_EXTRACTOR.extract(document), ['ru']);
    const second = await runFilter(GOOGLE_EXTRACTOR.extract(document), ['ru']);
    expect(first).toHaveLength(1);
    expect(second).toHaveLength(0);
  });

  it('does not hide a result whose text is too short to classify', async () => {
    setBody(rso(organic({ title: 'Привет', id: 'card' })));
    expect(await runFilter(GOOGLE_EXTRACTOR.extract(document), ['ru'])).toHaveLength(0);
  });

  it('does nothing when ru is not in blocked', async () => {
    setBody(
      rso(
        organic({
          title: 'Купить картину в Москве',
          snippet: 'Большой выбор картин разных стилей и эпох.',
        }),
      ),
    );
    expect(await runFilter(GOOGLE_EXTRACTOR.extract(document), [])).toHaveLength(0);
    expect(await runFilter(GOOGLE_EXTRACTOR.extract(document), ['uk'])).toHaveLength(0);
  });

  it('handles multiple results and hides only Russian ones', async () => {
    setBody(
      rso(
        organic({
          title: 'Купить картину в Москве',
          snippet: 'Большой выбор картин разных стилей и эпох.',
          id: 'ru',
        }),
        organic({
          title: 'Купити картину в Києві',
          snippet: 'Великий вибір картин різних стилів та епох.',
          id: 'uk',
        }),
        organic({
          title: 'Buy artwork online',
          snippet: 'A wide selection of paintings.',
          id: 'en',
        }),
      ),
    );
    const hits = await runFilter(GOOGLE_EXTRACTOR.extract(document), ['ru']);
    expect(hits).toHaveLength(1);
    expect(document.querySelector<HTMLElement>('#ru')!.style.display).toBe('');
    expect(document.querySelector<HTMLElement>('#ru')!.dataset['movarContentBlurred']).toBe('ru');
    expect(document.querySelector<HTMLElement>('#uk')!.style.display).toBe('');
    expect(document.querySelector<HTMLElement>('#en')!.style.display).toBe('');
  });

  it('hides Russian "People also ask" questions and keeps a Ukrainian one in the same block', async () => {
    // The "Схожі запитання" accordion from a real ru→uk SERP: three Russian
    // questions and one Ukrainian. Atomic per-row filtering hides only the RU
    // ones — the Ukrainian question stays so the block remains useful.
    //
    // The first Russian question stays too. Only franc recognises it, and franc
    // no longer hides without a Russian word ending behind it
    // (docs/markerless-russian-titles.md, decision 5). The word layer is what
    // would give it a piece.
    setBody(
      paa([
        { q: 'Для чего нужно реле напряжения?', id: 'q-ru-1' },
        { q: 'Где нужно ставить реле напряжения?', id: 'q-ru-2' },
        { q: 'Какое реле напряжения выбрать для дома?', id: 'q-ru-3' },
        { q: 'Для чого ставлять реле напруги?', id: 'q-uk' },
      ]),
    );
    const hits = await runFilter(GOOGLE_EXTRACTOR.extract(document), ['ru']);
    expect(hits).toHaveLength(2);
    expect(document.querySelector<HTMLElement>('#q-ru-1')!.dataset).not.toHaveProperty(
      'movarContentBlurred',
    );
    for (const id of ['q-ru-2', 'q-ru-3']) {
      expect(document.querySelector<HTMLElement>(`#${id}`)!.style.display).toBe('');
      expect(document.querySelector<HTMLElement>(`#${id}`)!.dataset['movarContentBlurred']).toBe(
        'ru',
      );
    }
    expect(document.querySelector<HTMLElement>('#q-uk')!.style.display).toBe('');
  });
});
