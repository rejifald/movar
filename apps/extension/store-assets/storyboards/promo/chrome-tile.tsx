import type { CSSProperties, JSX } from 'react';

import birdUrl from '@movar/logo/svg/bird-contour-light.svg';

/**
 * Chrome Web Store promo tile — 440×280 React composition captured by the
 * Storybook → Playwright pipeline.
 *
 * Layout: one row centred on the brand umber ground — the kestrel
 * (`bird-contour-light.svg`, always an image, never recoloured or cropped) at
 * the left, the `Movar` name in near white and the tagline at the right. The
 * store shows one tile to every locale, so both are English. The row stays
 * local to this file until a second surface needs it.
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
      <div>
        <p style={nameStyle}>Movar</p>
        <p style={taglineStyle}>
          Keep the internet
          <br />
          in your language.
        </p>
      </div>
    </div>
  );
}

const TILE_WIDTH = 440;
const TILE_HEIGHT = 280;
const BIRD_WIDTH = 196;
const BIRD_GAP = 18;
const NAME_SIZE = 48;
const NAME_WEIGHT = 800;
const TAGLINE_SIZE = 20;
const TAGLINE_GAP = 12;
const TAGLINE_LINE_HEIGHT = 1.25;

const frameStyle: CSSProperties = {
  width: TILE_WIDTH,
  height: TILE_HEIGHT,
  background: 'var(--brand-umber)',
  colorScheme: 'light',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: BIRD_GAP,
  boxSizing: 'border-box',
  overflow: 'hidden',
};

const birdStyle: CSSProperties = {
  flex: '0 0 auto',
  display: 'block',
  width: BIRD_WIDTH,
  height: 'auto',
};

const nameStyle: CSSProperties = {
  margin: 0,
  fontFamily: 'var(--font-display)',
  fontWeight: NAME_WEIGHT,
  fontSize: NAME_SIZE,
  lineHeight: 1,
  letterSpacing: 'var(--tracking-display)',
  color: 'var(--brand-white)',
};

const taglineStyle: CSSProperties = {
  margin: `${TAGLINE_GAP}px 0 0`,
  fontFamily: 'var(--font-sans)',
  fontWeight: 400,
  fontSize: TAGLINE_SIZE,
  lineHeight: TAGLINE_LINE_HEIGHT,
  color: 'var(--brand-linen)',
  whiteSpace: 'nowrap',
};
