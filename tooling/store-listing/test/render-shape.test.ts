import { Children } from 'react';
import type { ReactElement } from 'react';
import { describe, expect, it } from 'vitest';
import {
  ANDROID_GENERIC,
  DEFAULT_EDGE_FRACTION,
  DEVICE_PROFILES,
  IPAD_PRO_13_M5,
  IPHONE_17_PRO_MAX,
  phoneShape,
  readPngSize,
  resolveDevice,
  unknownDevice,
} from '../src/render/index.js';
import { placeLogo } from '../src/render/layout-shared.js';
import { LogoRow } from '../src/render/pieces.js';
import { loadHeadUri } from '../src/render/render.js';
import { colorDarkOverrides, colorLight } from '../../../packages/theme/src/tokens.js';
import { PALETTE, ACCENT, ACCENT_ON_DARK } from '../src/render/palette.js';
import sharp from 'sharp';

const profiles = [...DEVICE_PROFILES, unknownDevice(1000, 1700)];
/** The 3.5 % edge is a phone rule; the iPad keeps its own physical edge. */
const phones = profiles.filter((p) => p !== IPAD_PRO_13_M5);

describe('phoneShape', () => {
  it('the iPad keeps its physical edge (~8.4 mm, ~4.3 % of the screen width)', () => {
    for (const screenWidth of [300, 1470, 2000]) {
      const shape = phoneShape(screenWidth, IPAD_PRO_13_M5);
      expect((shape.edge / screenWidth) * 100).toBeCloseTo(4.26, 1);
    }
  });

  it('the iPad screen corner leaves the status-bar clock uncut', () => {
    // iPadOS draws the clock from (52, 22) px of a 2064 px wide capture (CI run 20).
    const r = phoneShape(2064, IPAD_PRO_13_M5).screenRadius;
    const [x, y] = [52, 22];
    // Outside the corner square the arc can't reach it; inside, it must be within the arc.
    const cut = x < r && y < r && Math.hypot(r - x, r - y) > r;
    expect(cut).toBe(false);
  });

  it.each(phones.map((p) => [p.id, p] as const))(
    'edge is 3.5 % (+-0.1) of the screen width for %s at any size',
    (_id, profile) => {
      for (const screenWidth of [300, 761, 1076, 2000]) {
        const shape = phoneShape(screenWidth, profile);
        expect((shape.edge / screenWidth) * 100).toBeGreaterThan(DEFAULT_EDGE_FRACTION * 100 - 0.1);
        expect((shape.edge / screenWidth) * 100).toBeLessThan(DEFAULT_EDGE_FRACTION * 100 + 0.1);
      }
    },
  );

  it.each(profiles.map((p) => [p.id, p] as const))(
    'rim + bezel = edge and radii nest for %s',
    (_id, profile) => {
      const shape = phoneShape(1000, profile);
      expect(shape.rim + shape.bezel).toBeCloseTo(shape.edge, 9);
      expect(shape.bezelRadius).toBeCloseTo(shape.screenRadius + shape.bezel, 9);
      expect(shape.bodyRadius).toBeCloseTo(shape.screenRadius + shape.edge, 9);
      expect(shape.rim).toBeGreaterThan(0);
      expect(shape.bezel).toBeGreaterThan(shape.rim);
    },
  );

  it('scales linearly: the bezel never thins relative to the screen', () => {
    const big = phoneShape(1076, IPHONE_17_PRO_MAX);
    const small = phoneShape(538, IPHONE_17_PRO_MAX);
    expect(big.bezel / big.screenWidth).toBeCloseTo(small.bezel / small.screenWidth, 9);
  });

  it('keeps the iPhone 17 Pro Max body at its real 78.0 x 163.4 mm ratio', () => {
    expect(phoneShape(1000, IPHONE_17_PRO_MAX).bodyRatio).toBeCloseTo(163.4 / 78, 9);
    expect(phoneShape(1000, ANDROID_GENERIC).bodyRatio).toBeCloseTo(165.04 / 77.04, 9);
  });
});

describe('resolveDevice', () => {
  it('matches iPhone and Android captures, derives a profile for anything else', () => {
    expect(resolveDevice(1320, 2868).id).toBe('iphone-17-pro-max');
    expect(resolveDevice(1080, 2400).id).toBe('android-generic');
    const unknown = resolveDevice(1000, 1700);
    expect(unknown.id).toBe('unknown');
    expect(unknown.displayMm.h / unknown.displayMm.w).toBeCloseTo(1.7, 9);
  });
});

describe('readPngSize', () => {
  it('reads the real size from the header, whatever it is', async () => {
    for (const [width, height] of [
      [1320, 2868],
      [1080, 2400],
      [1000, 1700],
      [37, 91],
    ] as const) {
      const png = await sharp({ create: { width, height, channels: 3, background: '#fff' } })
        .png()
        .toBuffer();
      expect(readPngSize(png)).toEqual({ width, height });
    }
  });

  it('rejects non-PNG input', () => {
    expect(() => readPngSize(new Uint8Array(40))).toThrow(/Not a PNG/);
  });
});

describe('palette', () => {
  it('mirrors the design tokens', () => {
    expect(PALETTE.light.ground).toBe(colorLight['surface-3']);
    expect(PALETTE.dark.ground).toBe(colorDarkOverrides.surface);
    expect(PALETTE.light.ink).toBe(colorLight['ink-strong']);
    expect(PALETTE.dark.ink).toBe(colorDarkOverrides['ink-strong']);
    expect(PALETTE.light.brandInk).toBe(colorLight['brand-ink']);
    expect(PALETTE.dark.brandInk).toBe(colorDarkOverrides['brand-ink']);
    expect(PALETTE.light.captionDot).toBe(colorLight['ink-soft']);
    expect(PALETTE.dark.captionDot).toBe(colorDarkOverrides['ink-soft']);
    expect(ACCENT).toBe(colorLight.accent);
    expect(ACCENT_ON_DARK).toBe(colorDarkOverrides.accent);
    // The accent on a dark ground (ground, or the light tone's pill) takes the dark fill.
    expect(PALETTE.light.captionAccent).toBe(ACCENT);
    expect(PALETTE.dark.captionAccent).toBe(ACCENT_ON_DARK);
    expect(PALETTE.light.ctaChip).toBe(ACCENT_ON_DARK);
    expect(PALETTE.dark.ctaChip).toBe(ACCENT);
  });
});

describe('LogoRow', () => {
  const layout = { logo: { x: 10, y: 20, markSize: 84, fontSize: 52 } };
  const headUri = 'data:image/svg+xml;base64,PHN2Zy8+';
  interface Piece {
    type: string;
    props: {
      src?: string;
      width?: number;
      height?: number;
      style: Record<string, unknown>;
      children?: unknown;
    };
  }
  const row = LogoRow({ layout, tone: 'light', headUri });
  const pieces = Children.toArray(
    (row.props as { children: ReactElement[] }).children,
  ) as unknown as Piece[];
  const [head, name] = pieces;

  function colourOf(tone: 'light' | 'dark'): unknown {
    const toned = LogoRow({ layout, tone, headUri });
    const [, toneName] = Children.toArray(
      (toned.props as { children: ReactElement[] }).children,
    ) as unknown as Piece[];
    return toneName?.props.style['color'];
  }

  it('holds one image: the head file, markSize square', () => {
    expect(pieces.filter((piece) => piece.type === 'img')).toHaveLength(1);
    expect(head?.props.src).toBe(headUri);
    expect(head?.props.width).toBe(84);
    expect(head?.props.height).toBe(84);
  });

  it('puts a quarter of the head between it and the name, tracked at -0.02em', () => {
    expect(name?.props.style['marginLeft']).toBe(84 * 0.25);
    expect(name?.props.style['letterSpacing']).toBe('-0.02em');
    expect(name?.props.children).toBe('Мовар');
  });

  it('sets the name at 0.62 of the head, as placeLogo lays it out', () => {
    const placed = placeLogo((value) => value, 0, 0, 84);
    expect(placed.fontSize).toBe(Math.round(84 * 0.62));
    expect(name?.props.style['fontSize']).toBe(layout.logo.fontSize);
  });

  it('colours the name with the brand ink of its tone, not the headline ink', () => {
    expect(colourOf('light')).toBe('#26170f');
    expect(colourOf('dark')).toBe('#f4d9c3');
    expect(colourOf('light')).not.toBe(PALETTE.light.ink);
    expect(colourOf('dark')).not.toBe(PALETTE.dark.ink);
  });

  it('reads the head from @movar/logo', async () => {
    const uri = await loadHeadUri();
    expect(uri.startsWith('data:image/svg+xml;base64,')).toBe(true);
    expect(Buffer.from(uri.split(',')[1] ?? '', 'base64').toString()).toContain('<svg');
  });
});
