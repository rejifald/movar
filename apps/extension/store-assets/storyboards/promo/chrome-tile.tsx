import type { CSSProperties, JSX } from 'react';

import birdUrl from '@movar/logo/svg/bird-contour-light.svg';

/**
 * Chrome Web Store promo tile — 440×280 React composition captured by the
 * Storybook → Playwright pipeline.
 *
 * Layout: the stacked lockup centred on the brand umber ground — the
 * kestrel (`bird-contour-light.svg`, always an image, never recoloured or
 * cropped) with the `Movar` name in near white beneath it. No tagline, no
 * accent dot. The stacked lockup stays local to this file until a second
 * surface needs it.
 *
 * Colours and the display family come from the `@movar/theme` CSS
 * variables the Storybook preview loads; only the geometry is fixed here.
 *
 * Why pixel-precise inline styles instead of Tailwind: the deliverable
 * is a fixed-size PNG. Hard-wiring 440×280 here means the Storybook
 * → Playwright capture is exact, and the same dimensions can't drift
 * if Tailwind config or viewport assumptions change later.
 */
export function ChromeTile(): JSX.Element {
  return (
    <div style={frameStyle}>
      <img src={birdUrl} alt="" width={BIRD_WIDTH} style={birdStyle} />
      <p style={nameStyle}>Movar</p>
    </div>
  );
}

const TILE_WIDTH = 440;
const TILE_HEIGHT = 280;
const BIRD_WIDTH = 202;
const NAME_SIZE = 40;
const NAME_GAP = 14;
const NAME_WEIGHT = 800;

const frameStyle: CSSProperties = {
  width: TILE_WIDTH,
  height: TILE_HEIGHT,
  background: 'var(--brand-umber)',
  colorScheme: 'light',
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  justifyContent: 'center',
  boxSizing: 'border-box',
  overflow: 'hidden',
};

const birdStyle: CSSProperties = {
  display: 'block',
  width: BIRD_WIDTH,
  height: 'auto',
};

const nameStyle: CSSProperties = {
  margin: `${NAME_GAP}px 0 0`,
  fontFamily: 'var(--font-display)',
  fontWeight: NAME_WEIGHT,
  fontSize: NAME_SIZE,
  lineHeight: 1,
  letterSpacing: 'var(--tracking-display)',
  color: 'var(--brand-white)',
};
