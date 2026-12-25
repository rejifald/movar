/**
 * Colours for the framing renderer. Hexes mirror `packages/theme/src/tokens.ts`
 * (a test pins them to it); they are copied rather than imported because this
 * package does not depend on `@movar/theme`.
 */

export type GroundTone = 'light' | 'dark';

export interface TonePalette {
  /** Flat ground used until a background image is provided. */
  ground: string;
  /** Headline. */
  ink: string;
  /** The name beside the bird: near black on a light ground, near white on a dark one. */
  brandInk: string;
  /** CTA pill fill / label. */
  ctaFill: string;
  ctaLabel: string;
  /** Soft shadow under the phone. */
  shadow: string;
  /** The "without Movar" caption's dot (the "with" dot is `captionAccent`). */
  captionDot: string;
  /** The "with Movar" caption's dot; sits on `ground`. */
  captionAccent: string;
  /** The CTA arrow chip; sits on the `ctaFill` pill. */
  ctaChip: string;
}

export const ACCENT = '#166534'; // tokens: colorLight.accent
export const ACCENT_ON_DARK = '#15803d'; // tokens: colorDark.accent
const INK_STRONG = '#1c1917'; //    tokens: colorLight['ink-strong']
const PAPER = '#fafaf9'; //         tokens: colorDarkOverrides['ink-strong']

export const PALETTE: Record<GroundTone, TonePalette> = {
  light: {
    ground: '#edeae6', // tokens: colorLight['surface-3'] (warm stone)
    ink: INK_STRONG,
    brandInk: INK_STRONG, // tokens: colorLight['brand-ink']
    ctaFill: INK_STRONG,
    ctaLabel: PAPER,
    shadow: 'rgba(28, 25, 23, 0.34)',
    captionDot: '#57534e', // tokens: colorLight['ink-soft']
    captionAccent: ACCENT,
    ctaChip: ACCENT_ON_DARK,
  },
  dark: {
    ground: '#1c1917', // tokens: colorDarkOverrides.surface
    ink: PAPER,
    brandInk: PAPER, // tokens: colorDarkOverrides['brand-ink']
    ctaFill: PAPER,
    ctaLabel: INK_STRONG,
    shadow: 'rgba(0, 0, 0, 0.55)',
    captionDot: '#a8a29e', // tokens: colorDarkOverrides['ink-soft']
    captionAccent: ACCENT_ON_DARK,
    ctaChip: ACCENT,
  },
};

/** The device's black bezel. Near-black but not pure, so `measure.ts` can find it. */
export const BEZEL_COLOR = '#060607';
