// Referenced by path: `@movar/app-shell` and `@movar/options-ui` compile this source through
// the `@movar/ui` alias and load no bundler types of their own.
// eslint-disable-next-line @typescript-eslint/triple-slash-reference -- see above; an `import` of a .d.ts would emit nothing and break bundling
/// <reference path="./asset-modules.d.ts" />
import headUrl from '@movar/logo/svg/head-free.svg';
import type { JSX } from 'react';

const DEFAULT_SIZE = 20;

export interface BrandMarkProps {
  /** Rendered px, square. The mark is a logo, so its size is per-surface rather than a
   *  rung of the icon-glyph ladder (`iconSize` in `@movar/theme`). */
  size?: number;
  className?: string;
  /** Accessible name. Omit to render the mark as decorative. */
  title?: string;
}

/**
 * The Movar mark as it sits on a product surface: the full-colour kestrel head.
 *
 * The head owns its colours, so it is always an `<img>` of its SVG file: never inlined,
 * never recoloured with `currentColor`, never given a tile.
 */
export function BrandMark({
  size = DEFAULT_SIZE,
  className,
  title,
}: Readonly<BrandMarkProps>): JSX.Element {
  return (
    <img
      src={headUrl}
      width={size}
      height={size}
      alt={title ?? ''}
      aria-hidden={title === undefined ? true : undefined}
      className={className}
    />
  );
}
