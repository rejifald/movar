import type { CSSProperties, JSX } from 'react';

import { BRAND_NAME } from '@movar/brand';
import { colorLight, fontFamily } from '@movar/theme';
import birdUrl from '@movar/logo/svg/bird-plain.svg?url';

import { strings } from '../i18n';
import type { Locale } from '../i18n';

export interface OgCardProps {
  lang?: Locale;
}

/**
 * Open Graph share card — rendered at the canonical 1200×630 social
 * preview size. Storybook (`Marketing/OG/Default`) hosts the live
 * component; `apps/marketing/scripts/capture-og-images.mts` screenshots
 * each locale story into `public/og/<lang>/01-default.png`, which
 * `BaseLayout.astro` then references from `<meta property="og:image">`.
 *
 * Pixel-precise inline sizing: the OG image is a fixed-size picture, so the
 * wrapper and every part of it are placed in exact pixels instead of
 * responsive Tailwind units. Locking the dimensions here means the capture
 * script can't crop the card if a future viewport change drifts.
 *
 * Colours come from `@movar/theme`'s typed tokens, pinned to the **light**
 * palette (`color.light.*`): social network crawlers don't honour
 * `prefers-color-scheme`, so a dark-mode visitor would otherwise see the link
 * preview captured against a dark surface nobody else sees. The card draws no
 * accent colour: a near-black name, umber type and the kestrel on the site's own
 * near-white ground. The name stands without the head, because the whole bird is
 * already the logo here and a card shows it once.
 */
export function OgCard({ lang = 'en' }: Readonly<OgCardProps>): JSX.Element {
  const t = strings[lang].og;
  return (
    <div style={frameStyle}>
      <p style={nameStyle}>{BRAND_NAME[lang]}</p>

      <div style={taglineStackStyle}>
        <p style={taglineLineStyle}>{t.taglineLine1}</p>
        <p style={taglineLineStyle}>{t.taglineLine2}</p>
      </div>

      <p style={captionStyle}>{t.caption}</p>

      <img src={birdUrl} alt="" style={birdStyle} />
    </div>
  );
}

const CARD_WIDTH = 1200;
const CARD_HEIGHT = 630;
const MARGIN_LEFT = 72;
const MARGIN_BOTTOM = 64;
const NAME_TOP = 76;
const NAME_FONT_SIZE = 40;
const NAME_TRACKING = '-0.02em';
const TAGLINE_TOP = '36%';
const TAGLINE_MAX_WIDTH = 624;
const TAGLINE_FONT_SIZE = 76;
const TAGLINE_LINE_HEIGHT = 1.04;
/** The card's own measure from the kestrel-brand anatomy (§5.9); no theme token has −0.025em. */
const TAGLINE_TRACKING = '-0.025em';
const CAPTION_FONT_SIZE = 23;
const BIRD_WIDTH = 480;
const BIRD_MARGIN_RIGHT = 54;

const BG = colorLight.bg;
const NAME_COLOR = colorLight['brand-black'];
const TAGLINE_COLOR = colorLight['brand-umber'];
const CAPTION_COLOR = colorLight['brand-charcoal'];

const frameStyle: CSSProperties = {
  width: CARD_WIDTH,
  height: CARD_HEIGHT,
  position: 'relative',
  background: BG,
  color: TAGLINE_COLOR,
  fontFamily: fontFamily.sans,
  colorScheme: 'light',
  overflow: 'hidden',
};

const nameStyle: CSSProperties = {
  position: 'absolute',
  top: NAME_TOP,
  left: MARGIN_LEFT,
  margin: 0,
  fontFamily: fontFamily.display,
  fontWeight: 800,
  fontSize: NAME_FONT_SIZE,
  lineHeight: 1,
  letterSpacing: NAME_TRACKING,
  color: NAME_COLOR,
};

const taglineStackStyle: CSSProperties = {
  position: 'absolute',
  left: MARGIN_LEFT,
  top: TAGLINE_TOP,
  maxWidth: TAGLINE_MAX_WIDTH,
};

const taglineLineStyle: CSSProperties = {
  margin: 0,
  fontFamily: fontFamily.display,
  fontWeight: 800,
  fontSize: TAGLINE_FONT_SIZE,
  lineHeight: TAGLINE_LINE_HEIGHT,
  letterSpacing: TAGLINE_TRACKING,
  color: TAGLINE_COLOR,
};

const captionStyle: CSSProperties = {
  position: 'absolute',
  left: MARGIN_LEFT,
  bottom: MARGIN_BOTTOM,
  margin: 0,
  fontFamily: fontFamily.sans,
  fontSize: CAPTION_FONT_SIZE,
  fontWeight: 400,
  color: CAPTION_COLOR,
};

const birdStyle: CSSProperties = {
  position: 'absolute',
  right: BIRD_MARGIN_RIGHT,
  top: '50%',
  transform: 'translateY(-50%)',
  width: BIRD_WIDTH,
  height: 'auto',
};
