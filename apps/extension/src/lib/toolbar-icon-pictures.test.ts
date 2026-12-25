import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { ACTION_ICON_STATES } from '@movar/ui/action-icon-svg';

// The packaged toolbar pictures (scripts/generate-icons.mts writes them; no gate
// reruns it). Two things can go wrong without any other test failing:
//
//  - A picture with no colour in it. Safari paints such a toolbar icon in its
//    accent colour, so a grey head showed there as a blue bird
//    (docs/design/kestrel-brand/anatomy.md §5.4).
//  - A picture left behind by an edit to the toolbar art: every state shows the
//    one head, and `paused` alone adds its sign.

const iconDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'icon');
const stateDir = path.join(iconDir, 'state');
const TOOLBAR_SIZES = [16, 32, 48];
const STATES = ACTION_ICON_STATES.map(({ key }) => key);
const PLAIN_STATES = STATES.filter((state) => state !== 'paused');

const defaultPicture = (size: number): string => path.join(iconDir, `default-${size}.png`);
const statePicture = (state: string, size: number): string =>
  path.join(stateDir, `${state}-${size}.png`);

const pictures = [
  ...TOOLBAR_SIZES.map((size) => defaultPicture(size)),
  ...STATES.flatMap((state) => TOOLBAR_SIZES.map((size) => statePicture(state, size))),
];
const named = (file: string): string => path.relative(iconDir, file);

/** Pixels fainter than this are the picture's soft edge, not its colour. */
const SOLID_ALPHA = 60;
/**
 * The least colour Safari has been seen to leave alone: the median, over a
 * picture's solid pixels, of the gap between a pixel's strongest and weakest
 * channel. A head measuring 20 was shown as drawn in Safari on macOS 27.2 on
 * 2026-12-25; the grey head measures 0 and was painted blue. Apple documents no
 * threshold, so this is what was observed, not a specification.
 */
const SAFARI_COLOUR_FLOOR = 20;

/** The median gap between the strongest and weakest channel of a PNG's solid pixels. */
async function medianChannelGap(file: string): Promise<number> {
  const pixels = await sharp(file).ensureAlpha().raw().toBuffer();
  const gaps: number[] = [];
  for (let at = 0; at < pixels.length; at += 4) {
    const [red = 0, green = 0, blue = 0, alpha = 0] = pixels.subarray(at, at + 4);
    if (alpha >= SOLID_ALPHA) gaps.push(Math.max(red, green, blue) - Math.min(red, green, blue));
  }
  gaps.sort((a, b) => a - b);
  return gaps[Math.floor(gaps.length / 2)] ?? 0;
}

describe('the packaged toolbar pictures', () => {
  it('are one file per state and size, and nothing else', () => {
    const expected = STATES.flatMap((state) =>
      TOOLBAR_SIZES.map((size) => `${state}-${size}.png`),
    ).toSorted();

    expect(readdirSync(stateDir).toSorted()).toEqual(expected);
  });

  it.each(pictures.map((file) => [named(file), file]))(
    '%s carries enough colour for Safari to show it as drawn',
    async (_name, file) => {
      expect(await medianChannelGap(file)).toBeGreaterThanOrEqual(SAFARI_COLOUR_FLOOR);
    },
  );

  it.each(PLAIN_STATES.flatMap((state) => TOOLBAR_SIZES.map((size) => [state, size] as const)))(
    '%s at %i px is the one head',
    (state, size) => {
      const head = readFileSync(defaultPicture(size));

      expect(readFileSync(statePicture(state, size)).equals(head)).toBe(true);
    },
  );

  it.each(TOOLBAR_SIZES)('paused at %i px is the head with its sign', async (size) => {
    const head = await sharp(defaultPicture(size)).ensureAlpha().raw().toBuffer();
    const paused = await sharp(statePicture('paused', size)).ensureAlpha().raw().toBuffer();
    // The sign sits in the lower left; the upper right quarter holds the eye and
    // the hood, and must be the head's own pixels.
    const half = size / 2;
    let changed = 0;
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const at = (y * size + x) * 4;
        const same = head.subarray(at, at + 4).equals(paused.subarray(at, at + 4));
        if (same) continue;
        changed += 1;
        expect(x < half && y >= half, `pixel ${x},${y} changed`).toBe(true);
      }
    }

    expect(changed).toBeGreaterThan(0);
  });
});
