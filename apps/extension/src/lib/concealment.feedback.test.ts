import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { findLanguagePickers } from '@movar/lang-pickers/extract';
import type { PageContentModel } from '@movar/page-content/types';
import {
  applyContentFilter,
  curtainAllHidden,
  hideAllConcealed,
  revealAllNodes,
} from './content-conceal';
import { directClassify, FILTER_LANGS, makeNode } from './content-conceal.test-utils';
import { teardownContentModification } from './content-modification';
import { testContentPresenter as presenter } from './dom.test-utils';
import { isMovarOwnedMutation } from './movar-markers';
import { filterPickers } from './picker-filter';

// What Movar does to the page must not read as the page changing, or every pass
// schedules the next one. Real records, taken with the options the content
// script observes with, rather than records written to match the predicate.

let observer: MutationObserver;
let seen: MutationRecord[] = [];

/** Every record since the last call: the ones already delivered while a pass
 *  awaited something, and the ones still queued. */
function drain(): MutationRecord[] {
  const records = [...seen, ...observer.takeRecords()];
  seen = [];
  return records;
}

beforeEach(() => {
  observer = new MutationObserver((records) => {
    seen.push(...records);
  });
  observer.observe(document.body, { childList: true, subtree: true });
});

afterEach(() => {
  observer.disconnect();
  teardownContentModification(presenter);
  document.body.innerHTML = '';
});

function setBody(html: string): void {
  document.body.innerHTML = html;
  drain();
}

/** Whether what `pass` did to the page would schedule another one. */
async function schedules(pass: () => unknown): Promise<boolean> {
  drain();
  await pass();
  return !isMovarOwnedMutation(drain());
}

function filterPage(): void {
  filterPickers(findLanguagePickers(), ['ru'], presenter);
}

function setupCards(): (concealMode: 'curtain' | 'hide') => Promise<number> {
  setBody(
    '<main><section><div class="card">Всё о программировании на русском языке</div></section>' +
      '<section><div class="card">Как быстро выучить новый язык программирования</div></section></main>',
  );
  const model: PageContentModel = {
    extractor: 'test',
    nodes: [...document.querySelectorAll<HTMLElement>('.card')].map((el) => makeNode(el)),
  };
  return async (concealMode) => {
    await applyContentFilter(model, {
      candidateCodes: FILTER_LANGS,
      enabled: new Set(['uk', 'en']),
      classify: directClassify,
      concealMode,
      presenter,
    });
    return document.querySelectorAll('[data-movar-curtain],[data-movar-hidden]').length;
  };
}

describe("Movar's own passes schedule nothing", () => {
  it('concealing cards, switching mode both ways, revealing and undoing', async () => {
    const filter = setupCards();
    expect(await schedules(async () => filter('curtain'))).toBe(false);
    expect(document.querySelectorAll('[data-movar-curtain]')).toHaveLength(2);

    expect(
      await schedules(() => {
        hideAllConcealed(document, presenter);
      }),
    ).toBe(false);
    expect(document.querySelector('[data-movar-curtain]')).toBeNull();

    expect(
      await schedules(() => {
        curtainAllHidden(document, presenter);
      }),
    ).toBe(false);
    expect(document.querySelectorAll('[data-movar-curtain]')).toHaveLength(2);

    expect(
      await schedules(() => {
        teardownContentModification(presenter);
      }),
    ).toBe(false);
    expect(await schedules(async () => filter('hide'))).toBe(false);
    expect(document.querySelectorAll('.card[data-movar-hidden]')).toHaveLength(2);

    expect(
      await schedules(() => {
        revealAllNodes(document, presenter);
      }),
    ).toBe(false);
    expect(await schedules(async () => filter('curtain'))).toBe(false);
    expect(document.querySelector('[data-movar-curtain]')).toBeNull();
  });

  it.each([
    [
      'inline, with a separator in a text node',
      '<div id="p"><a href="/ua/x">UA</a> | <a href="/ru/x">RU</a> | <a href="/en/x">EN</a></div>',
    ],
    [
      'list',
      '<ul id="p" role="listbox"><li role="option" data-lang="uk">Українська</li>' +
        '<li role="option" data-lang="ru">Русский</li><li role="option" data-lang="en">English</li></ul>',
    ],
  ])('filtering a picker: %s', async (_name, html) => {
    setBody(html);
    expect(await schedules(filterPage)).toBe(false);
    expect(document.querySelector('#p [data-movar-hidden="not-in-priority"]')).not.toBeNull();
    expect(await schedules(filterPage)).toBe(false);
  });
});

describe('rewriting text the site owns costs one more pass, then settles', () => {
  it.each([
    ['a trimmed label', '<div id="p"><a href="/ua/x">UA |</a><a href="/ru/x">RU</a></div>'],
    [
      'a marked option',
      '<select id="p"><option value="uk">Українська</option><option value="ru">Русский</option>' +
        '<option value="en">English</option></select>',
    ],
  ])('%s', async (_name, html) => {
    setBody(html);
    expect(await schedules(filterPage)).toBe(true);

    filterPage();
    expect(drain()).toHaveLength(0);
  });
});

describe("the site's own changes still schedule a pass", () => {
  it('inside a card Movar curtained', async () => {
    const filter = setupCards();
    await filter('curtain');
    expect(
      await schedules(() => {
        document.querySelector('.card')!.append(document.createElement('p'));
      }),
    ).toBe(true);
  });
});
