import { describe, expect, it } from 'vitest';
import { findLanguagePickers } from '@movar/lang-pickers/extract';
import { setBody, setup001ComUaPicker } from '@movar/lang-pickers/picker.test-utils';
import { filterWithTestPresenter as filterPickers } from './picker-filter.test-utils';

describe('filterPickers — blocked languages', () => {
  it('hides every blocked language and reports each', () => {
    setBody(`
      <div id="picker">
        <a id="ua" href="/ua/x">UA</a>
        <a id="en" href="/en/x">EN</a>
        <a id="ru" href="/ru/x">RU</a>
        <a id="de" href="/de/x">DE</a>
      </div>
    `);
    const result = filterPickers(findLanguagePickers(), ['ru', 'de']);
    expect(result.map((l) => l.language).toSorted()).toEqual(['de', 'ru']);
    expect(document.querySelector<HTMLElement>('#ua')!.style.display).toBe('');
    expect(document.querySelector<HTMLElement>('#en')!.style.display).toBe('');
    expect(document.querySelector<HTMLElement>('#ru')!.style.display).toBe('none');
    expect(document.querySelector<HTMLElement>('#de')!.style.display).toBe('none');
  });

  it('leaves the 001.com.ua picker standing with its one surviving entry', () => {
    // The user chose what to block; what survives, even a single entry, is what
    // they agreed to see, so the container is never taken away.
    setup001ComUaPicker({ ruLinkId: 'ru-link' });
    filterPickers(findLanguagePickers(), ['ru']);
    expect(document.querySelector<HTMLAnchorElement>('#ru-link')!.style.display).toBe('none');
    const container = document.querySelector<HTMLElement>('#header-languages')!;
    expect(container.style.display).toBe('');
    expect(container.previousElementSibling).toBeNull();
  });

  it('is idempotent across repeated calls', () => {
    setBody(`
      <div id="picker">
        <a id="ua" href="/ua/x">UA</a>
        <a id="ru" href="/ru/x">RU</a>
      </div>
    `);
    const first = filterPickers(findLanguagePickers(), ['ru']);
    const second = filterPickers(findLanguagePickers(), ['ru']);
    expect(first).toHaveLength(1);
    expect(second).toHaveLength(0);
  });

  it('does NOT treat a same-language cluster as a picker (Google SERP hl=uk propagation)', () => {
    // Google search results carry ?hl=uk on EVERY internal link, so every
    // anchor in a result block classifies as "uk". That cluster is not a
    // language picker — picker semantics require a CHOICE between languages.
    setBody(`
      <div id="results">
        <a href="https://www.google.com/url?q=https://x.com&amp;hl=uk">Result A</a>
        <a href="https://www.google.com/url?q=https://y.com&amp;hl=uk">Result B</a>
        <a href="https://www.google.com/url?q=https://z.com&amp;hl=uk">Result C</a>
      </div>
    `);
    const pickers = findLanguagePickers();
    expect(pickers).toHaveLength(0);
    expect(filterPickers(pickers, ['ru'])).toHaveLength(0);
    // No curtain should be attached.
    expect(document.querySelector('[data-movar-curtain]')).toBeNull();
  });

  it('finds the real picker and ignores a same-language cluster on the same page', () => {
    // Mirrors the actual production shape that surfaced the bug: a Google SERP
    // where every result link carries ?hl=uk (false-positive cluster), PLUS
    // a legitimate language switcher in the header. Detection must isolate
    // the real picker and leave the result block untouched.
    setBody(`
      <header>
        <div id="lang-picker">
          <a href="?hl=uk">UA</a>
          <a href="?hl=en">EN</a>
          <a href="?hl=ru">RU</a>
        </div>
      </header>
      <main>
        <div id="results">
          <a href="/url?q=https://a.com&amp;hl=uk">Result A</a>
          <a href="/url?q=https://b.com&amp;hl=uk">Result B</a>
          <a href="/url?q=https://c.com&amp;hl=uk">Result C</a>
        </div>
      </main>
    `);
    const pickers = findLanguagePickers();
    expect(pickers.map((p) => p.container.id)).toEqual(['lang-picker']);

    filterPickers(pickers, ['ru']);
    const results = document.querySelector<HTMLElement>('#results')!;

    // The real picker loses its Russian entry.
    expect(
      [...document.querySelectorAll<HTMLElement>('#lang-picker a')].map((a) => a.style.display),
    ).toEqual(['', '', 'none']);

    // Result block is untouched — no curtain, no display:none.
    expect(results.style.display).toBe('');
    expect(results.previousElementSibling).toBeNull();
    expect(document.querySelector('[data-movar-curtain]')).toBeNull();
  });
});

describe('filterPickers — tolerated languages', () => {
  it('does not hide a non-blocked language that is also outside priority', () => {
    // User has priority=['uk','en'] and blocked=['ru']. A picker with UA/EN/PL/RU
    // should keep PL visible (Polish is not in priority but the user did not
    // ask for it to be blocked either).
    setBody(`
      <div id="picker">
        <a id="ua" href="/ua/x">UA</a>
        <a id="en" href="/en/x">EN</a>
        <a id="pl" href="/pl/x">PL</a>
        <a id="ru" href="/ru/x">RU</a>
      </div>
    `);
    const result = filterPickers(findLanguagePickers(), ['ru']);
    const hidden = result.map((l) => l.language);
    expect(hidden).toEqual(['ru']);
    expect(document.querySelector<HTMLElement>('#pl')!.style.display).toBe('');
  });
});

describe('filterPickers — useless delimiter cleanup', () => {
  // Stranded `|`, `·`, and explicit divider spans are visual noise once the
  // language link they bracket is hidden.

  it('hides an explicit divider span between two visible-then-hidden links (electrica-shop)', () => {
    setBody(`
      <ul>
        <li id="header-languages">
          <a href="/ua/x" class="ua-link" title="Украинский язык">українською</a>
          <span class="divider">&nbsp;</span>
          <span class="ru-link" title="Русский язык">по-русски</span>
        </li>
      </ul>
    `);
    filterPickers(findLanguagePickers(), ['ru']);
    expect(document.querySelector<HTMLElement>('.ru-link')!.style.display).toBe('none');
    const divider = document.querySelector<HTMLElement>('.divider')!;
    expect(divider.style.display).toBe('none');
    expect(divider.getAttribute('data-movar-hidden')).toBe('useless-delimiter');
  });

  it('hides the trailing divider when the last link is hidden', () => {
    // EN | UA | RU → block RU → "EN | UA" (only the divider before RU hides).
    setBody(`
      <div id="picker">
        <a id="en" href="/en/x">EN</a>
        <span class="sep">|</span>
        <a id="ua" href="/ua/x">UA</a>
        <span class="sep">|</span>
        <a id="ru" href="/ru/x">RU</a>
      </div>
    `);
    filterPickers(findLanguagePickers(), ['ru']);
    const seps = document.querySelectorAll<HTMLElement>('.sep');
    expect(seps[0]!.style.display).toBe(''); // EN | UA — both visible, keep
    expect(seps[1]!.style.display).toBe('none'); // UA | RU — RU hidden, hide
  });

  it('hides the leading divider when the first link is hidden', () => {
    // EN | UA | RU → block EN → "UA | RU".
    setBody(`
      <div id="picker">
        <a id="en" href="/en/x">EN</a>
        <span class="sep">|</span>
        <a id="ua" href="/ua/x">UA</a>
        <span class="sep">|</span>
        <a id="ru" href="/ru/x">RU</a>
      </div>
    `);
    filterPickers(findLanguagePickers(), ['en']);
    const seps = document.querySelectorAll<HTMLElement>('.sep');
    expect(seps[0]!.style.display).toBe('none'); // EN | UA — EN hidden, hide
    expect(seps[1]!.style.display).toBe(''); // UA | RU — both visible, keep
  });

  it('hides both dividers around a middle hidden link', () => {
    // EN | UA | RU → block UA → "EN  RU" with both dividers hidden.
    setBody(`
      <div id="picker">
        <a id="en" href="/en/x">EN</a>
        <span class="sep">|</span>
        <a id="ua" href="/ua/x">UA</a>
        <span class="sep">|</span>
        <a id="ru" href="/ru/x">RU</a>
      </div>
    `);
    filterPickers(findLanguagePickers(), ['uk']);
    const seps = document.querySelectorAll<HTMLElement>('.sep');
    expect(seps[0]!.style.display).toBe('none');
    expect(seps[1]!.style.display).toBe('none');
  });

  it('detects bare-text dividers (span containing only "·" or "|")', () => {
    // No "divider" class, just a leaf element whose text is pure separator.
    setBody(`
      <div id="picker">
        <a id="ua" href="/ua/x">UA</a>
        <span class="bullet">·</span>
        <a id="ru" href="/ru/x">RU</a>
      </div>
    `);
    filterPickers(findLanguagePickers(), ['ru']);
    expect(document.querySelector<HTMLElement>('.bullet')!.style.display).toBe('none');
  });

  it('leaves dividers alone when no links were hidden', () => {
    // Cheap-path guarantee: a no-op filter must not touch the dividers.
    setBody(`
      <div id="picker">
        <a id="ua" href="/ua/x">UA</a>
        <span class="sep">|</span>
        <a id="ru" href="/ru/x">RU</a>
      </div>
    `);
    filterPickers(findLanguagePickers(), []);
    expect(document.querySelector<HTMLElement>('.sep')!.style.display).toBe('');
  });

  it('does not classify a content span whose text is not pure-separator', () => {
    // Defensive: a span like "(beta)" or "3 languages" sitting in a picker
    // container should never be classified as a divider, even if a
    // neighbouring link is hidden.
    setBody(`
      <div id="picker">
        <a id="ua" href="/ua/x">UA</a>
        <span class="info">(beta)</span>
        <a id="ru" href="/ru/x">RU</a>
      </div>
    `);
    filterPickers(findLanguagePickers(), ['ru']);
    expect(document.querySelector<HTMLElement>('.info')!.style.display).toBe('');
  });
});
