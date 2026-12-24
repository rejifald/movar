/**
 * The shared status model — pure, React-free, importable from any runtime.
 *
 * `resolveHero` lives here rather than in the popup's `StatusHeader.tsx` (which
 * imports React + lucide) so the **background service worker** can drive the
 * toolbar icon with the exact same logic without bundling React.
 *
 * `resolveActionIconState` is the toolbar's entry point: it collapses the
 * popup's `HeroState` into the 6 `ActionIconState`s the toolbar button can
 * actually distinguish (`@movar/ui`), so the button and the popup can never
 * disagree about what Movar is doing on a tab. Whether Movar stands down there,
 * and why, is stand-down.ts's answer.
 */
import type { LanguageCode } from '@movar/lang-detect';
import type { MovarSettings } from '@movar/settings';
import type { ActionIconState } from '@movar/ui/action-icon-svg';

import { hasConcealment } from './messaging';
import type { HiddenSummary } from './messaging';
import type { SiteAccess } from './site-access';
import { standDownFor } from './stand-down';
import type { StandDown, StandDownState } from './stand-down';

/**
 * What the popup hero says, resolved from the reason Movar stands down (if any)
 * and the live per-page snapshot. Every variant maps to one claim the user can
 * verify by looking at the tab in front of them.
 */
export type HeroState =
  | { kind: 'off' }
  | { kind: 'paused'; until: number | null; indefinite: boolean }
  | { kind: 'served'; language: LanguageCode }
  | { kind: 'blocked'; language: LanguageCode }
  | { kind: 'hiding'; languages: LanguageCode[] }
  | { kind: 'clean' }
  | { kind: 'reload' }
  /** The content script stayed silent and `permissions.contains` says Movar has
   *  no host access here. A reload can't fix that; granting access can. */
  | { kind: 'noAccess' }
  | {
      kind: 'exempt';
      /** True when the active host was turned off from the crash screen
       *  (cleared on the next Movar update) rather than permanently
       *  allowlisted — picks the exempt hero's detail copy. */
      untilUpdate: boolean;
    }
  | { kind: 'snoozed'; until: number }
  | { kind: 'noPage' };

/** The hero that states why Movar stands down. The crash screen's "off until the
 *  next update" is an exemption with its own detail line. */
function standDownHero(standDown: StandDown): HeroState {
  switch (standDown.reason) {
    case 'off': {
      return { kind: 'off' };
    }
    case 'paused': {
      return { kind: 'paused', until: standDown.until, indefinite: standDown.indefinite };
    }
    case 'exempt': {
      return { kind: 'exempt', untilUpdate: false };
    }
    case 'until-update': {
      return { kind: 'exempt', untilUpdate: true };
    }
    case 'snoozed': {
      return { kind: 'snoozed', until: standDown.until };
    }
  }
}

/**
 * Map the live snapshot to a hero variant. Pure — the Storybook showcase and
 * any test exercise every branch by passing inputs directly.
 *
 * Ordering is deliberate: a reason Movar stands down wins over any page-content
 * read, and an active concealment outranks the passive "what language is this
 * page" status. A content-script answer wins over `hasPage`: Chromium injects
 * `<all_urls>` content scripts without the optional host grant but hides the
 * tab URL, so a page Movar runs on can still have no readable URL. When nothing answered, confirmed missing access
 * (`noAccess`) outranks the non-web tab (`noPage`) and the reload prompt,
 * because neither a reload nor another tab fixes it.
 */
export function resolveHero(
  /** Why Movar stands down on this tab, or null when it works there. */
  standDown: StandDown | null,
  hidden: HiddenSummary | null,
  hasPage: boolean,
  settings: MovarSettings,
  /** Host access to the active tab (see `readSiteAccess`). Only `missing`
   *  changes the outcome; `unknown` keeps the reload prompt. */
  siteAccess: SiteAccess = 'unknown',
): HeroState {
  if (standDown) return standDownHero(standDown);
  if (hidden) return resolveActiveHero(hidden, settings);
  if (siteAccess === 'missing') return { kind: 'noAccess' };
  if (!hasPage) return { kind: 'noPage' };
  return { kind: 'reload' };
}

/** Hero for a tab that answered and that Movar works on: an active concealment
 *  outranks the passive page-language read. */
function resolveActiveHero(hidden: HiddenSummary, settings: MovarSettings): HeroState {
  if (hasConcealment(hidden)) return { kind: 'hiding', languages: hidden.languages };
  return pageLangVerdict(hidden.pageLang, settings) ?? { kind: 'clean' };
}

/** Classify the detected page language against the user's sets: blocked (Movar
 *  would steer away) or served (a preferred language). Null = neither. */
function pageLangVerdict(lang: LanguageCode | null, settings: MovarSettings): HeroState | null {
  if (lang == null) return null;
  if (settings.blocked.includes(lang)) return { kind: 'blocked', language: lang };
  if (settings.priority.includes(lang)) return { kind: 'served', language: lang };
  return null;
}

/** Collapse a resolved hero to a toolbar posture. The popup draws
 *  eleven distinct heroes; the 16px button can't, so several fold together:
 *  served/clean/blocked/noPage all read as the plain "on" badge (Movar is on and
 *  fine here — nothing to hide, or nothing more it can do), a live concealment is
 *  `blocking`, a per-host snooze reuses `paused`, reload and noAccess share
 *  `attention` (both need a click from the user before Movar can work here), and
 *  exempt keeps its own badge. A table rather than a switch: `satisfies Record`
 *  keeps it exhaustive (a new hero kind is a compile error) at cyclomatic 1. */
const HERO_ICON_STATE = {
  off: 'off',
  paused: 'paused',
  hiding: 'blocking',
  reload: 'attention',
  noAccess: 'attention',
  exempt: 'exempt',
  snoozed: 'paused',
  served: 'active',
  clean: 'active',
  blocked: 'active',
  noPage: 'active',
} as const satisfies Record<HeroState['kind'], ActionIconState>;

/**
 * The single toolbar-icon entry point. `url` is the tab's http(s) URL, or null
 * for a non-web tab, which only a global reason (off, paused) can stand down.
 */
export function resolveActionIconState(
  state: StandDownState,
  hidden: HiddenSummary | null,
  url: string | null,
  /** Host access to the tab (see `readSiteAccess`); `missing` turns a silent
   *  tab into `attention` even when its URL is unreadable. */
  siteAccess: SiteAccess = 'unknown',
): ActionIconState {
  const standDown = standDownFor(state, url === null ? null : new URL(url).hostname);
  const hero = resolveHero(standDown, hidden, url !== null, state.settings, siteAccess);
  return HERO_ICON_STATE[hero.kind];
}
