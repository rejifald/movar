import { describe, expect, it, vi } from 'vitest';
import type { PageContentModel } from '@movar/page-content/types';
import { applyContentFilter, curtainAllHidden, revealAllNodes } from './content-conceal';
import { teardownContentModification } from './content-modification';
import { testContentPresenter } from './dom.test-utils';
import { directClassify, FILTER_LANGS, makeNode, setBody } from './content-conceal.test-utils';
import { trustedClick } from '../test/trusted-click';

const RUSSIAN = 'Всё о программировании на русском языке';
const UKRAINIAN = 'Як писати тести українською мовою, щоб їх було легко читати';

/** A section whose only content is one card, both laid out by the site's own
 *  inline `display` — so hiding the card empties and hides the section too. */
function setupSection(): { card: HTMLElement; section: HTMLElement; before: string } {
  setBody(
    '<main><section id="section" style="display: grid !important;">' +
      `<div id="card" style="display: flex; color: red;">${RUSSIAN}</div></section>` +
      '<p>Далі</p></main>',
  );
  return {
    card: document.querySelector<HTMLElement>('#card')!,
    section: document.querySelector<HTMLElement>('#section')!,
    before: document.body.innerHTML,
  };
}

async function hideCards(model: PageContentModel): Promise<void> {
  await applyContentFilter(model, {
    candidateCodes: FILTER_LANGS,
    enabled: new Set(['uk', 'en']),
    classify: directClassify,
    concealMode: 'hide',
  });
}

function modelOf(el: HTMLElement, text = RUSSIAN): PageContentModel {
  return { extractor: 'test', nodes: [makeNode(el, { text })] };
}

function displayOf(el: HTMLElement): string {
  const priority = el.style.getPropertyPriority('display');
  return el.style.getPropertyValue('display') + (priority === '' ? '' : ` !${priority}`);
}

describe("undoing a hidden card keeps the site's own inline display", () => {
  it('on "Show everything"', async () => {
    const { card, section } = setupSection();
    await hideCards(modelOf(card));
    expect([displayOf(card), displayOf(section)]).toEqual(['none !important', 'none !important']);

    revealAllNodes();

    expect([displayOf(card), displayOf(section)]).toEqual(['flex', 'grid !important']);
  });

  it('on teardown', async () => {
    const { card, before } = setupSection();
    await hideCards(modelOf(card));

    teardownContentModification();

    expect(document.body.innerHTML).toBe(before);
  });

  it('on the switch from hide to curtain', async () => {
    const { card, section } = setupSection();
    await hideCards(modelOf(card));

    curtainAllHidden(document, testContentPresenter);

    expect([displayOf(card), displayOf(section)]).toEqual(['flex', 'grid !important']);
  });

  it('when a later read of the card keeps it', async () => {
    const { card, section } = setupSection();
    const declared = (text: string): PageContentModel => ({
      extractor: 'test',
      nodes: [{ el: card, kind: 'ai-answer', hideMode: 'hide', text, declaredLang: 'ru' }],
    });
    await hideCards(declared(''));
    expect(displayOf(card)).toBe('none !important');

    await hideCards(declared(UKRAINIAN));

    expect([displayOf(card), displayOf(section)]).toEqual(['flex', 'grid !important']);
  });
});

describe('"Hide all" on a card the mode switch curtained', () => {
  it('stores the choice, as it does on a card curtained from the start', async () => {
    const { card } = setupSection();
    await hideCards(modelOf(card));
    const onHideAll = vi.fn();
    curtainAllHidden(document, testContentPresenter, onHideAll);

    const shadow = card.querySelector('[data-movar-curtain]')!.shadowRoot!;
    trustedClick([...shadow.querySelectorAll('button')].find((b) => b.textContent === 'Hide all')!);

    expect(displayOf(card)).toBe('none !important');
    expect(onHideAll).toHaveBeenCalledTimes(1);
  });
});
