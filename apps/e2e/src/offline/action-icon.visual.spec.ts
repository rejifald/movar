/**
 * Toolbar / action-icon state visual baseline.
 *
 * The browser toolbar button (the one that opens the popover) is a
 * self-contained raster asset handed to `browser.action.setIcon`: one PNG that
 * must read on both light and dark toolbars, with NO CSS context. Its geometry
 * lives as a single SVG-string source of truth in `@movar/ui/action-icon-svg`,
 * which draws the kestrel head file from `@movar/logo` that this spec reads
 * from disk and passes in, and adds the pause sign to it for `paused`.
 *
 * This spec lays the default and every state out on both toolbars at three
 * sizes, each as a data-URL image (the way the browser draws the PNG, and the
 * way `ActionIcon` shows it), and compares one baseline over the sheet.
 *
 * Offline + deterministic like the sibling `*.visual.spec.ts` files: no network,
 * no extension, no font — the page is built with `setContent`.
 *
 * Baselines are Linux PNGs generated in the pinned container via
 * `pnpm e2e:baselines -- --grep action-icon` (see scripts/e2e-baselines.sh) —
 * the same image CI's `e2e-offline` job compares against. Don't run
 * `test:update` on your host: it writes a `*-darwin.png` CI never uses.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { expect, test } from '@playwright/test';
import { ACTION_ICON_STATES, actionIconSvg, defaultActionIconSvg } from '@movar/ui/action-icon-svg';
import type { ActionIconState } from '@movar/ui/action-icon-svg';

// The browser's own toolbar fills, not theme tokens: the icon has to survive both,
// whatever the OS theme.
const LIGHT_CHROME = '#f1f3f4';
const DARK_CHROME = '#202124';

// The three sizes worth pinning: a legibility preview, a 2×-toolbar size (where
// the sub-glyphs resolve), and true 1× toolbar size (the honest legibility floor).
const SIZES = [96, 32, 16] as const;

const readHead = (file: string): string =>
  readFileSync(fileURLToPath(import.meta.resolve(`@movar/logo/svg/${file}`)), 'utf8');

const ART = { head: readHead('head-free.svg') };

/** An icon as the browser draws it: a data-URL image, never inlined markup. */
function iconImage(state: ActionIconState | 'default', size: number): string {
  const svg = state === 'default' ? defaultActionIconSvg(ART) : actionIconSvg(state, ART);
  return `<img width="${size}" height="${size}" alt="" src="data:image/svg+xml,${encodeURIComponent(svg)}">`;
}

const PICTURES = [
  {
    key: 'default',
    label: 'Default',
    summary: 'Before a state is resolved.',
  },
  ...ACTION_ICON_STATES,
] as const;

function galleryHtml(): string {
  const rows = PICTURES.map(({ key, label, summary }) => {
    const cells = SIZES.flatMap((size) =>
      [LIGHT_CHROME, DARK_CHROME].map(
        (chrome) =>
          `<div class="cell" style="background:${chrome}"><span class="ico">${iconImage(key, size)}</span><span class="cap" style="color:${
            chrome === DARK_CHROME ? '#9aa0a6' : '#5f6368'
          }">${size}</span></div>`,
      ),
    ).join('');
    return `<div class="row"><div class="meta"><b>${label}</b> <code>${key}</code><p>${summary}</p></div><div class="cells">${cells}</div></div>`;
  }).join('');

  return `<!doctype html><html><head><meta charset="utf-8"><style>
    *{box-sizing:border-box;margin:0}
    body{font-family:-apple-system,system-ui,sans-serif;background:#fff;padding:24px}
    #sheet{display:flex;flex-direction:column;gap:20px;width:860px}
    .row{display:flex;gap:20px;align-items:center;border-bottom:1px solid #e7e5e4;padding-bottom:20px}
    .meta{width:280px;flex-shrink:0}
    .meta b{font-size:15px;color:#1c1917}
    .meta code{font-size:12px;color:#a8a29e;margin-left:6px}
    .meta p{font-size:13px;color:#78716c;margin-top:4px}
    .cells{display:flex;gap:12px;align-items:center;flex-wrap:wrap}
    .cell{display:inline-flex;flex-direction:column;align-items:center;gap:6px;padding:14px;border-radius:12px}
    .ico{display:inline-flex;line-height:0}
    .cap{font-size:11px}
  </style></head><body><div id="sheet">${rows}</div></body></html>`;
}

test('action icon — every state on light and dark chrome', async ({ page }) => {
  await page.setViewportSize({ width: 908, height: 1200 });
  await page.setContent(galleryHtml(), { waitUntil: 'load' });

  await expect(page.locator('#sheet')).toHaveScreenshot('action-icon-gallery.png');
});
