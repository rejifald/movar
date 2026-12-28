/**
 * What stops Movar for a while: the global pause, the per-site snooze and the
 * crash screen's "off until the next update". This file stores them, expires
 * them and arms their alarms. Whether one of them covers a given host is
 * stand-down.ts's answer, and other files read them through it.
 */
import { browser } from 'wxt/browser';
import { requestWorkerWrite } from './messaging';
import { createSerialQueue } from './serial-queue';
import { HOUR_MS } from './time';

/**
 * Two pause options today: a short timed break and an indefinite "until you
 * resume" pause. We deliberately don't offer multi-day timed pauses — if you
 * want Movar gone for that long, toggle the extension off instead.
 *
 * `'indefinite'` survives browser restarts (it really is paused *until you
 * resume*); the timed variant auto-expires via a chrome.alarms entry.
 */
export type PauseDuration = '1h' | 'indefinite';

export const PAUSE_DURATIONS: readonly PauseDuration[] = ['1h', 'indefinite'];

const PAUSED_UNTIL_KEY = 'movar:pausedUntil';
const PAUSED_INDEFINITELY_KEY = 'movar:pausedIndefinitely';
export const RESUME_ALARM = 'movar:resume';

/** Per-host timed-snooze map: `host → epoch-ms the snooze ends`. Distinct from
 *  the global pause keys and from the permanent `settings.allowlist`. */
const SNOOZED_HOSTS_KEY = 'movar:snoozedHosts';
/** One sweeping alarm, armed at the earliest live snooze's expiry; on fire we
 *  prune expired entries and re-arm at the next one. One alarm beats one per
 *  host (chrome.alarms is a small shared pool). */
export const SNOOZE_ALARM = 'movar:snooze-sweep';

/** Default snooze window — a per-site break of one hour. */
export const SNOOZE_DURATION_MS = HOUR_MS;

const DURATION_MS: Record<Exclude<PauseDuration, 'indefinite'>, number> = {
  '1h': HOUR_MS,
};

export interface PauseState {
  paused: boolean;
  /** Epoch ms the timed pause ends, or null for indefinite/no pause. */
  until: number | null;
  /** True when the user paused with no end — only a manual resume clears it. */
  indefinite: boolean;
}

/** What `storage.local` holds under this file's keys, or a part of it. It can
 *  hold anything, so what is malformed or absent reads as "nothing stored". */
export type StoredPauses = Readonly<Record<string, unknown>>;

export function pauseStateIn(local: StoredPauses): PauseState {
  const rawUntil = local[PAUSED_UNTIL_KEY];
  const until = typeof rawUntil === 'number' ? rawUntil : null;
  const indefinite = Boolean(local[PAUSED_INDEFINITELY_KEY]);
  const timed = until !== null && Date.now() < until;
  return { paused: indefinite || timed, until: timed ? until : null, indefinite };
}

export async function getPauseState(): Promise<PauseState> {
  return pauseStateIn(await browser.storage.local.get([PAUSED_UNTIL_KEY, PAUSED_INDEFINITELY_KEY]));
}

export async function pauseFor(duration: PauseDuration): Promise<void> {
  if (duration === 'indefinite') {
    await browser.storage.local.set({ [PAUSED_INDEFINITELY_KEY]: true, [PAUSED_UNTIL_KEY]: null });
    return;
  }
  const until = Date.now() + DURATION_MS[duration];
  // Independent writes — persist the pause window and arm the auto-resume alarm
  // concurrently.
  await Promise.all([
    browser.storage.local.set({ [PAUSED_UNTIL_KEY]: until, [PAUSED_INDEFINITELY_KEY]: false }),
    browser.alarms.create(RESUME_ALARM, { when: until }),
  ]);
}

export async function resume(): Promise<void> {
  // Independent — clear the pause window and the auto-resume alarm concurrently.
  await Promise.all([
    browser.storage.local.set({ [PAUSED_UNTIL_KEY]: null, [PAUSED_INDEFINITELY_KEY]: false }),
    browser.alarms.clear(RESUME_ALARM),
  ]);
}

/**
 * Self-heal a timed pause whose window has already elapsed but whose artifacts
 * (the `pausedUntil` value and the `chrome.alarms` auto-resume entry) are still
 * present — e.g. the resume alarm was dropped while the MV3 service worker slept
 * past the deadline, which would otherwise leave the DNR rule off indefinitely.
 * Clears the pause via {@link resume} so the caller can reinstall the rule.
 * No-op for an indefinite pause or a still-active timed pause. Returns whether
 * it resumed, and is idempotent (the `>=` guard never fights a live pause).
 */
export async function resumeIfExpired(): Promise<boolean> {
  const local = await browser.storage.local.get([PAUSED_UNTIL_KEY, PAUSED_INDEFINITELY_KEY]);
  const until = local[PAUSED_UNTIL_KEY];
  const indefinite = Boolean(local[PAUSED_INDEFINITELY_KEY]);
  if (indefinite || typeof until !== 'number' || Date.now() < until) return false;
  await resume();
  return true;
}

// ─── Per-site snooze ────────────────────────────────────────────────────────

/** One live (non-expired) host snooze. */
export interface SnoozedHost {
  host: string;
  /** Epoch ms the snooze ends. */
  until: number;
}

type SnoozeMap = Record<string, number>;

/** Every read-then-write of the snooze map in this context goes through here. In
 *  the worker that covers the popup's requests and the expiry sweep, so a snooze
 *  can't land between the sweep's read and its write and be dropped (#629). */
const serialised = createSerialQueue();

function snoozeMapIn(local: StoredPauses): SnoozeMap {
  const raw = local[SNOOZED_HOSTS_KEY];
  if (raw == null || typeof raw !== 'object') return {};
  const out: SnoozeMap = {};
  for (const [host, until] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof until === 'number') out[host] = until;
  }
  return out;
}

async function readSnoozeMap(): Promise<SnoozeMap> {
  return snoozeMapIn(await browser.storage.local.get(SNOOZED_HOSTS_KEY));
}

/** Drop entries whose window has elapsed. Pure. */
function pruneExpired(map: SnoozeMap, now: number): SnoozeMap {
  const out: SnoozeMap = {};
  for (const [host, until] of Object.entries(map)) {
    if (until > now) out[host] = until;
  }
  return out;
}

/** Arm (or clear) the single sweeping alarm at the earliest live expiry. */
async function armSnoozeAlarm(): Promise<void> {
  const live = await getSnoozedHosts();
  if (live.length === 0) {
    await browser.alarms.clear(SNOOZE_ALARM);
    return;
  }
  const earliest = Math.min(...live.map((s) => s.until));
  await browser.alarms.create(SNOOZE_ALARM, { when: earliest });
}

/** The active (non-expired) host snoozes, stale entries filtered out on read. */
export function snoozedHostsIn(local: StoredPauses): SnoozedHost[] {
  const now = Date.now();
  return Object.entries(snoozeMapIn(local))
    .filter(([, until]) => until > now)
    .map(([host, until]) => ({ host, until }));
}

export async function getSnoozedHosts(): Promise<SnoozedHost[]> {
  return snoozedHostsIn(await browser.storage.local.get(SNOOZED_HOSTS_KEY));
}

/** Write one host's snooze and re-arm the sweep alarm, so the host auto-recovers
 *  at expiry; `until: null` ends the snooze (no-op if there is none). The worker
 *  runs this for `movar:setSnooze`. */
export async function storeSnooze(host: string, until: number | null): Promise<void> {
  await serialised(async () => {
    const map = await readSnoozeMap();
    if (until === null && !(host in map)) return;
    const others = Object.fromEntries(Object.entries(map).filter(([h]) => h !== host));
    const next = until === null ? others : { ...pruneExpired(others, Date.now()), [host]: until };
    await browser.storage.local.set({ [SNOOZED_HOSTS_KEY]: next });
    await armSnoozeAlarm();
  });
}

/** Have the worker store the snooze; write it here if the worker doesn't answer. */
async function requestSnooze(host: string, until: number | null): Promise<void> {
  if (await requestWorkerWrite({ type: 'movar:setSnooze', host, until })) return;
  await storeSnooze(host, until);
}

/** Snooze `host` for a timed window (default 1h), from the popup. */
export async function snoozeHost(
  host: string,
  durationMs: number = SNOOZE_DURATION_MS,
): Promise<void> {
  await requestSnooze(host, Date.now() + durationMs);
}

/** Resume a snoozed host now (explicit "Resume now"). No-op if not snoozed. */
export async function unsnoozeHost(host: string): Promise<void> {
  await requestSnooze(host, null);
}

/** Prune expired snoozes and re-arm the alarm — the {@link SNOOZE_ALARM}
 *  handler, and a self-heal on every worker wake (the alarm may have been
 *  dropped while the SW slept). Returns whether anything was pruned (so callers
 *  can skip a redundant DNR resync). */
export async function sweepExpiredSnoozes(): Promise<boolean> {
  return serialised(async () => {
    const map = await readSnoozeMap();
    const pruned = pruneExpired(map, Date.now());
    const changed = Object.keys(pruned).length !== Object.keys(map).length;
    if (changed) await browser.storage.local.set({ [SNOOZED_HOSTS_KEY]: pruned });
    await armSnoozeAlarm();
    return changed;
  });
}

// ─── Disabled until update (crash screen) ──────────────────────────────────

/**
 * Hosts turned off from the popup's crash screen ("Turn off for this site" on
 * a crashed StatusHeader — see popup/CrashFallback). Deliberately independent
 * of the timed snooze above: these have no expiry timestamp at all. The crash
 * is presumably a bug in the current build, so recovery should track a fix
 * shipping, not a calendar guess — cleared in one shot by
 * {@link clearDisabledUntilUpdateHosts}, called from background.ts's
 * `onInstalled` handler when Movar itself updates.
 */
const DISABLED_UNTIL_UPDATE_HOSTS_KEY = 'movar:disabledUntilUpdateHosts';

/** Every host currently disabled until the next update. The crash screen calls
 *  into this without depending on any live app state, so a corrupted entry must
 *  not throw. */
export function disabledUntilUpdateHostsIn(local: StoredPauses): string[] {
  const raw = local[DISABLED_UNTIL_UPDATE_HOSTS_KEY];
  if (!Array.isArray(raw)) return [];
  return raw.filter((h): h is string => typeof h === 'string');
}

export async function getDisabledUntilUpdateHosts(): Promise<string[]> {
  return disabledUntilUpdateHostsIn(
    await browser.storage.local.get(DISABLED_UNTIL_UPDATE_HOSTS_KEY),
  );
}

/** Disable `host` until the next Movar update. Idempotent. */
export async function disableHostUntilUpdate(host: string): Promise<void> {
  const hosts = await getDisabledUntilUpdateHosts();
  if (hosts.includes(host)) return;
  await browser.storage.local.set({ [DISABLED_UNTIL_UPDATE_HOSTS_KEY]: [...hosts, host] });
}

/** Re-enable the listed hosts now, ahead of the next update. No-op when none of
 *  them is disabled. */
export async function enableHostsNow(hosts: readonly string[]): Promise<void> {
  const disabled = await getDisabledUntilUpdateHosts();
  const rest = disabled.filter((h) => !hosts.includes(h));
  if (rest.length === disabled.length) return;
  await browser.storage.local.set({ [DISABLED_UNTIL_UPDATE_HOSTS_KEY]: rest });
}

/** Clear every disabled-until-update host in one shot — called once per
 *  Movar update, before the extension resyncs its DNR rules. */
export async function clearDisabledUntilUpdateHosts(): Promise<void> {
  await browser.storage.local.remove(DISABLED_UNTIL_UPDATE_HOSTS_KEY);
}

// ─── Change notice ──────────────────────────────────────────────────────────

/** Subscribe to every change this file can store: the pause, the snooze map and
 *  the crash-screen list. Returns an unsubscribe function. The handler gets the
 *  new value of every changed key, and reads whatever else it needs itself (see
 *  stand-down.ts). */
export function onPauseStorageChange(handler: (changed: StoredPauses) => void): () => void {
  const keys = [
    PAUSED_UNTIL_KEY,
    PAUSED_INDEFINITELY_KEY,
    SNOOZED_HOSTS_KEY,
    DISABLED_UNTIL_UPDATE_HOSTS_KEY,
  ];
  const listener: Parameters<typeof browser.storage.onChanged.addListener>[0] = (changes, area) => {
    if (area !== 'local') return;
    const changed = keys.filter((key) => key in changes);
    if (changed.length === 0) return;
    handler(Object.fromEntries(changed.map((key) => [key, changes[key]?.newValue])));
  };
  browser.storage.onChanged.addListener(listener);
  return () => {
    browser.storage.onChanged.removeListener(listener);
  };
}
