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
 */
import { beforeEach, describe, expect, it } from 'vitest';
import corpus from '../test/real-titles.json';
import { clearAllMarks } from './content-conceal';
import { concealedForDefaultUser } from './default-user-gate.test-utils';

const labelled = (label: string) => corpus.titles.filter((title) => title.label === label);
const textsOf = (titles: readonly { text: string }[]) => titles.map((title) => title.text);
const hiddenAtBaseline = (label: string) =>
  labelled(label).filter((title) => title.hiddenAtBaseline);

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

describe('real titles — the conceal gate', () => {
  it.each(corpus.titles)('$label, hidden: $hiddenAtBaseline — $text', async (title) => {
    expect(await concealedForDefaultUser(title.text)).toBe(title.hiddenAtBaseline);
  });
});
