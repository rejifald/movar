import { afterEach, describe, expect, it } from 'vitest';
import type { Picker } from '@movar/lang-pickers/types';
import {
  hideElement,
  isMarkedOption,
  markOption,
  restoreElement,
  restorePage,
  restorePicker,
  trimText,
  trimTextNode,
  zeroBorder,
} from './concealment';
import { testContentPresenter } from './dom.test-utils';
import { HIDDEN_ATTR } from './movar-markers';

const REASON = 'not-in-priority';

function byId(id: string): HTMLElement {
  return document.querySelector<HTMLElement>(`#${id}`)!;
}

function optionX(): HTMLOptionElement {
  return document.querySelector<HTMLOptionElement>('option#x')!;
}

function divider(): HTMLElement {
  return document.querySelector<HTMLElement>('[data-movar-kind="text-divider"]')!;
}

/** The picker around `#root`. Its entries are left out on purpose: undo has to
 *  work from what is on the page, not from a list made on an earlier pass. */
function pickerAtRoot(): Picker {
  return { container: byId('root'), links: [], layout: 'inline' };
}

/** Each way Movar takes something out of sight. `conceal` returns the elements
 *  it touched, for the scope that undoes them one at a time. */
const KINDS: { name: string; html: string; conceal: () => HTMLElement[] }[] = [
  {
    name: 'an entry with no inline style of its own',
    html: '<a id="x" href="/ru/">RU</a>',
    conceal: () => {
      hideElement(byId('x'), REASON);
      return [byId('x')];
    },
  },
  {
    name: "an entry with the site's own inline display",
    html: '<a id="x" style="color: red; display: inline-flex;">RU</a>',
    conceal: () => {
      hideElement(byId('x'), REASON);
      return [byId('x')];
    },
  },
  {
    name: "an entry with the site's own !important display",
    html: '<a id="x" style="display: grid !important;">RU</a>',
    conceal: () => {
      hideElement(byId('x'), REASON);
      return [byId('x')];
    },
  },
  {
    name: 'an entry the site hides itself',
    html: '<a id="x" style="display: none;">RU</a>',
    conceal: () => {
      hideElement(byId('x'), REASON);
      return [byId('x')];
    },
  },
  {
    name: 'an entry the site hides itself with !important',
    html: '<a id="x" style="display: none !important;">RU</a>',
    conceal: () => {
      hideElement(byId('x'), REASON);
      return [byId('x')];
    },
  },
  {
    name: 'an <option> hidden outright',
    html: '<select><option id="x" value="ru">Русский</option></select>',
    conceal: () => {
      hideElement(byId('x'), REASON);
      return [byId('x')];
    },
  },
  {
    name: 'an <option> the site had hidden and styled',
    html: '<select><option id="x" hidden="hidden" disabled="" style="display: block;">Русский</option></select>',
    conceal: () => {
      hideElement(byId('x'), REASON);
      return [byId('x')];
    },
  },
  {
    name: 'a marked <option>',
    html: '<select><option id="x" value="ru">Русский</option></select>',
    conceal: () => {
      markOption(optionX(), REASON, 'Movar: hidden');
      return [byId('x')];
    },
  },
  {
    name: 'a marked <option> the site had disabled and hidden',
    html: '<select><option id="x" disabled="disabled" hidden="" style="display: none;">Русский</option></select>',
    conceal: () => {
      markOption(optionX(), REASON, 'Movar: hidden');
      return [byId('x')];
    },
  },
  {
    name: 'a <option> marked, then hidden outright',
    html: '<select><option id="x" disabled="disabled">Русский</option></select>',
    conceal: () => {
      const option = optionX();
      markOption(option, REASON, 'Movar: hidden');
      restoreElement(option);
      hideElement(option, REASON);
      return [option];
    },
  },
  {
    name: 'borders zeroed on both sides',
    html: '<a id="x" style="border-left-width: 1px; border-right-width: 2px !important;">UA</a>',
    conceal: () => {
      zeroBorder(byId('x'), 'left');
      zeroBorder(byId('x'), 'right');
      return [byId('x')];
    },
  },
  {
    name: 'a zeroed border that came from a stylesheet',
    html: '<a id="x">UA</a>',
    conceal: () => {
      zeroBorder(byId('x'), 'right');
      return [byId('x')];
    },
  },
  {
    name: 'a label trimmed twice, on an entry with a zeroed border',
    html: '<a id="x">| UA |</a>',
    conceal: () => {
      trimText(byId('x'), 'UA |');
      trimText(byId('x'), 'UA');
      zeroBorder(byId('x'), 'left');
      return [byId('x')];
    },
  },
  {
    name: 'a separator text node',
    html: '<a>UA</a> | <a>EN</a>',
    conceal: () => {
      trimTextNode(byId('root').childNodes[1] as Text, '');
      return [divider()];
    },
  },
  {
    name: 'an entry hidden inside a hidden row',
    html: '<ul><li id="row" style="display: flex;"><a id="x" style="display: block;">RU</a></li></ul>',
    conceal: () => {
      hideElement(byId('x'), REASON);
      hideElement(byId('row'), REASON);
      return [byId('row'), byId('x')];
    },
  },
];

const SCOPES: { name: string; undo: (touched: HTMLElement[]) => void }[] = [
  {
    name: 'one element at a time',
    undo: (touched) => {
      for (const el of touched) restoreElement(el);
    },
  },
  {
    name: 'one picker',
    undo: () => {
      restorePicker(pickerAtRoot(), () => {});
    },
  },
  {
    name: 'the whole page',
    undo: () => {
      restorePage();
    },
  },
];

const TABLE = KINDS.flatMap((kind) => SCOPES.map((scope) => ({ kind, scope })));

afterEach(() => {
  testContentPresenter.detachCurtains();
  testContentPresenter.detachAllTooltips();
  document.body.innerHTML = '';
});

function setup(html: string): string {
  document.body.innerHTML = `<div id="root">${html}</div>`;
  return document.body.innerHTML;
}

describe('undo puts the page back exactly as the site wrote it', () => {
  it.each(TABLE)('$kind.name — $scope.name', ({ kind, scope }) => {
    const before = setup(kind.html);
    const touched = kind.conceal();
    expect(document.body.innerHTML).not.toBe(before);

    scope.undo(touched);
    expect(document.body.innerHTML).toBe(before);

    // Undoing twice is undoing once, and hiding again starts afresh.
    scope.undo(touched);
    expect(document.body.innerHTML).toBe(before);
    scope.undo(kind.conceal());
    expect(document.body.innerHTML).toBe(before);
  });
});

describe('concealing twice records once', () => {
  it.each(KINDS)('$name', ({ html, conceal }) => {
    const before = setup(html);
    // The site re-rendered the stamp away but kept our inline value.
    for (const el of conceal()) {
      if (!(el instanceof HTMLOptionElement)) el.removeAttribute(HIDDEN_ATTR);
    }
    if (document.querySelector('[data-movar-kind="text-divider"]') === null) conceal();

    restorePage();

    expect(document.body.innerHTML).toBe(before);
  });

  it('keeps the first reason', () => {
    setup('<a id="x">RU</a>');
    hideElement(byId('x'), 'first');
    hideElement(byId('x'), 'second');
    expect(byId('x').getAttribute(HIDDEN_ATTR)).toBe('first');
  });

  it('records a label the site rewrote, not the one it replaced', () => {
    setup('<a id="x">UA |</a>');
    trimText(byId('x'), 'UA');
    byId('x').textContent = 'Українська |';
    trimText(byId('x'), 'Українська');

    restoreElement(byId('x'));

    expect(byId('x').textContent).toBe('Українська |');
  });
});

describe('a marked option', () => {
  it('takes a new label without losing the original', () => {
    const before = setup('<select><option id="x">Русский</option></select>');
    const option = optionX();
    markOption(option, REASON, 'Movar: hidden');
    markOption(option, REASON, 'Мовар: приховано');
    expect(option.textContent).toBe('Мовар: приховано');
    expect(isMarkedOption(option)).toBe(true);

    restoreElement(option);
    expect(document.body.innerHTML).toBe(before);
  });

  it('is not made of an option already hidden outright', () => {
    setup('<select><option id="x">Русский</option></select>');
    const option = optionX();
    hideElement(option, REASON);
    markOption(option, REASON, 'Movar: hidden');
    expect(option.textContent).toBe('Русский');
    expect(isMarkedOption(option)).toBe(false);
  });
});

describe('a page with an incomplete record', () => {
  it('un-hides an element an older build stamped without one', () => {
    setup(
      `<a id="x" ${HIDDEN_ATTR}="content-filter:video:ru" style="color: red; display: none !important;">RU</a>`,
    );
    restorePage();
    expect(byId('root').innerHTML).toBe('<a id="x" style="color: red;">RU</a>');
  });

  it('restores a value whose priority attribute the site dropped', () => {
    setup('<a id="x" style="border-right-width: 2px;">UA</a>');
    zeroBorder(byId('x'), 'right');
    byId('x').removeAttribute('data-movar-original-border-right-priority');
    restorePage();
    expect(byId('root').innerHTML).toBe('<a id="x" style="border-right-width: 2px;">UA</a>');
  });
});

describe('what an undo takes down, and what it leaves', () => {
  it.each(['one picker', 'the whole page'])(
    'takes a chip down before its row is put back — %s',
    (scope) => {
      const before = setup('<ul><li id="x" style="display: flex;">Русский</li></ul>');
      hideElement(byId('x'), REASON);
      const hiddenWhenDetached: boolean[] = [];
      const chip = testContentPresenter.attachPickerEntryCurtain({
        entry: byId('x'),
        language: 'ru',
        slotHeight: 0,
        restore: () => {},
        onDetach: () => hiddenWhenDetached.push(byId('x').hasAttribute(HIDDEN_ATTR)),
      });
      expect(document.querySelector('[data-movar-curtain]')).not.toBeNull();

      if (scope === 'one picker') restorePicker(pickerAtRoot(), () => chip?.detach());
      else restorePage(testContentPresenter);

      expect(hiddenWhenDetached).toEqual([true]);
      expect(document.body.innerHTML).toBe(before);
    },
  );

  it('leaves a card the content filter hid inside a picker, and other pickers, alone', () => {
    document.body.innerHTML =
      '<div id="root"><a id="x">RU</a><div id="card">…</div></div><nav><a id="y">RU</a></nav>';
    hideElement(byId('x'), REASON);
    hideElement(byId('card'), 'content-filter:video:ru');
    hideElement(byId('y'), REASON);

    restorePicker(pickerAtRoot(), () => {});

    expect(['x', 'card', 'y'].map((id) => byId(id).hasAttribute(HIDDEN_ATTR))).toEqual([
      false,
      true,
      true,
    ]);
  });
});
