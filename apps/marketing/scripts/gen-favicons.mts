/**
 * Generate the site's icon assets from the logo package's SVG files.
 *
 * Reads two files through `@movar/logo` and writes:
 *   - public/icon.svg             byte copy of `head-free.svg` (the head alone)
 *   - public/favicon.ico          16 + 32 px PNG-encoded ICO entries, from
 *                                 `head-free.svg`, transparent ground — the
 *                                 path every browser auto-requests
 *   - public/icon-32.png          32 px, from `head-free.svg`, transparent
 *                                 (for <link rel=icon type=image/png>)
 *   - public/apple-touch-icon.png 180 px, from `head-tile-linen.svg`, full
 *                                 bleed and opaque: iOS applies its own mask
 *
 * Rasterised with sharp (libvips → librsvg), the same engine the extension's
 * icon script uses.
 *
 * Run by hand after the logo files change:
 *   pnpm --filter @movar/marketing gen:favicons
 *
 * The outputs are committed to git; the build does not regenerate them, like
 * the committed OG PNGs (see capture-og-images.mts).
 */
import { copyFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const here = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(here, '..', 'public');
const headFree = fileURLToPath(import.meta.resolve('@movar/logo/svg/head-free.svg'));
const headTileLinen = fileURLToPath(import.meta.resolve('@movar/logo/svg/head-tile-linen.svg'));

/** Rasterise an SVG file to a square PNG buffer of `size` px. */
function render(file: string, size: number, opaque = false): Promise<Buffer> {
  const image = sharp(file, { density: 384 }).resize(size, size);
  return (opaque ? image.removeAlpha() : image).png().toBuffer();
}

/** Wrap one or more PNG buffers into a single .ico container. */
function buildIco(images: { size: number; data: Buffer }[]): Buffer {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // image type: 1 = icon
  header.writeUInt16LE(images.length, 4); // number of images

  const entries: Buffer[] = [];
  const payloads: Buffer[] = [];
  let offset = 6 + images.length * 16;
  for (const { size, data } of images) {
    const entry = Buffer.alloc(16);
    entry.writeUInt8(size >= 256 ? 0 : size, 0); // width (0 => 256)
    entry.writeUInt8(size >= 256 ? 0 : size, 1); // height
    entry.writeUInt8(0, 2); // palette count
    entry.writeUInt8(0, 3); // reserved
    entry.writeUInt16LE(1, 4); // color planes
    entry.writeUInt16LE(32, 6); // bits per pixel
    entry.writeUInt32LE(data.length, 8); // size of PNG payload
    entry.writeUInt32LE(offset, 12); // offset of PNG payload
    entries.push(entry);
    payloads.push(data);
    offset += data.length;
  }
  return Buffer.concat([header, ...entries, ...payloads]);
}

copyFileSync(headFree, path.join(publicDir, 'icon.svg'));
writeFileSync(path.join(publicDir, 'icon-32.png'), await render(headFree, 32));
// The tile is full bleed; dropping the alpha channel keeps the output opaque.
writeFileSync(path.join(publicDir, 'apple-touch-icon.png'), await render(headTileLinen, 180, true));

const icoImages = await Promise.all(
  [16, 32].map(async (size) => ({ size, data: await render(headFree, size) })),
);
writeFileSync(path.join(publicDir, 'favicon.ico'), buildIco(icoImages));

console.log('Wrote icon.svg, favicon.ico, icon-32.png, apple-touch-icon.png to', publicDir);
