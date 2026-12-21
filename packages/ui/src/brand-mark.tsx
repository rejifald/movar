// Referenced by path: `@movar/app-shell` and `@movar/options-ui` compile this source through
// the `@movar/ui` alias and load no bundler types of their own.
// eslint-disable-next-line @typescript-eslint/triple-slash-reference -- see above; an `import` of a .d.ts would emit nothing and break bundling
/// <reference path="./asset-modules.d.ts" />
import glyphUrl from '@movar/logo/svg/glyph.svg';
import glyphSmallUrl from '@movar/logo/svg/glyph-small.svg';
import headUrl from '@movar/logo/svg/head-free.svg';
import type { CSSProperties, JSX } from 'react';

/** Below this size the glyph's detail would clog, so it takes the simplified cut. */
const SMALL_GLYPH_BELOW = 24;
const DEFAULT_HEAD_SIZE = 20;

export interface BrandMarkProps {
  /** Rendered px, square. The mark is a logo, so its size is per-surface rather than a
   *  rung of the icon-glyph ladder (`iconSize` in `@movar/theme`). Omit it where a
   *  stylesheet sizes the mark: a glyph then carries no width or height of its own and
   *  takes the small cut; a head falls back to 20. */
  size?: number;
  /** `head` is the full-colour kestrel; `glyph` is one flat colour, the caller's text colour. */
  variant?: 'head' | 'glyph';
  className?: string;
  /** Accessible name. Omit to render the mark as decorative. */
  title?: string;
}

/**
 * The Movar mark as it sits on a product surface.
 *
 * The head owns its colours, so it is always an `<img>` of its SVG file: never inlined,
 * never recoloured with `currentColor`, never given a tile. The glyph is the opposite: a
 * mask of the glyph file over a `currentColor` fill, so it follows the surrounding text.
 */
export function BrandMark({
  size,
  variant = 'head',
  className,
  title,
}: Readonly<BrandMarkProps>): JSX.Element {
  if (variant === 'glyph') return <GlyphMark size={size} className={className} title={title} />;

  const headSize = size ?? DEFAULT_HEAD_SIZE;
  return (
    <img
      src={headUrl}
      width={headSize}
      height={headSize}
      alt={title ?? ''}
      aria-hidden={title === undefined ? true : undefined}
      className={className}
    />
  );
}

interface GlyphMarkProps {
  size: number | undefined;
  className: string | undefined;
  title: string | undefined;
}

function GlyphMark({ size, className, title }: Readonly<GlyphMarkProps>): JSX.Element {
  const isSmall = size === undefined || size < SMALL_GLYPH_BELOW;
  const mask = `url("${isSmall ? glyphSmallUrl : glyphUrl}") center / contain no-repeat`;
  // The `-webkit-` form is for Safari's WebView; a CSS-sized call site gets no
  // dimensions here so its stylesheet decides.
  const style = {
    display: 'inline-block',
    backgroundColor: 'currentColor',
    mask,
    WebkitMask: mask,
    ...(size === undefined ? {} : { width: size, height: size }),
  } satisfies CSSProperties;

  return (
    <span
      role={title === undefined ? undefined : 'img'}
      aria-label={title}
      aria-hidden={title === undefined ? true : undefined}
      className={className}
      style={style}
    />
  );
}
