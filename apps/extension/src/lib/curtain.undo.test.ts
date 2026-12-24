import { describe, expect, it } from 'vitest';
import { attachCurtain } from './curtain';
import type { CurtainMode } from './curtain';
import { getHost, setBody } from './dom.test-utils';

/** Curtain `#target`, peek once so the hover variable is written, take it down. */
function curtainAndUndo(mode: CurtainMode, onUp?: (target: HTMLElement) => void): void {
  const target = document.querySelector<HTMLElement>('#target')!;
  const curtain = attachCurtain(target, { mode, title: 'Hidden', actions: [] });
  getHost()!.dispatchEvent(new Event('mouseenter'));
  onUp?.(target);
  curtain.detach();
}

const STYLES: [name: string, attribute: string][] = [
  ['no style attribute', ''],
  ['position: static', ' style="position: static;"'],
  ['position: static !important', ' style="position: static !important;"'],
  ['position: sticky', ' style="position: sticky;"'],
  ['pointer-events: auto', ' style="pointer-events: auto;"'],
  ['pointer-events: auto !important', ' style="pointer-events: auto !important;"'],
  ['one overflow longhand', ' style="overflow-y: auto !important;"'],
  ['display: inline', ' style="display: inline;"'],
  ['an unrelated property', ' style="color: red;"'],
];

describe('taking a curtain down puts the target back exactly as the site wrote it', () => {
  it.each(
    STYLES.flatMap(([name, style]) => [
      { mode: 'cover' as const, name, style },
      { mode: 'replace' as const, name, style },
    ]),
  )('$mode — $name', ({ mode, style }) => {
    setBody(`<div id="target"${style}><p>Текст</p></div>`);
    const before = document.body.innerHTML;
    curtainAndUndo(mode, () => {
      expect(document.body.innerHTML).not.toBe(before);
    });
    expect(document.body.innerHTML).toBe(before);
  });

  it('and a child whose filter was the site’s own, at its priority', () => {
    setBody(
      '<div id="target"><p style="filter: grayscale(1) !important;">Текст</p>' +
        '<p style="color: red;">Текст</p></div>',
    );
    const before = document.body.innerHTML;
    curtainAndUndo('cover');
    expect(document.body.innerHTML).toBe(before);
  });
});
