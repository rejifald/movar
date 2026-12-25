/**
 * Movar toolbar / "action" icon — the button that opens the popover.
 *
 * The icon is the kestrel's head, and nothing is ever drawn on it: no mark, disc,
 * sign or cut-out, and the head is the same size in every state. A state is told
 * apart only by WHICH head file is shown: the colour head when Movar is working on
 * the tab, the grey idle head when it is not (paused, off, exempt, or waiting for a
 * click). The "needs a click" sign, the one mark any state adds, is the browser's
 * own badge, set by `apps/extension/src/lib/toolbar-icon.ts`.
 *
 * Each function returns the text of one head file exactly as the caller passed it
 * (the text of `head-free.svg` or `head-free-idle.svg`). The module reads no file
 * and imports nothing from `@movar/logo`, so it loads in Node and in a bundler; it
 * is rasterised to PNG by `apps/extension/scripts/generate-icons.mts` and handed to
 * `browser.action.setIcon`.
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

/** The text of the two head files, supplied by the caller (`head-free.svg` and `head-free-idle.svg`). */
export interface ActionIconArt {
  head: string;
  headIdle: string;
}

/** Which head file each state wears. The one place that says it. */
const STATE_HEAD: Record<ActionIconState, keyof ActionIconArt> = {
  active: 'head',
  blocking: 'head',
  paused: 'headIdle',
  off: 'headIdle',
  exempt: 'headIdle',
  attention: 'headIdle',
};

/** The head file text for one toolbar posture, unchanged. */
export function actionIconSvg(state: ActionIconState, art: ActionIconArt): string {
  return art[STATE_HEAD[state]];
}

/** Whether a posture wears the grey idle head. The raster script asks, to know which
 *  states need a Safari cut: Safari repaints a pure-grey toolbar icon in its accent
 *  colour (docs/design/kestrel-brand/anatomy.md §5.4). */
export function wearsIdleHead(state: ActionIconState): boolean {
  return STATE_HEAD[state] === 'headIdle';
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
