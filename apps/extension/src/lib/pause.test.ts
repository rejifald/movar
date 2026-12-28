import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing';
import { HOUR_MS } from './time';
import {
  clearDisabledUntilUpdateHosts,
  disableHostUntilUpdate,
  enableHostsNow,
  getDisabledUntilUpdateHosts,
  getPauseState,
  getSnoozedHosts,
  onPauseStorageChange,
  pauseFor,
  RESUME_ALARM,
  resume,
  snoozeHost,
  SNOOZE_ALARM,
  SNOOZE_DURATION_MS,
  sweepExpiredSnoozes,
  unsnoozeHost,
} from './pause';

const NOW = 1_700_000_000_000;

beforeEach(() => {
  fakeBrowser.reset();
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('getPauseState', () => {
  it('reports "not paused" when nothing is stored', async () => {
    expect(await getPauseState()).toEqual({ paused: false, until: null, indefinite: false });
  });
});

describe('pauseFor', () => {
  it('pauses indefinitely without scheduling an alarm', async () => {
    await pauseFor('indefinite');
    const state = await getPauseState();
    expect(state).toEqual({ paused: true, until: null, indefinite: true });
    expect(await fakeBrowser.alarms.get(RESUME_ALARM)).toBeFalsy();
  });

  it('pauses for an hour and schedules the resume alarm', async () => {
    await pauseFor('1h');
    const state = await getPauseState();
    expect(state.paused).toBe(true);
    expect(state.indefinite).toBe(false);
    expect(state.until).toBe(NOW + HOUR_MS);
    const alarm = await fakeBrowser.alarms.get(RESUME_ALARM);
    expect(alarm?.scheduledTime).toBe(NOW + HOUR_MS);
  });

  it('reports "not paused" once a timed pause has elapsed', async () => {
    await pauseFor('1h');
    vi.setSystemTime(NOW + HOUR_MS + 1);
    const state = await getPauseState();
    expect(state.paused).toBe(false);
    expect(state.until).toBeNull();
  });
});

describe('resume', () => {
  it('clears both the stored pause and the alarm', async () => {
    await pauseFor('1h');
    await resume();
    expect(await getPauseState()).toEqual({ paused: false, until: null, indefinite: false });
    expect(await fakeBrowser.alarms.get(RESUME_ALARM)).toBeFalsy();
  });

  it('clears an indefinite pause', async () => {
    await pauseFor('indefinite');
    await resume();
    expect((await getPauseState()).paused).toBe(false);
  });
});

describe('per-site snooze', () => {
  it('snoozeHost stores a host until + arms the sweep alarm at expiry', async () => {
    await snoozeHost('news.example.com');
    expect(await getSnoozedHosts()).toEqual([
      { host: 'news.example.com', until: NOW + SNOOZE_DURATION_MS },
    ]);
    const alarm = await fakeBrowser.alarms.get(SNOOZE_ALARM);
    expect(alarm?.scheduledTime).toBe(NOW + SNOOZE_DURATION_MS);
  });

  it('getSnoozedHosts filters out expired entries on read', async () => {
    await snoozeHost('live.example.com'); // expires NOW + 1h
    vi.setSystemTime(NOW + 30 * 60_000); // +30 min
    await snoozeHost('later.example.com'); // expires NOW + 30min + 1h
    vi.setSystemTime(NOW + HOUR_MS + 1); // first expired, second still live
    const live = await getSnoozedHosts();
    expect(live.map((s) => s.host)).toEqual(['later.example.com']);
  });

  it('getSnoozedHosts drops an entry whose stored end is not a number', async () => {
    await fakeBrowser.storage.local.set({
      'movar:snoozedHosts': {
        'bad.example.com': String(NOW + HOUR_MS),
        'good.example.com': NOW + HOUR_MS,
      },
    });
    expect(await getSnoozedHosts()).toEqual([{ host: 'good.example.com', until: NOW + HOUR_MS }]);
  });

  it('arms the sweep alarm at the EARLIEST live expiry', async () => {
    await snoozeHost('first.example.com'); // NOW + 1h
    vi.setSystemTime(NOW + 10 * 60_000);
    await snoozeHost('second.example.com'); // NOW + 10min + 1h (later)
    // Earliest live expiry is still the first host's.
    expect((await fakeBrowser.alarms.get(SNOOZE_ALARM))?.scheduledTime).toBe(NOW + HOUR_MS);
  });

  it('unsnoozeHost removes the entry and clears the alarm when none remain', async () => {
    await snoozeHost('x.example.com');
    await unsnoozeHost('x.example.com');
    expect(await getSnoozedHosts()).toEqual([]);
    expect(await fakeBrowser.alarms.get(SNOOZE_ALARM)).toBeFalsy();
  });

  it('sweepExpiredSnoozes prunes elapsed entries and reports whether it changed', async () => {
    await snoozeHost('gone.example.com');
    expect(await sweepExpiredSnoozes()).toBe(false); // still live → nothing pruned
    vi.setSystemTime(NOW + SNOOZE_DURATION_MS + 1);
    expect(await sweepExpiredSnoozes()).toBe(true); // pruned the expired entry
    expect(await getSnoozedHosts()).toEqual([]);
    expect(await fakeBrowser.alarms.get(SNOOZE_ALARM)).toBeFalsy();
  });

  it('keeps a site snoozed while the expiry sweep is between its read and its write (#629)', async () => {
    await fakeBrowser.storage.local.set({ 'movar:snoozedHosts': { 'old.example.com': NOW - 1 } });
    // Hold the sweep's read: it has seen the map, but not acted on it yet.
    const realGet = fakeBrowser.storage.local.get.bind(fakeBrowser.storage.local);
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    vi.spyOn(fakeBrowser.storage.local, 'get').mockImplementationOnce(async (keys) => {
      const seen = await realGet(keys);
      await held;
      return seen;
    });

    const sweep = sweepExpiredSnoozes();
    const snooze = snoozeHost('new.example.com');
    // Let the snooze get as far as it can while the sweep is held.
    await vi.advanceTimersByTimeAsync(0);
    release();

    expect(await sweep).toBe(true);
    await snooze;
    expect((await realGet('movar:snoozedHosts'))['movar:snoozedHosts']).toEqual({
      'new.example.com': NOW + SNOOZE_DURATION_MS,
    });
    expect((await fakeBrowser.alarms.get(SNOOZE_ALARM))?.scheduledTime).toBe(
      NOW + SNOOZE_DURATION_MS,
    );
  });

  it('leaves the write to the worker when it confirms (#629)', async () => {
    const send = vi.spyOn(fakeBrowser.runtime, 'sendMessage').mockResolvedValue({ ok: true });
    const set = vi.spyOn(fakeBrowser.storage.local, 'set');

    await snoozeHost('news.example.com');
    await unsnoozeHost('news.example.com');

    const type = 'movar:setSnooze';
    const host = 'news.example.com';
    expect(send.mock.calls).toEqual([
      [{ type, host, until: NOW + SNOOZE_DURATION_MS }],
      [{ type, host, until: null }],
    ]);
    expect(set).not.toHaveBeenCalled();
  });
});

describe('disabled until update (crash screen)', () => {
  it('is idempotent — disabling twice does not duplicate the entry', async () => {
    await disableHostUntilUpdate('news.example');
    await disableHostUntilUpdate('news.example');
    expect(await getDisabledUntilUpdateHosts()).toEqual(['news.example']);
  });

  it('enableHostsNow removes the listed hosts and leaves the others', async () => {
    await disableHostUntilUpdate('a.example');
    await disableHostUntilUpdate('b.example');
    await disableHostUntilUpdate('c.example');
    await enableHostsNow(['a.example', 'c.example']);
    expect(await getDisabledUntilUpdateHosts()).toEqual(['b.example']);
  });

  it('enableHostsNow writes nothing when none of the hosts was disabled', async () => {
    const set = vi.spyOn(fakeBrowser.storage.local, 'set');
    await enableHostsNow(['news.example']);
    expect(set).not.toHaveBeenCalled();
  });

  it('tolerates a malformed stored value rather than throwing', async () => {
    await fakeBrowser.storage.local.set({ 'movar:disabledUntilUpdateHosts': 'not-an-array' });
    expect(await getDisabledUntilUpdateHosts()).toEqual([]);
  });

  it('filters out non-string entries in a malformed array', async () => {
    await fakeBrowser.storage.local.set({
      'movar:disabledUntilUpdateHosts': ['news.example', 42, null],
    });
    expect(await getDisabledUntilUpdateHosts()).toEqual(['news.example']);
  });

  it('clearDisabledUntilUpdateHosts clears every disabled host in one shot', async () => {
    await disableHostUntilUpdate('a.example');
    await disableHostUntilUpdate('b.example');
    await clearDisabledUntilUpdateHosts();
    expect(await getDisabledUntilUpdateHosts()).toEqual([]);
  });

  it('clearDisabledUntilUpdateHosts is a no-op when nothing was disabled', async () => {
    await clearDisabledUntilUpdateHosts();
    expect(await getDisabledUntilUpdateHosts()).toEqual([]);
  });
});

describe('onPauseStorageChange', () => {
  it('hands over the new value of each of its keys that changed, and of no other', async () => {
    const handler = vi.fn();
    const unsubscribe = onPauseStorageChange(handler);

    await fakeBrowser.storage.local.set({
      'movar:snoozedHosts': { 'a.example': NOW + 1 },
      'movar:other': 1,
    });
    await fakeBrowser.storage.local.set({ 'movar:other': 2 });
    await fakeBrowser.storage.sync.set({ 'movar:snoozedHosts': {} });
    await fakeBrowser.storage.local.remove('movar:snoozedHosts');
    unsubscribe();
    await fakeBrowser.storage.local.set({ 'movar:pausedIndefinitely': true });

    const [first, second, ...rest] = handler.mock.calls.map(([changed]) => changed as object);
    expect(first).toEqual({ 'movar:snoozedHosts': { 'a.example': NOW + 1 } });
    // A removed key is reported too, as holding nothing.
    expect(Object.entries(second ?? {})).toEqual([
      ['movar:snoozedHosts', expect.toSatisfy((v) => v == null)],
    ]);
    expect(rest).toEqual([]);
  });
});
