import { describe, expect, it, vi } from 'vitest';
import { findLanguagePickers } from '@movar/lang-pickers/extract';
import {
  setBody,
  setup001ComUaPicker,
  setupStlsStorePicker,
  getTooltipHosts,
} from '@movar/lang-pickers/picker.test-utils';
import { filterWithTestPresenter as filterPickers } from './picker-filter.test-utils';
import { detachAllTooltips } from './tooltip';
import { trustedClick } from '../test/trusted-click';

/** Assert that the '#picker' container was left fully visible and uncurtained
 *  after a blocked-mode filterPickers call. */
function expectPickerUncurtained(): void {
  const container = document.querySelector<HTMLElement>('#picker')!;
  expect(container.style.display).toBe('');
  expect(container.previousElementSibling).toBeNull();
}

describe('filterPickers — survivor hover tooltip', () => {
  // Every surviving classified link in a picker where Movar hid something
  // gets a shadow-rooted tooltip (host appended to document.body, marked
  // `data-movar-tooltip`). The tooltip carries title + body listing
  // endonyms + a "Show hidden options" action that restores the picker
  // in place.

  it('attaches one tooltip host per surviving link in a multi-survivor picker', () => {
    setBody(`
      <div id="picker">
        <a id="en" href="/en/x">EN</a>
        <a id="ua" href="/ua/x">UA</a>
        <a id="ru" href="/ru/x">RU</a>
      </div>
    `);
    filterPickers(findLanguagePickers(), ['ru']);
    // Two visible links → two tooltip hosts.
    expect(getTooltipHosts()).toHaveLength(2);
  });

  it('attaches a tooltip on the surviving 001.com.ua active-language span', () => {
    setup001ComUaPicker({ ruLinkId: 'ru-link' });
    filterPickers(findLanguagePickers(), ['ru']);
    expect(getTooltipHosts()).toHaveLength(1);
    const shadow = getTooltipHosts()[0]!.shadowRoot!;
    // Endonym for Russian appears in the body of the tooltip.
    expect(shadow.querySelector('.body')?.textContent.toLowerCase()).toContain('русск');
  });

  it('lists every currently-hidden language in original picker order', () => {
    setBody(`
      <div id="picker">
        <a id="ua" href="/ua/x">UA</a>
        <a id="ru" href="/ru/x">RU</a>
        <a id="de" href="/de/x">DE</a>
      </div>
    `);
    filterPickers(findLanguagePickers(), ['ru', 'de']);
    const shadow = getTooltipHosts()[0]!.shadowRoot!;
    const bodyText = (shadow.querySelector('.body')?.textContent ?? '').toLowerCase();
    expect(bodyText).toContain('русск');
    expect(bodyText).toContain('deutsch');
    expect(bodyText.indexOf('русск')).toBeLessThan(bodyText.indexOf('deutsch'));
  });

  it('the action button restores the picker in place (per-picker scope)', () => {
    setBody(`
      <div id="picker">
        <a id="ua" href="/ua/x">UA</a>
        <a id="ru" href="/ru/x">RU</a>
      </div>
    `);
    filterPickers(findLanguagePickers(), ['ru']);
    const ru = document.querySelector<HTMLAnchorElement>('#ru')!;
    expect(ru.style.display).toBe('none');
    // Force-open the tooltip so the action button is reachable.
    const ua = document.querySelector<HTMLAnchorElement>('#ua')!;
    (ua as HTMLElement).focus();
    const action = getTooltipHosts()[0]!.shadowRoot!.querySelector<HTMLButtonElement>('.action')!;
    trustedClick(action);
    // Hidden link is back, container is marked restored, tooltip is gone.
    expect(ru.style.display).toBe('');
    expect(ru.hasAttribute('data-movar-hidden')).toBe(false);
    const container = document.querySelector<HTMLElement>('#picker')!;
    expect(container.hasAttribute('data-movar-restored')).toBe(true);
    expect(getTooltipHosts()).toHaveLength(0);
  });

  it('subsequent filterPickers calls skip a restored container', () => {
    // MutationObserver re-firing must not undo a per-picker restore.
    setBody(`
      <div id="picker">
        <a id="ua" href="/ua/x">UA</a>
        <a id="ru" href="/ru/x">RU</a>
      </div>
    `);
    filterPickers(findLanguagePickers(), ['ru']);
    const ua = document.querySelector<HTMLAnchorElement>('#ua')!;
    (ua as HTMLElement).focus();
    trustedClick(getTooltipHosts()[0]!.shadowRoot!.querySelector<HTMLButtonElement>('.action')!);

    // Re-run the filter — equivalent to a MutationObserver tick.
    filterPickers(findLanguagePickers(), ['ru']);
    const ru = document.querySelector<HTMLAnchorElement>('#ru')!;
    expect(ru.style.display).toBe('');
    expect(ru.hasAttribute('data-movar-hidden')).toBe(false);
  });

  it('replaces text-divider marker spans with original text on per-picker restore', () => {
    // spizhenko-style picker, RU blocked. After filterPickers, the "UA | "
    // and " | " text nodes are wrapped in text-divider spans. After the
    // user clicks "Show hidden options" on a surviving link's tooltip,
    // the marker spans should be gone and the original text nodes back
    // in their place — the picker container is byte-for-byte what the
    // site rendered.
    const NBSP = ' ';
    setBody(
      `<div id="picker">UA${NBSP}|${NBSP}<a id="ru" href="https://e.com/ru">RU</a>${NBSP}|${NBSP}<a id="en" href="https://e.com/en">EN</a></div>`,
    );
    filterPickers(findLanguagePickers(), ['ru']);

    const container = document.querySelector<HTMLElement>('#picker')!;
    // Sanity-check the filtered state.
    expect(container.querySelectorAll('[data-movar-kind="text-divider"]')).toHaveLength(2);

    // Click "Show hidden options" on EN's survivor tooltip.
    const en = document.querySelector<HTMLAnchorElement>('#en')!;
    en.focus();
    trustedClick(getTooltipHosts()[0]!.shadowRoot!.querySelector<HTMLButtonElement>('.action')!);

    // Marker spans are gone; original text nodes are back.
    expect(container.querySelectorAll('[data-movar-kind="text-divider"]')).toHaveLength(0);
    const nodeShape = [...container.childNodes].map((n) =>
      n.nodeType === Node.TEXT_NODE
        ? `text:${n.nodeValue ?? ''}`
        : `el:${(n as HTMLElement).tagName.toLowerCase()}`,
    );
    expect(nodeShape).toEqual([`text:UA${NBSP}|${NBSP}`, 'el:a', `text:${NBSP}|${NBSP}`, 'el:a']);
  });

  it('restores hidden delimiters and trimmed text inside the picker', () => {
    // 001.com.ua style: active-language span with trimmed separator text.
    // After in-place restore, the span's original text is reinstated and
    // the data-movar-original-text attribute is removed.
    setup001ComUaPicker({ ruLinkId: 'ru-link' });
    const activeSpan = document.querySelector<HTMLSpanElement>('#header-languages > span')!;
    // Capture the original text before filtering (contains non-breaking spaces from &nbsp;).
    const originalText = activeSpan.textContent;
    expect(originalText).toContain('UA');
    expect(originalText).toContain('|');
    filterPickers(findLanguagePickers(), ['ru']);
    // Span text was trimmed to 'UA'.
    expect(activeSpan.textContent).toBe('UA');
    expect(activeSpan.getAttribute('data-movar-original-text')).toBe(originalText);
    // Open + click restore on the UA-span tooltip.
    activeSpan.focus();
    trustedClick(getTooltipHosts()[0]!.shadowRoot!.querySelector<HTMLButtonElement>('.action')!);
    // Original text is restored and the snapshot attribute is cleared.
    expect(activeSpan.textContent).toBe(originalText);
    expect(activeSpan.hasAttribute('data-movar-original-text')).toBe(false);
  });

  it('leaves no listeners behind after repeated passes and a page-wide detach', () => {
    setBody(`
      <div id="picker">
        <a id="ua" href="/ua/x">UA</a>
        <a id="ru" href="/ru/x">RU</a>
        <a id="de" href="/de/x">DE</a>
      </div>
    `);
    const targets: EventTarget[] = [document.querySelector('#ua')!, document, globalThis];
    const added = targets.map((target) => vi.spyOn(target, 'addEventListener'));
    const removed = targets.map((target) => vi.spyOn(target, 'removeEventListener'));
    const countOf = (spies: typeof added | typeof removed): number[] =>
      spies.map((spy) => spy.mock.calls.length);

    filterPickers(findLanguagePickers(), ['ru']);
    const afterFirstPass = countOf(added);
    filterPickers(findLanguagePickers(), ['ru']);
    // Nothing new to explain, so nothing is wired again.
    expect(countOf(added)).toEqual(afterFirstPass);

    // One more language to name rebuilds the tooltip.
    filterPickers(findLanguagePickers(), ['ru', 'de']);
    detachAllTooltips();
    expect(countOf(added)[0]).toBeGreaterThan(afterFirstPass[0]!);
    expect(countOf(removed)).toEqual(countOf(added));
    vi.restoreAllMocks();
  });

  it('does not attach a tooltip when nothing was hidden', () => {
    setBody(`
      <div id="picker">
        <a id="ua" href="/ua/x">UA</a>
        <a id="en" href="/en/x">EN</a>
      </div>
    `);
    filterPickers(findLanguagePickers(), ['ru']);
    expect(getTooltipHosts()).toHaveLength(0);
  });
});

describe('filterPickers — the container always stays visible', () => {
  // The picker just loses its blocked entries — even a single surviving link
  // stays visible as a normal picker.

  it('leaves container visible when one survivor remains after blocking', () => {
    setBody(`
      <div id="picker">
        <a id="ua" href="/ua/x">UA</a>
        <a id="ru" href="/ru/x">RU</a>
      </div>
    `);
    const result = filterPickers(findLanguagePickers(), ['ru']);
    expect(result.map((l) => l.language)).toEqual(['ru']);
    expectPickerUncurtained();
  });

  it('leaves the stls.store picker visible, hiding only its RU entry', () => {
    // The reported site, end to end: seed → classify → hide. One survivor,
    // and it stays a normal picker — the tooltip is the only Movar surface.
    setupStlsStorePicker();
    const result = filterPickers(findLanguagePickers(), ['ru']);
    expect(result.map((l) => l.language)).toEqual(['ru']);
    const container = document.querySelector<HTMLElement>('#lang-switcher')!;
    expect(container.style.display).toBe('');
    expect(container.previousElementSibling).toBeNull();
    expect(document.querySelector<HTMLElement>('#ru')!.style.display).toBe('none');
    expect(document.querySelector<HTMLElement>('#ua')!.style.display).toBe('');
  });

  it('leaves container visible even when ALL languages are blocked (zero survivors)', () => {
    // Page is EN, picker offers EN/RU, user blocks both. The (now empty)
    // container stays — the consent wall handles the real consent-and-bypass
    // UX when the user actively tries to switch.
    setBody(`
      <div id="picker">
        <a id="en" href="/en/x">EN</a>
        <a id="ru" href="/ru/x">RU</a>
      </div>
    `);
    const result = filterPickers(findLanguagePickers(), ['en', 'ru']);
    expect(result.map((l) => l.language)).toEqual(['en', 'ru']);
    expectPickerUncurtained();
  });
});

function byId(id: string): HTMLElement {
  return document.querySelector<HTMLElement>(`#${id}`)!;
}

describe('filterPickers — survivor tooltip names each hidden language once', () => {
  it('lists a language once even when two of its entries are hidden', () => {
    // Discovery dedups regional variants, but a caller that hands over both
    // `ru-RU` and `ru-UA` entries in `links` must still get one "Русский" in the
    // tooltip, not two.
    setBody(`
      <div id="picker"><a id="ua" href="/uk/x">UA</a><a id="ru-ru" href="/ru-ru/x">RU</a
      ><a id="ru-ua" href="/ru-ua/x">RU (UA)</a></div>
    `);
    const links = [
      { el: byId('ua'), language: 'uk' as const },
      { el: byId('ru-ru'), language: 'ru' as const },
      { el: byId('ru-ua'), language: 'ru' as const },
    ];
    const container = byId('picker');

    filterPickers([{ container, links, allLinks: links, layout: 'inline' }], ['ru']);

    expect(byId('ru-ru').style.display).toBe('none');
    expect(byId('ru-ua').style.display).toBe('none');
    const body =
      getTooltipHosts()[0]!.shadowRoot!.querySelector('.body')?.textContent.toLowerCase() ?? '';
    expect(body.match(/русск/g)).toHaveLength(1);
  });
});
