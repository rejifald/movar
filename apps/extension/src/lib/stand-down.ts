/**
 * Standing down: Movar doing nothing on a host, and the one reason why.
 *
 * Every context that has to know (the content script, the worker's network
 * rules, the toolbar button, the popup) asks this module, so they cannot
 * disagree about which hosts are covered or which reason is shown. Storage,
 * expiry and the writes stay in pause.ts and settings.ts.
 *
 * Every stored host covers itself and its subdomains: DNR's
 * `excludedRequestDomains` cannot express "this host only", so it is the one
 * rule the page and the network layer can share.
 *
 * content-runtime.ts imports this file into the byte-budgeted content bundle:
 * keep it free of module-level side effects, so what only the popup or the
 * worker uses is tree-shaken out.
 */
import type { MovarSettings } from '@movar/settings';
import { canonicalHost, hostMatchesAllowlist, hostMatchesDomain } from './host-match';
import type { SettingsChange } from './messaging';
import {
  disabledUntilUpdateHostsIn,
  enableHostsNow,
  getDisabledUntilUpdateHosts,
  getPauseState,
  getSnoozedHosts,
  onPauseStorageChange,
  pauseStateIn,
  snoozedHostsIn,
  unsnoozeHost,
} from './pause';
import type { PauseState, SnoozedHost, StoredPauses } from './pause';
import { getSettings, onSettingsChange } from './settings';

/** Everything stored that bears on standing down, from one read. */
export interface StandDownState {
  /** Holds two of the reasons: `enabled` (off) and `allowlist` (exempt). */
  settings: MovarSettings;
  pause: PauseState;
  /** Live snoozes only; expired entries are dropped on read. */
  snoozed: readonly SnoozedHost[];
  /** Hosts turned off from the popup's crash screen, until Movar updates. */
  untilUpdate: readonly string[];
}

export type StandDown =
  | { reason: 'paused'; until: number | null; indefinite: boolean }
  | { reason: 'off' }
  | { reason: 'until-update' }
  | { reason: 'exempt' }
  /** `until`: epoch ms the snooze ends. */
  | { reason: 'snoozed'; until: number };

export type StandDownReason = StandDown['reason'];

/** The reasons under which a page that loads gets nothing installed until they end. */
export const IDLE_REASONS = ['off', 'until-update', 'exempt'] as const;
/** The reasons an open tab follows live, inert but with its listeners installed. */
export const LIVE_REASONS = ['paused', 'snoozed'] as const;
/** The reasons that concern one site, whatever Movar is doing everywhere else. */
export const SITE_REASONS = ['until-update', 'exempt', 'snoozed'] as const;

export async function readStandDown(): Promise<StandDownState> {
  const [settings, pause, snoozed, untilUpdate] = await Promise.all([
    getSettings(),
    getPauseState(),
    getSnoozedHosts(),
    getDisabledUntilUpdateHosts(),
  ]);
  return { settings, pause, snoozed, untilUpdate };
}

/** The same state, from `settings` and values already at hand. A key missing from
 *  `local` counts as holding nothing. */
export function standDownStateFrom(settings: MovarSettings, local: StoredPauses): StandDownState {
  return {
    settings,
    pause: pauseStateIn(local),
    snoozed: snoozedHostsIn(local),
    untilUpdate: disabledUntilUpdateHostsIn(local),
  };
}

/** The latest end among the snoozes covering `host`, or null when none does. */
function snoozeEnd(snoozed: readonly SnoozedHost[], host: string): number | null {
  const ends = snoozed.filter((s) => hostMatchesDomain(host, s.host)).map((s) => s.until);
  return ends.length === 0 ? null : Math.max(...ends);
}

function globalStandDown({ settings, pause }: StandDownState): StandDown[] {
  const reasons: StandDown[] = [];
  if (pause.paused) {
    reasons.push({ reason: 'paused', until: pause.until, indefinite: pause.indefinite });
  }
  if (!settings.enabled) reasons.push({ reason: 'off' });
  return reasons;
}

function siteStandDown(state: StandDownState, host: string): StandDown[] {
  const reasons: StandDown[] = [];
  if (hostMatchesAllowlist(host, state.untilUpdate)) reasons.push({ reason: 'until-update' });
  if (hostMatchesAllowlist(host, state.settings.allowlist)) reasons.push({ reason: 'exempt' });
  const until = snoozeEnd(state.snoozed, host);
  if (until !== null) reasons.push({ reason: 'snoozed', until });
  return reasons;
}

/**
 * Why Movar stands down on `host`, or null when it works there. A null `host`
 * (a tab that is not a web page) can only be stood down everywhere at once.
 *
 * When several reasons hold, the answer is the first of: paused, off, turned
 * off until the next update, exempt, snoozed. Pass `among` to ask about some of
 * them only: a caller that treats reasons differently must not have one hidden
 * behind another (a paused tab on an exempt site has to stay off once resumed).
 */
export function standDownFor(state: StandDownState, host: string | null): StandDown | null;
export function standDownFor<R extends StandDownReason>(
  state: StandDownState,
  host: string | null,
  among: readonly R[],
): Extract<StandDown, { reason: R }> | null;
export function standDownFor(
  state: StandDownState,
  host: string | null,
  among?: readonly StandDownReason[],
): StandDown | null {
  const standing = [
    ...globalStandDown(state),
    ...(host === null ? [] : siteStandDown(state, host)),
  ];
  return standing.find(({ reason }) => !among || among.includes(reason)) ?? null;
}

/** Whether `settings` alone turn Movar off on `host`: off everywhere, or exempt
 *  there. For a settings change, which brings no pause or snooze with it. */
export function isOffBySettings(settings: MovarSettings, host: string): boolean {
  return !settings.enabled || hostMatchesAllowlist(host, settings.allowlist);
}

/** Every host the network rules must leave alone, each once, in the form
 *  {@link standDownFor} compares: DNR matches an entry as written, so a trailing
 *  dot left on it would cover the page and not its requests. */
export function excludedHosts({ settings, snoozed, untilUpdate }: StandDownState): string[] {
  const hosts = [...settings.allowlist, ...snoozed.map((s) => s.host), ...untilUpdate];
  return [...new Set(hosts.map((host) => canonicalHost(host)))];
}

/**
 * Call `handler` whenever what {@link readStandDown} returns may have changed.
 * That includes any settings change, since the settings are part of it. A time
 * running out is announced when the worker clears it from storage. Returns an
 * unsubscribe function.
 */
export function onStandDownChange(handler: () => void): () => void {
  const unsubscribes = [
    onSettingsChange(() => {
      handler();
    }),
    onPauseStorageChange(handler),
  ];
  return () => {
    for (const unsubscribe of unsubscribes) unsubscribe();
  };
}

/** End every snooze that covers `host`, a parent domain's included. */
export async function endSnooze(host: string): Promise<void> {
  const covering = (await getSnoozedHosts()).filter((s) => hostMatchesDomain(host, s.host));
  await Promise.all(covering.map(async (s) => unsnoozeHost(s.host)));
}

/**
 * Turn Movar back on for `host`: clear every site-level reason that covers it,
 * a parent domain's entry included. Leaving one behind would keep Movar inert
 * there with nothing on screen to say why (#298).
 *
 * `changeSettings` is the page's own settings writer. Resolves to false, with
 * nothing cleared, when the exempt entries could not be removed.
 */
export async function turnSiteBackOn(
  host: string,
  changeSettings: (change: SettingsChange) => Promise<boolean>,
): Promise<boolean> {
  const { settings, untilUpdate } = await readStandDown();
  const covering = (hosts: readonly string[]): string[] =>
    hosts.filter((entry) => hostMatchesDomain(host, entry));
  const remove = covering(settings.allowlist);
  if (!(await changeSettings({ allowlist: { add: [], remove } }))) return false;
  await enableHostsNow(covering(untilUpdate));
  await endSnooze(host);
  return true;
}
