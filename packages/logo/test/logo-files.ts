/** The logo files the package promises, by name. One list, so a rename is one edit. */
export const LOGO_FILES = [
  'head-free.svg',
  'head-free-idle.svg',
  'head-round-linen.svg',
  'head-tile-linen.svg',
  'head-tile-umber.svg',
  'head-tinted.svg',
  'head-idle.svg',
  'glyph.svg',
  'glyph-small.svg',
  'bird-plain.svg',
  'bird-contour-light.svg',
] as const;

export const HEAD_FILES = LOGO_FILES.filter((name) => name.startsWith('head-'));

export const GLYPH_FILES = LOGO_FILES.filter((name) => name.startsWith('glyph'));

export const SQUARE_FILES = [...HEAD_FILES, ...GLYPH_FILES];
