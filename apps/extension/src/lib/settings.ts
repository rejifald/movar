import { browser } from 'wxt/browser';
import {
  CONCEAL_MODES,
  defaultSettings,
  enforceLockedLanguages,
  normalizeAllowlist,
  UI_LANGUAGES,
} from '@movar/settings';
import { coerceLanguageList, migrateSettings } from '@movar/settings/migrate';
import type { MovarSettings } from '@movar/settings';
import { requestWorkerWrite } from './messaging';
import type { SettingsChange } from './messaging';
import { createSerialQueue } from './serial-queue';

const SETTINGS_KEY = 'settings';

/**
 * Policy invariants applied at every read and before every write, so stored and
 * in-memory settings can never disagree:
 *   - `enforceLockedLanguages` — the locked invariant (Russian blocked, never in
 *     priority) always wins, even if coercion reintroduced or stripped something.
 *   - `normalizeAllowlist` — exempt domains reduced to their canonical form (bare
 *     lowercase domain, `www.`/scheme/path stripped, invalid entries dropped) so
 *     the runtime host matcher and the DNR `excludedRequestDomains` can't drift
 *     from what the UI stored (#90).
 */
function enforceInvariants(settings: MovarSettings): MovarSettings {
  const locked = enforceLockedLanguages(settings);
  return { ...locked, allowlist: normalizeAllowlist(locked.allowlist) };
}

/**
 * Single choke point for turning a raw stored value (any version, possibly
 * malformed — `storage.sync` roams across devices/builds) into a valid,
 * policy-compliant {@link MovarSettings}. Order matters:
 *   1. `migrateSettings` — version ladder + per-element coercion (drops unknown
 *      language codes, dedupes, type-checks scalars), tolerant of future
 *      versions. Also backfills any missing key from `defaultSettings`.
 *   2. `enforceInvariants` — runs LAST so the locked-language and canonical
 *      exempt-domain invariants always win over whatever coercion produced.
 */
function normalizeSettings(raw: unknown): MovarSettings {
  return enforceInvariants(migrateSettings(raw));
}

export async function getSettings(): Promise<MovarSettings> {
  const stored = await browser.storage.sync.get(SETTINGS_KEY);
  // Migrate + coerce in memory on every read — cheap and side-effect-free. We
  // deliberately do NOT write the normalized value back here: a read must not
  // mutate storage (it would fire storage.onChanged and surprise the popup /
  // content listeners, and churn sync on every read). The migration ladder keeps
  // every read valid regardless of which version roamed in via storage.sync; the
  // cleaned value persists naturally on the next setSettings().
  return normalizeSettings(stored[SETTINGS_KEY]);
}

export async function setSettings(next: MovarSettings): Promise<void> {
  await browser.storage.sync.set({ [SETTINGS_KEY]: enforceInvariants(next) });
}

/** `list` minus the entries in `drop`. */
function without(list: readonly string[], drop: readonly string[]): string[] {
  return list.filter((entry) => !drop.includes(entry));
}

/** The change that turns `prev` into `next`; `{}` when nothing differs. Lets a
 *  control that hands over a whole settings object send only what it changed. */
export function diffSettings(prev: MovarSettings, next: MovarSettings): SettingsChange {
  const change: SettingsChange = {};
  if (next.enabled !== prev.enabled) change.enabled = next.enabled;
  if (next.contentModification !== prev.contentModification) {
    change.contentModification = next.contentModification;
  }
  if (next.concealMode !== prev.concealMode) change.concealMode = next.concealMode;
  if (next.uiLanguage !== prev.uiLanguage) change.uiLanguage = next.uiLanguage;
  // An order change is a change; codes never contain a comma.
  if (next.priority.join(',') !== prev.priority.join(',')) change.priority = next.priority;
  const add = without(next.allowlist, prev.allowlist);
  const remove = without(prev.allowlist, next.allowlist);
  if (add.length > 0 || remove.length > 0) change.allowlist = { add, remove };
  return change;
}

function isEmptyChange(change: SettingsChange): boolean {
  return Object.keys(change).length === 0;
}

/** `settings` with one change applied, everything else kept. Pure. Applying the
 *  same change again changes nothing. */
export function applySettingsChange(
  settings: MovarSettings,
  { allowlist, ...fields }: SettingsChange,
): MovarSettings {
  return enforceInvariants({
    ...settings,
    ...fields,
    allowlist: allowlist
      ? [...without(settings.allowlist, allowlist.remove), ...allowlist.add]
      : settings.allowlist,
  });
}

function isStringList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((el) => typeof el === 'string');
}

function isAllowlistChange(value: unknown): boolean {
  const { add, remove } = (value ?? {}) as Record<string, unknown>;
  return isStringList(add) && isStringList(remove);
}

const CHANGE_CHECKS = new Map<string, (value: unknown) => boolean>([
  ['enabled', (value) => typeof value === 'boolean'],
  ['contentModification', (value) => typeof value === 'boolean'],
  ['concealMode', (value) => (CONCEAL_MODES as readonly unknown[]).includes(value)],
  ['uiLanguage', (value) => (UI_LANGUAGES as readonly unknown[]).includes(value)],
  // Known, canonical, unique codes only: exactly the lists coercion keeps whole.
  [
    'priority',
    (value) => isStringList(value) && coerceLanguageList(value).join(',') === value.join(','),
  ],
  ['allowlist', isAllowlistChange],
]);

/** Whether a message payload is a well-formed {@link SettingsChange}. Anything
 *  else (an unknown field included) is refused whole rather than coerced: a
 *  coerced field falls back to its default, which nobody asked for. */
export function isSettingsChange(raw: unknown): raw is SettingsChange {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return false;
  return Object.entries(raw).every(([field, value]) => CHANGE_CHECKS.get(field)?.(value) === true);
}

/** Read the latest settings, apply `changes` in order, and store the result
 *  unless nothing differs. Not atomic: run it on a queue. */
export async function storeSettingsChanges(changes: readonly SettingsChange[]): Promise<void> {
  const current = await getSettings();
  let next = current;
  for (const change of changes) next = applySettingsChange(next, change);
  if (isEmptyChange(diffSettings(current, next))) return;
  await setSettings(next);
}

/** How a page (popup, options, content script) changes settings. */
export interface SettingsWriter {
  /** Store one change; resolves once it is stored, rejects when it can't be. */
  change: (change: SettingsChange) => Promise<void>;
  /** `stored` as this page should show it: with the changes it has sent and not
   *  yet seen stored, so an older storage event can't flip a click back. */
  withPending: (stored: MovarSettings) => MovarSettings;
}

/**
 * Pages send each change to the worker, whose queue is the one place settings
 * are read and written back (#629). If the worker doesn't confirm, the page
 * re-reads, merges and writes itself, so a click is never lost.
 *
 * That late write also carries every change the page made AFTER the one being
 * recovered. The worker may have stored those already, and the older change
 * alone would undo them: an exempt site added, then removed, would come back.
 */
export function createSettingsWriter(): SettingsWriter {
  const serialised = createSerialQueue();
  /** Oldest first; a settled change stays while an older one is unsettled. */
  const sent: { change: SettingsChange; settled: boolean }[] = [];

  return {
    async change(change) {
      if (isEmptyChange(change)) return;
      const entry = { change, settled: false };
      sent.push(entry);
      try {
        if (await requestWorkerWrite({ type: 'movar:updateSettings', change })) return;
        await serialised(async () => {
          await storeSettingsChanges(sent.slice(sent.indexOf(entry)).map((e) => e.change));
        });
      } finally {
        entry.settled = true;
        while (sent[0]?.settled === true) sent.shift();
      }
    },
    withPending(stored) {
      let shown = stored;
      for (const { change } of sent) shown = applySettingsChange(shown, change);
      return shown;
    },
  };
}

/** Ensure settings are initialised on first install. */
export async function ensureSettingsInitialised(): Promise<void> {
  const stored = await browser.storage.sync.get(SETTINGS_KEY);
  if (stored[SETTINGS_KEY] == null) await setSettings(defaultSettings);
}

/** Subscribe to settings changes. Returns an unsubscribe function. */
export function onSettingsChange(handler: (next: MovarSettings) => void): () => void {
  const listener: Parameters<typeof browser.storage.onChanged.addListener>[0] = (changes, area) => {
    if (area !== 'sync' || !(SETTINGS_KEY in changes)) return;
    const change = changes[SETTINGS_KEY];
    if (change.newValue != null) {
      handler(normalizeSettings(change.newValue));
    }
  };
  browser.storage.onChanged.addListener(listener);
  return () => {
    browser.storage.onChanged.removeListener(listener);
  };
}
