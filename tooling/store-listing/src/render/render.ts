import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { Resvg } from '@resvg/resvg-js';
import satori from 'satori';
import sharp from 'sharp';
import { splitPicture } from './split-picture.js';
import { createElement as h } from 'react';
import type { ReactElement } from 'react';
import { resolveDevice } from './devices.js';
import type { DeviceProfile } from './devices.js';
import { loadFonts } from './fonts.js';
import {
  assertLayout,
  computeLayout,
  headlineFontSize,
  headlineWidth,
  HEADLINE_LINE_HEIGHT,
  MAX_HEADLINE_LINES,
} from './layout.js';
import type { CtaSpec, Layout, SplitSpec } from './layout.js';
import type { GroundTone } from './palette.js';
import {
  Cta,
  dataUri,
  Ground,
  Headline,
  headlineStyle,
  LogoRow,
  Phone,
  Seam,
  ShadowLayer,
} from './pieces.js';
import type { SplitTagLabels } from './pieces.js';
import { readPngSize } from './png.js';
import type { PixelSize } from './png.js';

let cachedHeadUri: string | undefined;

/** The kestrel head (`head-free.svg` of `@movar/logo`) as a data URI, read once. */
export async function loadHeadUri(): Promise<string> {
  cachedHeadUri ??= dataUri(
    'image/svg+xml',
    await readFile(fileURLToPath(import.meta.resolve('@movar/logo/svg/head-free.svg'))),
  );
  return cachedHeadUri;
}

export interface ShotSpec {
  canvas: PixelSize;
  /** The real app capture with Movar on (the top part): PNG bytes or a path to one. */
  capture: Uint8Array | string;
  /** The same screen with Movar off (the bottom part). Same size as `capture`. */
  before: Uint8Array | string;
  /** Where the seam goes, as a share of the screen height. */
  split: SplitSpec;
  /** The seam captions, in the shot's locale. */
  tags: SplitTagLabels;
  ground: GroundTone;
  /** Background image path (PNG/JPG), drawn cover-fit. Flat token colour when absent. */
  background?: string | undefined;
  headline: string;
  /** Ad CTA pill; must not cover screen content. */
  cta?: CtaSpec | undefined;
  /** Force a device profile instead of matching the capture's ratio. */
  device?: DeviceProfile | undefined;
}

export interface ShotPlan {
  layout: Layout;
  captureBytes: Uint8Array;
  beforeBytes: Uint8Array;
}

const BASELINE_TOLERANCE = 0.5;
const MEASURE_SPARE_LINES = 4;

async function loadCapture(capture: Uint8Array | string): Promise<Uint8Array> {
  return typeof capture === 'string' ? new Uint8Array(await readFile(capture)) : capture;
}

function parseBaselines(svg: string): number {
  const ys = [...svg.matchAll(/<text\b[^>]*?\sy="([-\d.]+)"/g)].map((match) => Number(match[1]));
  const distinct: number[] = [];
  for (const y of ys.toSorted((a, b) => a - b)) {
    const last = distinct.at(-1);
    if (last === undefined || y - last > BASELINE_TOLERANCE) distinct.push(y);
  }
  return distinct.length;
}

/**
 * Counts the lines a headline wraps to by rendering it with Satori (glyphs left
 * as `<text>`) and counting distinct text baselines in the SVG it emits.
 */
export async function measureHeadlineLinesAt(
  text: string,
  metrics: { fontSize: number; lineHeight: number },
  width: number,
): Promise<number> {
  const svg = await satori(h('div', { style: { ...headlineStyle(metrics), width } }, text), {
    width,
    height: metrics.lineHeight * (MAX_HEADLINE_LINES + MEASURE_SPARE_LINES),
    fonts: loadFonts(),
    embedFont: false,
  });
  const lines = parseBaselines(svg);
  if (lines === 0) throw new Error('Headline produced no text; is the font loaded?');
  return lines;
}

async function measureHeadlineLines(text: string, canvasWidth: number): Promise<number> {
  const fontSize = headlineFontSize(canvasWidth);
  return measureHeadlineLinesAt(
    text,
    { fontSize, lineHeight: Math.round(fontSize * HEADLINE_LINE_HEIGHT) },
    headlineWidth(canvasWidth),
  );
}

/** Everything needed to draw a shot, without drawing it. Does not run the guards. */
export async function planShot(spec: ShotSpec): Promise<ShotPlan> {
  const captureBytes = await loadCapture(spec.capture);
  const beforeBytes = await loadCapture(spec.before);
  const capture = readPngSize(captureBytes);
  const device = spec.device ?? resolveDevice(capture.width, capture.height);
  const headlineLines = await measureHeadlineLines(spec.headline, spec.canvas.width);
  const layout = computeLayout({
    canvas: spec.canvas,
    capture,
    beforeCapture: readPngSize(beforeBytes),
    device,
    split: spec.split,
    headlineLines,
    cta: spec.cta,
  });
  return { layout, captureBytes, beforeBytes };
}

async function backgroundUri(
  path: string | undefined,
  size: PixelSize,
): Promise<string | undefined> {
  if (path === undefined) return undefined;
  const fitted = await sharp(path)
    .resize(size.width, size.height, { fit: 'cover', position: 'centre' })
    .png()
    .toBuffer();
  return dataUri('image/png', fitted);
}

/** The split screen picture: the after rows on top, the before rows below, at capture size. */
async function splitScreen(layout: Layout, after: Uint8Array, before: Uint8Array): Promise<Buffer> {
  const { capture, split } = layout;
  return splitPicture(
    capture,
    { bytes: after, rows: split.afterSlice },
    { bytes: before, rows: split.beforeSlice },
  );
}

/** The seam line's colour, as the framed shot draws it. */
const SCREEN_SEAM = { r: 0x1c, g: 0x19, b: 0x17, alpha: 1 } as const;

/**
 * The bare split screen for the website: both parts and the seam line, at
 * capture resolution scaled to `width`, as WebP. No ground, headline or
 * phone: the page draws the device frame and the captions as real text.
 */
export async function renderScreen(plan: ShotPlan, width: number): Promise<Buffer> {
  const { layout, captureBytes, beforeBytes } = plan;
  const { capture, split, phone } = layout;
  const lineRows = Math.max(
    1,
    Math.round((split.seam.height * capture.height) / phone.screen.height),
  );
  const line = await sharp({
    create: { width: capture.width, height: lineRows, channels: 4, background: SCREEN_SEAM },
  })
    .png()
    .toBuffer();
  const composed = await sharp(await splitScreen(layout, captureBytes, beforeBytes))
    .composite([{ input: line, left: 0, top: split.afterSlice.height - Math.round(lineRows / 2) }])
    .png()
    .toBuffer();
  return sharp(composed).resize({ width }).webp({ quality: 82 }).toBuffer();
}

/**
 * Draws a shot: the ground, the logo row and the headline, then the caller's `scene` on top, rendered
 * through Satori and resvg to a losslessly re-encoded PNG. Portrait and landscape differ only in the
 * scene, so the frame and the encoding live here once.
 */
export async function renderBrandedShot(
  frame: {
    canvas: PixelSize;
    layout: Pick<Layout, 'logo' | 'headline'>;
    tone: GroundTone;
    /** Already cover-fitted to the canvas, as a data URI. */
    imageUri: string | undefined;
    headline: string;
  },
  scene: (ReactElement | null)[],
): Promise<Buffer> {
  const { canvas, layout, tone, imageUri, headline } = frame;
  const root: ReactElement = h(
    'div',
    {
      style: { display: 'flex', position: 'relative', width: canvas.width, height: canvas.height },
    },
    h(Ground, { tone, width: canvas.width, height: canvas.height, imageUri }),
    h(LogoRow, { layout, tone, headUri: await loadHeadUri() }),
    h(Headline, { layout, text: headline, tone }),
    ...scene,
  );
  const svg = await satori(root, { ...canvas, fonts: loadFonts() });
  const png = new Resvg(svg, {
    fitTo: { mode: 'original' },
    font: { loadSystemFonts: false },
  })
    .render()
    .asPng();
  // The set is committed for the App Store upload: re-encode losslessly at full
  // effort (the concrete ground makes resvg's PNG ~1.5x larger, same pixels).
  return sharp(png).png({ compressionLevel: 9, adaptiveFiltering: true, effort: 10 }).toBuffer();
}

/** Draws an already-planned (and checked) layout. */
export async function renderLayout(
  plan: ShotPlan,
  spec: Pick<ShotSpec, 'ground' | 'background' | 'headline' | 'tags'>,
): Promise<Buffer> {
  const { layout, captureBytes, beforeBytes } = plan;
  const { canvas } = layout;
  const tone = spec.ground;
  return renderBrandedShot(
    {
      canvas,
      layout,
      tone,
      imageUri: await backgroundUri(spec.background, canvas),
      headline: spec.headline,
    },
    [
      h(ShadowLayer, { placement: layout.phone, canvasWidth: canvas.width, tone }),
      h(Phone, {
        placement: layout.phone,
        canvas,
        captureUri: dataUri('image/png', await splitScreen(layout, captureBytes, beforeBytes)),
      }),
      h(Seam, { layout, labels: spec.tags, tone }),
      layout.cta ? h(Cta, { cta: layout.cta, tone }) : null,
    ],
  );
}

/** Plans, runs every guard, and draws one shot. Throws `RenderGuardError` on a breach. */
export async function renderShot(spec: ShotSpec): Promise<Buffer> {
  const plan = await planShot(spec);
  assertLayout(plan.layout);
  return renderLayout(plan, spec);
}
