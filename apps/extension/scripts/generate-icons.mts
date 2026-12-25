/*
 * Cuts every PNG icon the product ships from the kestrel files of `@movar/logo`
 * (and the toolbar strings of `@movar/ui/action-icon-svg`). Run it with
 * `pnpm --filter @movar/extension icons`.
 *
 *   - Manifest and toolbar icons under `src/public/icon/`: the free head at
 *     16/32, the round head at 48/128, the default and per-state toolbar icons.
 *   - Safari's cut of the idle toolbar states under `src/public-safari/icon/state/`
 *     (see `SAFARI_IDLE_COLOUR_SHARE`).
 *   - `src/public/icon.svg`: a byte copy of the free head.
 *   - Store pictograms under `store-assets/{chrome,firefox}/`.
 *   - Safari: the app icon (iOS light, dark and tinted; macOS squircle), the
 *     `LargeIcon` image set and the host web view's `Icon.png`.
 *   - The private diagnostics extension's icons (the idle head).
 *
 * The script reads the logo files through the package and never edits, recolours
 * or redraws one. The one PNG that is not a logo file as drawn is Safari's idle
 * toolbar head, a mix of two of them (owner decision, 2026-12-25). Sharp (libvips +
 * librsvg) rasterises at density 384, which is markedly higher quality than browser
 * rasterisation at small sizes.
 */

import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import {
  ACTION_ICON_STATES,
  actionIconSvg,
  defaultActionIconSvg,
  wearsIdleHead,
} from '@movar/ui/action-icon-svg';

const RASTER_DENSITY = 384;
const TRANSPARENT = { r: 0, g: 0, b: 0, alpha: 0 };

const here = path.dirname(fileURLToPath(import.meta.url));
const extensionDir = path.resolve(here, '..');
const publicDir = path.resolve(extensionDir, 'src', 'public');
const iconDir = path.resolve(publicDir, 'icon');
const stateIconDir = path.resolve(iconDir, 'state');
// Files here replace their `src/public/` namesakes in the Safari build (wxt.config.ts).
const safariStateIconDir = path.resolve(extensionDir, 'src', 'public-safari', 'icon', 'state');
const diagnosticsIconDir = path.resolve(extensionDir, '..', 'diagnostics', 'src', 'public', 'icon');
const xcassetsDir = path.resolve(
  extensionDir,
  'safari',
  'Movar',
  'Shared (App)',
  'Assets.xcassets',
);
const appIconDir = path.resolve(xcassetsDir, 'AppIcon.appiconset');
const largeIconDir = path.resolve(xcassetsDir, 'LargeIcon.imageset');
const safariResourcesDir = path.resolve(
  extensionDir,
  'safari',
  'Movar',
  'Shared (App)',
  'Resources',
);

/** Absolute path of a logo file, resolved through the package. */
function logoPath(file: string): string {
  return fileURLToPath(import.meta.resolve(`@movar/logo/svg/${file}.svg`));
}

const logoText = (file: string): Promise<string> => readFile(logoPath(file), 'utf8');

/** Rasterises SVG text to a square PNG of `size` pixels, with alpha. */
async function rasterise(svg: string | Buffer, size: number): Promise<Buffer> {
  return sharp(Buffer.from(svg), { density: RASTER_DENSITY })
    .resize(size, size, { fit: 'contain', background: TRANSPARENT })
    .png({ compressionLevel: 9 })
    .toBuffer();
}

/** Rasterises SVG text to a square PNG with no alpha channel (App Store rule). */
async function rasteriseOpaque(svg: string, size: number): Promise<Buffer> {
  return sharp(Buffer.from(svg), { density: RASTER_DENSITY })
    .resize(size, size, { fit: 'contain' })
    .removeAlpha()
    .png({ compressionLevel: 9 })
    .toBuffer();
}

/**
 * How far Safari's idle head moves from the grey idle head towards the colour head:
 * 0 is the grey head, 1 the colour head.
 *
 * Safari paints a toolbar icon with no colour in it as a template, in its accent
 * colour, on every page the extension can read: the grey head showed as a blue bird
 * (owner's screenshot, 2026-12-25), which reads as "on" where grey means "not working
 * here". An icon with colour in it is shown as drawn. Apple documents no threshold,
 * so this share is a first value to check in Safari: raise it if the bird still
 * turns blue, lower it if it stops reading as idle. At 0.4 the largest difference
 * between a pixel's channels is 81 of 255, against 204 on the colour head.
 */
const SAFARI_IDLE_COLOUR_SHARE = 0.4;

const BYTES_PER_PIXEL = 4;
const COLOUR_CHANNELS = 3;

/** The raw RGBA pixels of SVG text at `size`, on a transparent square. */
async function rasteriseRaw(svg: string, size: number): Promise<Buffer> {
  return sharp(Buffer.from(svg), { density: RASTER_DENSITY })
    .resize(size, size, { fit: 'contain', background: TRANSPARENT })
    .ensureAlpha()
    .raw()
    .toBuffer();
}

/**
 * The idle head with `share` of the colour head's colour mixed in, as a PNG. Each
 * pixel keeps the idle head's alpha. The two heads are one drawing in two palettes,
 * so the shape does not change; a head that stopped matching would smear, and the
 * script refuses to cut one.
 */
async function rasteriseIdleWithColour(
  idleSvg: string,
  colourSvg: string,
  size: number,
  share: number,
): Promise<Buffer> {
  const [idle, colour] = await Promise.all([
    rasteriseRaw(idleSvg, size),
    rasteriseRaw(colourSvg, size),
  ]);
  const mixed = Buffer.from(idle);
  for (let pixel = 0; pixel < idle.length; pixel += BYTES_PER_PIXEL) {
    const alpha = pixel + COLOUR_CHANNELS;
    if (idle[alpha] !== colour[alpha]) {
      throw new Error('The idle head and the colour head no longer share a silhouette.');
    }
    for (let channel = pixel; channel < alpha; channel += 1) {
      const from = idle[channel] ?? 0;
      const to = colour[channel] ?? 0;
      mixed[channel] = Math.round(from + (to - from) * share);
    }
  }
  return sharp(mixed, { raw: { width: size, height: size, channels: BYTES_PER_PIXEL } })
    .png({ compressionLevel: 9 })
    .toBuffer();
}

async function write(dir: string, filename: string, buffer: Buffer): Promise<void> {
  await mkdir(dir, { recursive: true });
  const out = path.resolve(dir, filename);
  await writeFile(out, buffer);
  console.log(`wrote ${out}`);
}

const headFree = await logoText('head-free');
const headFreeIdle = await logoText('head-free-idle');
const headRoundLinen = await logoText('head-round-linen');
const headTileLinen = await logoText('head-tile-linen');
const headTileUmber = await logoText('head-tile-umber');
const headTinted = await logoText('head-tinted');
const headIdle = await logoText('head-idle');

// The manifest `icons` set: the free head where a toolbar shows it small, the
// round head where a browser page or store shows it large.
const MANIFEST_FREE_SIZES = [16, 32] as const;
const MANIFEST_ROUND_SIZES = [48, 128] as const;
// The sizes of the `default_icon` map in wxt.config.ts and of each state.
const TOOLBAR_SIZES = [16, 32, 48] as const;

await Promise.all([
  ...MANIFEST_FREE_SIZES.map(async (size) =>
    write(iconDir, `${size}.png`, await rasterise(headFree, size)),
  ),
  ...MANIFEST_ROUND_SIZES.map(async (size) =>
    write(iconDir, `${size}.png`, await rasterise(headRoundLinen, size)),
  ),
  // The toolbar's SVG sibling of the manifest icons.
  copyFile(logoPath('head-free'), path.resolve(publicDir, 'icon.svg')),
]);

// Store pictograms. AMO reads the 128 as canonical and shows 32/64 elsewhere;
// the Chrome Web Store only needs the 128.
await Promise.all([
  write(
    path.resolve(extensionDir, 'store-assets', 'chrome'),
    'icon-128.png',
    await rasterise(headRoundLinen, 128),
  ),
  write(
    path.resolve(extensionDir, 'store-assets', 'firefox'),
    'icon-32.png',
    await rasterise(headFree, 32),
  ),
  ...[64, 128].map(async (size) =>
    write(
      path.resolve(extensionDir, 'store-assets', 'firefox'),
      `icon-${size}.png`,
      await rasterise(headRoundLinen, size),
    ),
  ),
]);

// Toolbar icons: the manifest `default_icon` fallback and one set per state, which
// `background.ts` swaps in per tab through `browser.action.setIcon`.
const art = { head: headFree, headIdle: headFreeIdle };
await Promise.all([
  ...TOOLBAR_SIZES.map(async (size) =>
    write(iconDir, `default-${size}.png`, await rasterise(defaultActionIconSvg(art), size)),
  ),
  ...ACTION_ICON_STATES.flatMap(({ key }) =>
    TOOLBAR_SIZES.map(async (size) =>
      write(stateIconDir, `${key}-${size}.png`, await rasterise(actionIconSvg(key, art), size)),
    ),
  ),
  // Safari's cut of the states that wear the idle head, under the same file names.
  ...ACTION_ICON_STATES.filter(({ key }) => wearsIdleHead(key)).flatMap(({ key }) =>
    TOOLBAR_SIZES.map(async (size) =>
      write(
        safariStateIconDir,
        `${key}-${size}.png`,
        await rasteriseIdleWithColour(headFreeIdle, headFree, size, SAFARI_IDLE_COLOUR_SHARE),
      ),
    ),
  ),
]);

// Safari app icon. iOS and the App Store take full-bleed opaque squares and the
// system masks the corners; macOS takes the tile clipped to a squircle on a
// transparent canvas, per Apple's grid (824 of 1024, a ~10% margin) with a soft
// contact shadow.
const APP_ICON_SIZE = 1024;
const SQUIRCLE_INSET = 100;
const SQUIRCLE_SIZE = 824;
const SQUIRCLE_RADIUS = 199;
const squircleBox = `x="${SQUIRCLE_INSET}" y="${SQUIRCLE_INSET}" width="${SQUIRCLE_SIZE}" height="${SQUIRCLE_SIZE}" rx="${SQUIRCLE_RADIUS}"`;

// The shadow alone: the filter drops the rect that casts it. An opaque rect left
// under the tile would show as a dark outline along the antialiased corners.
const shadowLayer = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024">
  <defs>
    <filter id="shadow" x="-25%" y="-25%" width="150%" height="150%">
      <feGaussianBlur in="SourceAlpha" stdDeviation="24"/>
      <feOffset dx="0" dy="12"/>
      <feComponentTransfer>
        <feFuncA type="linear" slope="0.30"/>
      </feComponentTransfer>
    </filter>
  </defs>
  <rect ${squircleBox} fill="#000000" filter="url(#shadow)"/>
</svg>`;
const squircleMask = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SQUIRCLE_SIZE} ${SQUIRCLE_SIZE}" width="${SQUIRCLE_SIZE}" height="${SQUIRCLE_SIZE}"><rect width="${SQUIRCLE_SIZE}" height="${SQUIRCLE_SIZE}" rx="${SQUIRCLE_RADIUS}" fill="#ffffff"/></svg>`;

const clippedTile = await sharp(await rasterise(headTileLinen, SQUIRCLE_SIZE))
  .composite([{ input: await rasterise(squircleMask, SQUIRCLE_SIZE), blend: 'dest-in' }])
  .png()
  .toBuffer();
const macMaster = await sharp(Buffer.from(shadowLayer), { density: RASTER_DENSITY })
  .resize(APP_ICON_SIZE, APP_ICON_SIZE)
  .composite([{ input: clippedTile, left: SQUIRCLE_INSET, top: SQUIRCLE_INSET }])
  .png()
  .toBuffer();

// The macOS asset catalog takes each base size at @1x and @2x (2x the pixels).
const MAC_BASE_SIZES = [16, 32, 128, 256, 512] as const;
await Promise.all([
  write(
    appIconDir,
    'universal-icon-1024@1x.png',
    await rasteriseOpaque(headTileLinen, APP_ICON_SIZE),
  ),
  write(
    appIconDir,
    'universal-icon-1024-dark@1x.png',
    await rasteriseOpaque(headTileUmber, APP_ICON_SIZE),
  ),
  write(
    appIconDir,
    'universal-icon-1024-tinted@1x.png',
    await rasteriseOpaque(headTinted, APP_ICON_SIZE),
  ),
  ...MAC_BASE_SIZES.flatMap((base) =>
    [1, 2].map(async (scale) =>
      write(
        appIconDir,
        `mac-icon-${base}@${scale}x.png`,
        await sharp(macMaster)
          .resize(base * scale, base * scale, { kernel: 'lanczos3' })
          .png({ compressionLevel: 9 })
          .toBuffer(),
      ),
    ),
  ),
]);

// The in-app `LargeIcon` image set (128 pt at 1x, 2x, 3x) and the host web
// view's `Icon.png`.
const LARGE_ICON_POINTS = 128;
await Promise.all([
  ...[1, 2, 3].map(async (scale) =>
    write(
      largeIconDir,
      scale === 1 ? '128.png' : `128@${scale}x.png`,
      await rasterise(headFree, LARGE_ICON_POINTS * scale),
    ),
  ),
  write(safariResourcesDir, 'Icon.png', await rasterise(headRoundLinen, LARGE_ICON_POINTS)),
]);

// The private diagnostics extension wears the idle head, so it never passes for
// the published product.
await Promise.all(
  [16, 32, 48, 128].map(async (size) =>
    write(diagnosticsIconDir, `${size}.png`, await rasterise(headIdle, size)),
  ),
);
