// A reference by path, not an import: projects that compile this source through the
// `@movar/ui` alias load no bundler client types, so the `*.svg?raw` declaration has to ride along.
// eslint-disable-next-line @typescript-eslint/triple-slash-reference -- see above
/// <reference path="./asset-modules.d.ts" />
import headIdleSvg from '@movar/logo/svg/head-free-idle.svg?raw';
import headSvg from '@movar/logo/svg/head-free.svg?raw';
import type { JSX } from 'react';

import { actionIconSvg, defaultActionIconSvg } from './action-icon-svg';
import type { ActionIconState } from './action-icon-svg';

// The state catalogue + SVG string live on the `./action-icon-svg` sub-path and
// are re-exported from the package barrel (`index.ts`); no need to re-export them
// here too. This wrapper's own surface is just <ActionIcon> + its props.

const ART = { head: headSvg, headIdle: headIdleSvg };

export interface ActionIconProps {
  /** Which toolbar posture to render; `default` is the picture before any state is resolved. */
  state: ActionIconState | 'default';
  /** Rendered edge length in px. Defaults to 48 (comfortable in Storybook / a
   *  settings preview); the real toolbar uses 16/32/48/128 rasters. */
  size?: number;
  /** Accessible name. Omit to render the icon aria-hidden (decorative). */
  title?: string;
  className?: string;
}

/**
 * React wrapper around {@link actionIconSvg} — a preview of the browser's
 * toolbar button in a given state, for Storybook and any in-app "here's what
 * the toolbar looks like" surface.
 *
 * It shows the canonical SVG string as an `<img>` with a data URL, never as
 * inlined markup: the head file's own ids and classes would otherwise collide
 * with every other copy of it on the page. The toolbar icon is a static raster
 * asset (fixed hex, no theme reactivity), and sharing the one string keeps this
 * preview honest against what actually rasterises and ships.
 */
export function ActionIcon({
  state,
  size = 48,
  title,
  className,
}: Readonly<ActionIconProps>): JSX.Element {
  const svg = state === 'default' ? defaultActionIconSvg(ART) : actionIconSvg(state, ART);
  return (
    <img
      className={className}
      src={`data:image/svg+xml,${encodeURIComponent(svg)}`}
      width={size}
      height={size}
      alt={title ?? ''}
      style={{ display: 'block' }}
    />
  );
}
