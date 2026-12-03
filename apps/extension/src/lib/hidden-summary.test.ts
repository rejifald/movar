import { afterEach, describe, expect, it } from 'vitest';
import { buildHiddenSummary } from './hidden-summary';

const PAGE = 'https://example.com/page';

afterEach(() => {
  document.body.innerHTML = '';
});

describe('buildHiddenSummary', () => {
  it('reports an empty summary for a pristine page, threading pageLang + userOverride through', () => {
    expect(
      buildHiddenSummary(document, {
        url: PAGE,
        pageLang: 'uk',
        userOverride: false,
        switchSuppressed: false,
      }),
    ).toEqual({
      languages: [],
      containers: 0,
      feedCurtained: 0,
      feedHidden: 0,
      pageLang: 'uk',
      userOverride: false,
      switchSuppressed: false,
      url: PAGE,
    });
  });

  it('collects sorted, de-duplicated languages from "not-in-priority" hidden picker items', () => {
    document.body.innerHTML = `
      <a data-movar-hidden="not-in-priority" href="/ru/x" hreflang="ru">ru</a>
      <a data-movar-hidden="not-in-priority" href="/ru/y" hreflang="ru">ru again</a>
      <a data-movar-hidden="not-in-priority" href="/uk/x" hreflang="uk">uk</a>
    `;
    expect(
      buildHiddenSummary(document, {
        url: PAGE,
        pageLang: null,
        userOverride: false,
        switchSuppressed: false,
      }).languages,
    ).toEqual(['ru', 'uk']);
  });

  it('ignores hidden elements whose reason is not "not-in-priority"', () => {
    document.body.innerHTML = `<a data-movar-hidden="content-filter:ru" href="/ru" hreflang="ru">x</a>`;
    expect(
      buildHiddenSummary(document, {
        url: PAGE,
        pageLang: null,
        userOverride: false,
        switchSuppressed: false,
      }).languages,
    ).toEqual([]);
  });

  it('counts collapsed picker containers (curtain hosts marked picker-container)', () => {
    document.body.innerHTML = `
      <div data-movar-curtain data-movar-kind="picker-container"></div>
      <div data-movar-curtain data-movar-kind="picker-container"></div>
      <div data-movar-curtain data-movar-kind="tooltip"></div>
    `;
    expect(
      buildHiddenSummary(document, {
        url: PAGE,
        pageLang: null,
        userOverride: false,
        switchSuppressed: false,
      }).containers,
    ).toBe(2);
  });

  it('splits feed cards into curtained (blurred) and hidden (hard-hidden) channels', () => {
    document.body.innerHTML = `
      <div data-movar-content-blurred></div>
      <div data-movar-hidden="content-filter:ru"></div>
      <div data-movar-hidden="content-filter:be"></div>
    `;
    const s = buildHiddenSummary(document, {
      url: PAGE,
      pageLang: null,
      userOverride: false,
      switchSuppressed: false,
    });
    expect(s.feedCurtained).toBe(1);
    expect(s.feedHidden).toBe(2);
  });

  it('excludes concealEmptyAncestors empty-container cleanup wrappers from feedHidden', () => {
    // Mirrors what content-conceal.ts's concealEmptyAncestors leaves behind: two
    // hard-hidden cards inside a section wrapper that itself got stamped
    // "content-filter:container:empty" once every card inside it was concealed.
    document.body.innerHTML = `
      <div data-movar-hidden="content-filter:container:empty">
        <div data-movar-hidden="content-filter:ru"></div>
        <div data-movar-hidden="content-filter:be"></div>
      </div>
    `;
    const s = buildHiddenSummary(document, {
      url: PAGE,
      pageLang: null,
      userOverride: false,
      switchSuppressed: false,
    });
    expect(s.feedHidden).toBe(2);
  });

  it('passes the userOverride flag through verbatim', () => {
    expect(
      buildHiddenSummary(document, {
        url: PAGE,
        pageLang: null,
        userOverride: true,
        switchSuppressed: false,
      }).userOverride,
    ).toBe(true);
  });

  it('passes the switchSuppressed flag through verbatim', () => {
    expect(
      buildHiddenSummary(document, {
        url: PAGE,
        pageLang: null,
        userOverride: false,
        switchSuppressed: true,
      }).switchSuppressed,
    ).toBe(true);
  });
});
