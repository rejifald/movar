import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { MENU_AX } from '../src/capture/desktop/plan';

const FLOWS = path.resolve(import.meta.dirname, '../maestro');

/** The `scrollUntilVisible:` blocks of a flow, nested ones (inside `retry`) included: each runs until the next `- ` step. */
function scrollBlocks(yaml: string): string[] {
  return yaml.split(/^\s*- /mu).filter((step) => step.startsWith('scrollUntilVisible:'));
}

/** Maestro matches a text selector against the whole label, ignoring case. */
function selects(pattern: string, label: string): boolean {
  return new RegExp(`^(?:${pattern})$`, 'isu').test(label);
}

const readFlow = (file: string): string => readFileSync(path.join(FLOWS, file), 'utf8');

describe('maestro flows', () => {
  // iOS 26 floats a search bar / toolbar over a list's bottom edge: a row that a
  // scroll leaves under it counts as visible, but the tap after it lands on the bar
  // (en run 13, Settings > Apps > Safari). Every scroll centres its row.
  for (const file of readdirSync(FLOWS).filter((name) => name.endsWith('.yaml'))) {
    it(`${file}: every scrollUntilVisible centres its element`, () => {
      for (const block of scrollBlocks(readFileSync(path.join(FLOWS, file), 'utf8'))) {
        expect(block).toMatch(/^\s+centerElement: true$/mu);
      }
    });
  }

  // Safari's toolbar shows the extension as «Мовар», and its popup says «…мовами»:
  // a tap meant for the page's language button opened that popup instead.
  it('the language button is found by the page label, never by Movar’s own text', () => {
    const selectors = [...readFlow('shot-site-menu.yaml').matchAll(/(?:visible|text): '(.+)'/gu)]
      .map((match) => match[1] ?? '')
      .filter((selector) => selector.includes('Мова'));
    expect(selectors).toHaveLength(3);
    for (const selector of [...selectors, MENU_AX]) {
      expect(selects(selector, 'Мова: Українська')).toBe(true);
      expect(selects(selector, 'Мовар')).toBe(false);
      expect(selects(selector, 'Приховувати вміст заблокованими мовами')).toBe(false);
    }
  });

  // Any tap can report success and change nothing, and every step after it then runs
  // on the wrong screen. In the setup flows a tap is confirmed inside a `retry`, or
  // is one that may simply be repeated.
  for (const file of ['00-enable-extension.yaml', '01-host-app-hide-content.yaml']) {
    it(`${file}: no tap is made once and trusted`, () => {
      const trusted = readFlow(file)
        .split(/^(?=- )/mu)
        .filter(
          (step) => step.startsWith('- tapOn:') && !step.includes('retryTapIfNoChange: true'),
        );
      expect(trusted).toEqual([]);
    });
  }

  // A tap on a switch by position can report success and change nothing, and a
  // second one after it did work would switch it back off.
  for (const file of ['00-enable-extension.yaml', '01-host-app-hide-content.yaml']) {
    it(`${file}: a switch is tapped again only while its result is missing`, () => {
      const [, result, waited] =
        /- retry:\n(?:(?!^- ).*\n)*?\s+notVisible: (\S+)\n\s+commands:\n\s+- tapOn:\n\s+point: \S+\n\s+- extendedWaitUntil:\n\s+visible: (\S+)/mu.exec(
          readFlow(file),
        ) ?? [];
      expect(result).toBeDefined();
      expect(waited).toBe(result);
    });
  }
});
