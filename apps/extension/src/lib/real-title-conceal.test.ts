/**
 * Real product and video titles through the real conceal gate: the ship gate of
 * docs/markerless-russian-titles.md, decision 6.
 *
 * The titles in `src/test/real-titles.json` are byte-exact copies (runs of
 * whitespace collapsed, as a browser renders them). They were collected on
 * 2026-12-30, before any word ending was written, by a fixed rule and not by
 * eye: from each shop listing, every other product of its Ukrainian page and the
 * products between those from its Russian page, up to seven each; from each
 * video listing, the first six to eight. Only titles with no Cyrillic word of
 * three letters were passed over.
 *
 * `basis` says how the label was established:
 *   - `page-pair`: the shop's other language version spells the same product
 *     differently, so the page version labels it.
 *   - `page-version`: labelled by page version; the product was not on the other
 *     version's listing, so there was nothing to compare.
 *   - `read`: labelled by reading it: every video title, and shop titles whose
 *     text is plainly not in the language of the page that carried them. Read as
 *     `unclear` when every Cyrillic word in it is good Ukrainian and good
 *     Russian («Кабель»), whichever page carried it.
 *   - `same-in-both`: both versions spell it the same, so it is `unclear`, waits
 *     for the owner's label and is not counted.
 *
 * `hiddenAtBaseline` is what 1.11.0 did with the title. It is a record, not a
 * wish: a Ukrainian title hidden there is a known wrong hide, named below. Never
 * edit, relabel or drop a title to make a change pass.
 *
 * What the gate does differently today is listed title by title in this file, so
 * a change that moves one more title has to name it.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import corpus from '../test/real-titles.json';
import { clearAllMarks } from './content-conceal';
import { concealedForDefaultUser } from './default-user-gate.test-utils';

const labelled = (label: string) => corpus.titles.filter((title) => title.label === label);
const textsOf = (titles: readonly { text: string }[]) => titles.map((title) => title.text);
const hiddenAtBaseline = (label: string) =>
  labelled(label).filter((title) => title.hiddenAtBaseline);

/** Russian titles 1.11.0 showed, hidden now on word endings and curated words:
 *  two of them (rung 2c), or one behind franc. */
const HIDDEN_SINCE_BASELINE: ReadonlySet<string> = new Set([
  'Аккумуляторная угловая шлифмашина STROMO AGA-216',
  'Аккумуляторная угловая шлифмашина Procraft PWA-220 (032201)',
  'Шумоизоляция Авто ACOUSTICS XTREME X3 Толщина 3 мм, Лист 50х70 см Обесшумка Виброизоляция Шумка',
  'Шумоизоляция Авто ACOUSTICS XTREME X2 Толщина 2 мм, Лист 50х70 см Обесшумка Виброизоляция Шумка',
  'Игровой набор с куклой LOL Surprise Зимний стиль (433965)',
  "Мягкая игрушка HW Рождественская Мистер Печивко 29 см коричневый DT261026-11,5'",
  'Шуба норковая женская прямого крою с воротником апаш',
  'Щетка для ногтей с кольцом круглая (Черная) RichColor (376999906)',
  'Кофе с шоколадом! стойкость! тестер, парфюмерия, парфюмированная вода chocolate greedy montale No Brand (361893280)',
  'Знакомство с гладильной системой Tefal IXEO QT1020',
  // Since the word layer:
  'Угловая шлифмашина AEG WS13-125SXE (4935451309)',
  'Угловая шлифмашина Metabo WQ 1100-125 (610035000)',
  'Набор инструментов Intertool STORM 1/4" 46 ед. Cr-V (ET-8046)',
  'Cантехнические клещи Knipex Cobra (87 01 250)',
  'Свеча зажигания SKODA/Fiat/Ford/Mersedes124 /Daewoo/Nissan/Renault/Peugeot 1.6-2.8 16 клап.(Пр-во DENSO) K20TT',
  'Свеча зажигания DENSO 3145 K20PR-U (138651)',
  'Шуба куртка женская т. шоколад из натурального полированного мутона Автоледи р. 44 T-LUX',
  'Шуба из натурального меха норки с капюшоном, длина 100 см. Цвет мокко',
  'Belov Крем для лица для сухой кожи с конским жиром Horse oil Moods 70 гр — Крем, Таиланд',
  'Шампунь Head & Shoulders Основной уход 800 мл',
  'Евро комплект постельного белья Бязь 200x220 Н0179',
  'Евро комплект постельного белья Бязь 200x220 Н0094',
  'Samsung Gear VR - обзор очков виртуальной реальности',
]);

/** Titles 1.11.0 hid on franc alone, shown now because no Russian word or ending
 *  backs it.
 *  The first is the wrong hide of a Ukrainian title; the Russian ones are the
 *  price of ending it (decision 5). */
const SHOWN_SINCE_BASELINE: ReadonlySet<string> = new Set([
  'Прожектор AllTop з датчиком руху 0860B100-01 (10340010)',
  'Угольник-транспортир метрический Milwaukee 4932472124',
  'Конструктор Robotime Rolife 3D Мерцающий рождественский домик (DS036)',
  'Haval H2: Китайский Sportage? Тест-драйв Хавейл Н2',
]);

/** Whether the gate hides the title today: the baseline plus the lists above. */
const hiddenToday = ({ text, hiddenAtBaseline: before }: (typeof corpus.titles)[number]) =>
  before ? !SHOWN_SINCE_BASELINE.has(text) : HIDDEN_SINCE_BASELINE.has(text);

beforeEach(() => {
  document.body.innerHTML = '';
  clearAllMarks(document);
});

describe('real titles — the corpus', () => {
  it('holds about 200 titles per language, none twice', () => {
    expect(labelled('uk')).toHaveLength(233);
    expect(labelled('ru')).toHaveLength(220);
    expect(labelled('unclear')).toHaveLength(30);
    expect(new Set(textsOf(corpus.titles)).size).toBe(corpus.titles.length);
  });

  it('records the Ukrainian titles hidden at the baseline', () => {
    // franc alone, at 0.249 against its 0.22 bar.
    expect(textsOf(hiddenAtBaseline('uk'))).toEqual([
      'Прожектор AllTop з датчиком руху 0860B100-01 (10340010)',
    ]);
  });

  it('records how many Russian titles were hidden at the baseline', () => {
    expect(hiddenAtBaseline('ru')).toHaveLength(150);
  });
});

describe('real titles — the ship gate, against 1.11.0', () => {
  it('hides no Ukrainian title that was visible', () => {
    const newlyHidden = labelled('uk').filter((t) => hiddenToday(t) && !t.hiddenAtBaseline);
    expect(textsOf(newlyHidden)).toEqual([]);
  });

  it('hides more Russian titles', () => {
    expect(labelled('ru').filter((title) => hiddenToday(title))).toHaveLength(170);
    expect(hiddenAtBaseline('ru')).toHaveLength(150);
  });

  it('lists only titles that are in the corpus', () => {
    const known = new Set(textsOf(corpus.titles));
    const listed = [...HIDDEN_SINCE_BASELINE, ...SHOWN_SINCE_BASELINE];
    expect(listed.filter((text) => !known.has(text))).toEqual([]);
  });
});

describe('real titles — the conceal gate', () => {
  it.each(corpus.titles.map((title) => ({ ...title, hidden: hiddenToday(title) })))(
    '$label, hidden: $hidden — $text',
    async ({ text, hidden }) => {
      expect(await concealedForDefaultUser(text)).toBe(hidden);
    },
  );
});
