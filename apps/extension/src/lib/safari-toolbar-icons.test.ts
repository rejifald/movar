import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ACTION_ICON_STATES, wearsIdleHead } from '@movar/ui/action-icon-svg';

// Safari repaints a pure-grey toolbar icon in its accent colour, so the Safari
// build swaps in a cut of the idle states that has a little colour in it
// (wxt.config.ts `build:publicAssets`, scripts/generate-icons.mts). These tests
// keep that set complete: a state added to the idle head without its Safari cut
// would turn blue in Safari with nothing failing.

const srcDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const publicDir = path.join(srcDir, 'public');
const safariPublicDir = path.join(srcDir, 'public-safari');
const TOOLBAR_SIZES = [16, 32, 48];

/** Every file under `dir`, as a sorted list of paths relative to it. */
function filesUnder(dir: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(dir, path.join(entry.parentPath, entry.name)))
    .toSorted();
}

const idleStateIcons = ACTION_ICON_STATES.filter(({ key }) => wearsIdleHead(key))
  .flatMap(({ key }) =>
    TOOLBAR_SIZES.map((size) => path.join('icon', 'state', `${key}-${size}.png`)),
  )
  .toSorted();

describe('the Safari cut of the toolbar icons', () => {
  it('holds one file per idle state and size, and nothing else', () => {
    expect(filesUnder(safariPublicDir)).toEqual(idleStateIcons);
  });

  it.each(idleStateIcons)('%s replaces a file the other browsers ship', (file) => {
    expect(existsSync(path.join(publicDir, file))).toBe(true);
  });

  it.each(idleStateIcons)('%s is not the grey file', (file) => {
    const grey = readFileSync(path.join(publicDir, file));
    const safari = readFileSync(path.join(safariPublicDir, file));

    expect(safari.equals(grey)).toBe(false);
  });
});
