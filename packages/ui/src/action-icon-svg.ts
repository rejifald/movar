/**
 * Movar toolbar / "action" icon — the button that opens the popover.
 *
 * The icon is the kestrel's head, the same colour head at the same size in every
 * state: working, exempt, off, or waiting for a click. One state draws on it:
 * `paused` adds a pause sign, two bars on a small chip in the lower left, over
 * plain cheek and clear of the eye and the beak. The "needs a click" sign is the
 * browser's own badge, set by `apps/extension/src/lib/toolbar-icon.ts`.
 *
 * Every picture carries colour. Safari repaints a toolbar icon with no colour in
 * it in its accent colour, so a grey head showed there as a blue bird
 * (docs/design/kestrel-brand/anatomy.md §5.4).
 *
 * Each function returns the text of the head file as the caller passed it (the
 * text of `head-free.svg`), with the pause sign appended for `paused`. The module
 * reads no file and imports nothing from `@movar/logo`, so it loads in Node and in
 * a bundler; it is rasterised to PNG by `apps/extension/scripts/generate-icons.mts`
 * and handed to `browser.action.setIcon`.
 *
 * Exposed via the `./action-icon-svg` sub-path export (like `./tooltip-position`) so
 * the raster script, the service worker's type graph and the e2e suite can import it
 * without pulling the React index.
 */

/** The toolbar postures that carry a state. {@link defaultActionIconSvg} is the seventh picture. */
export type ActionIconState = 'active' | 'blocking' | 'paused' | 'off' | 'exempt' | 'attention';

export interface ActionIconStateMeta {
  key: ActionIconState;
  /** Short label for stories and docs. */
  label: string;
  /** One line: when the toolbar shows this, and what it maps to in the model. */
  summary: string;
}

/** Ordered catalogue — the single list the stories, the visual gallery, and any
 *  future docs iterate over, so adding / renaming / pruning a state is a
 *  one-line edit here rather than a change scattered across surfaces. */
export const ACTION_ICON_STATES: readonly ActionIconStateMeta[] = [
  {
    key: 'active',
    label: 'Active',
    summary: 'On and watching — the page is clean or already in a preferred language.',
  },
  {
    key: 'blocking',
    label: 'Blocking',
    summary: 'Actively hiding blocked-language content on this tab.',
  },
  {
    key: 'paused',
    label: 'Paused',
    summary: 'Snoozed — paused globally, or snoozed for this site.',
  },
  {
    key: 'off',
    label: 'Off',
    summary: 'Turned off with the master switch.',
  },
  {
    key: 'exempt',
    label: 'Exempt',
    summary: 'This site is on the allowlist — Movar stays out of the way here.',
  },
  {
    key: 'attention',
    label: 'Attention',
    summary:
      'Needs a click — reload to start on this tab, allow Movar access to the site, or the popup hit an error.',
  },
];

/** The text of the head file, supplied by the caller (`head-free.svg`). */
export interface ActionIconArt {
  head: string;
}

/** The pause sign's colours. Copies of the theme's `brand-linen`, `brand-umber` and
 *  `brand-white` (the test pins them): literals, because the picture is one raster for
 *  light and dark toolbars and this module imports nothing. */
const PAUSE_SIGN_COLOURS = {
  /** The line around the chip: it parts the chip from the hood and from a dark toolbar. */
  keyline: '#f6ecd9',
  chip: '#26170f',
  bars: '#fafaf9',
} as const;

/** The grid the pause sign is drawn on: one unit is one pixel of the 32 px icon, and
 *  every edge sits on an even unit, so the 16 px icon gets whole pixels too. */
const PAUSE_SIGN_GRID = 32;

/** The pause sign on its grid: a keyline, the chip, and two bars. */
const PAUSE_SIGN = [
  `<rect x="0" y="18" width="14" height="14" rx="4" fill="${PAUSE_SIGN_COLOURS.keyline}"/>`,
  `<rect x="1" y="19" width="12" height="12" rx="3" fill="${PAUSE_SIGN_COLOURS.chip}"/>`,
  `<rect x="4" y="22" width="2" height="6" rx="0.5" fill="${PAUSE_SIGN_COLOURS.bars}"/>`,
  `<rect x="8" y="22" width="2" height="6" rx="0.5" fill="${PAUSE_SIGN_COLOURS.bars}"/>`,
].join('');

/** A `viewBox` is four numbers: min-x, min-y, width, height. */
const VIEW_BOX_NUMBERS = 4;

/** The four numbers of the root element's `viewBox`, or undefined when it has none. */
function rootViewBox(svg: string): string[] | undefined {
  const rootTag = /<svg\b[^>]*>/.exec(svg)?.[0] ?? '';
  const numbers = /\bviewBox="([^"]+)"/
    .exec(rootTag)?.[1]
    ?.trim()
    .split(/[\s,]+/);
  return numbers?.length === VIEW_BOX_NUMBERS ? numbers : undefined;
}

/**
 * The head with the pause sign over its lower left. The sign is appended as the
 * last child of the root element, laid over the head's whole view box, so the head's
 * own shapes are passed on untouched and drawn first.
 */
function withPauseSign(headSvg: string): string {
  const box = rootViewBox(headSvg);
  const end = headSvg.lastIndexOf('</svg>');
  if (box === undefined || end === -1) {
    throw new Error('The head file has no root viewBox to lay the pause sign over.');
  }
  const [x, y, width, height] = box;
  const sign = `<svg x="${x}" y="${y}" width="${width}" height="${height}" viewBox="0 0 ${PAUSE_SIGN_GRID} ${PAUSE_SIGN_GRID}">${PAUSE_SIGN}</svg>`;
  return `${headSvg.slice(0, end)}${sign}${headSvg.slice(end)}`;
}

/** The picture for one toolbar posture: the head, with the pause sign when paused. */
export function actionIconSvg(state: ActionIconState, art: ActionIconArt): string {
  return state === 'paused' ? withPauseSign(art.head) : art.head;
}

/**
 * The manifest `default_icon` — the toolbar fallback painted on any tab Movar
 * hasn't resolved a state onto yet: a background tab at the moment you pause, a
 * still-loading or non-web tab, or any tab after the MV3 service worker was
 * evicted and restarted. It is the colour head.
 */
export function defaultActionIconSvg(art: ActionIconArt): string {
  return art.head;
}
