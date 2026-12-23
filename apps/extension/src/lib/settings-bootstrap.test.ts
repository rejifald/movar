import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing';
import { defaultSettings } from '@movar/settings';
import type { SettingsChange } from './messaging';
import { createSettingsWriter, getSettings } from './settings';
import {
  initialiseSettings,
  syncFromNative,
  syncToNative,
  updateSettings,
} from './settings-bootstrap';

const SETTINGS_KEY = 'settings';

interface NativeMessage {
  type: string;
  settings?: unknown;
}

/** Install a native-messaging stub whose FIRST call waits for `release()`. */
function gatedNative(reply: (msg: NativeMessage) => unknown) {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const send = vi.fn(async (_app: string, msg: NativeMessage) => {
    if (send.mock.calls.length === 1) await gate;
    return reply(msg);
  });
  (fakeBrowser.runtime as { sendNativeMessage?: unknown }).sendNativeMessage = send;
  return { send, release };
}

beforeEach(() => {
  fakeBrowser.reset();
  vi.stubEnv('BROWSER', 'safari');
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('settings bootstrap queue', () => {
  it('starts first-run init only after an in-flight reconcile has finished', async () => {
    const hostChoice = { ...defaultSettings, contentModification: true };
    const { send, release } = gatedNative((msg) =>
      msg.type === 'getSettings' ? { rev: 1, settings: hostChoice } : { ok: true, rev: 2 },
    );

    const wake = syncFromNative();
    const install = initialiseSettings();
    // Let every unqueued step run: init must not have read, written or messaged.
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(send).toHaveBeenCalledTimes(1);
    expect((await fakeBrowser.storage.sync.get(SETTINGS_KEY))[SETTINGS_KEY]).toBeUndefined();

    release();
    await Promise.all([wake, install]);

    const stored = (await fakeBrowser.storage.sync.get(SETTINGS_KEY))[SETTINGS_KEY] as {
      contentModification: boolean;
    };
    expect(stored.contentModification).toBe(true);
  });

  it('keeps running later tasks after one rejects', async () => {
    vi.spyOn(fakeBrowser.storage.sync, 'set').mockRejectedValueOnce(new Error('quota'));
    (fakeBrowser.runtime as { sendNativeMessage?: unknown }).sendNativeMessage = vi.fn(
      (_app: string, msg: NativeMessage) =>
        msg.type === 'getSettings' ? { rev: 0, settings: null } : { ok: true, rev: 1 },
    );

    await expect(initialiseSettings()).rejects.toThrow('quota');
    await expect(initialiseSettings()).resolves.toBeUndefined();
    expect((await fakeBrowser.storage.sync.get(SETTINGS_KEY))[SETTINGS_KEY]).toEqual(
      defaultSettings,
    );
  });

  it('skips the App Group outside Safari', async () => {
    vi.stubEnv('BROWSER', 'chrome');
    const send = vi.fn();
    (fakeBrowser.runtime as { sendNativeMessage?: unknown }).sendNativeMessage = send;

    await initialiseSettings();
    await syncFromNative();
    await syncToNative();

    expect(send).not.toHaveBeenCalled();
    expect((await fakeBrowser.storage.sync.get(SETTINGS_KEY))[SETTINGS_KEY]).toEqual(
      defaultSettings,
    );
  });
});

describe('updateSettings', () => {
  beforeEach(() => {
    vi.stubEnv('BROWSER', 'chrome');
  });

  it('stores two changes sent together; the second reads only after the first wrote', async () => {
    await fakeBrowser.storage.sync.set({ [SETTINGS_KEY]: defaultSettings });
    const realGet = fakeBrowser.storage.sync.get.bind(fakeBrowser.storage.sync);
    const realSet = fakeBrowser.storage.sync.set.bind(fakeBrowser.storage.sync);
    const steps: string[] = [];
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    vi.spyOn(fakeBrowser.storage.sync, 'get').mockImplementation(async (keys) => {
      steps.push('read');
      const seen = await realGet(keys);
      if (steps.length === 1) await held;
      return seen;
    });
    vi.spyOn(fakeBrowser.storage.sync, 'set').mockImplementation(async (items) => {
      steps.push('write');
      await realSet(items);
    });

    const both = Promise.all([
      updateSettings({ contentModification: true }),
      updateSettings({ allowlist: { add: ['example.com'], remove: [] } }),
    ]);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(steps).toEqual(['read']);

    release();
    await both;

    expect(steps).toEqual(['read', 'write', 'read', 'write']);
    expect((await realGet(SETTINGS_KEY))[SETTINGS_KEY]).toEqual({
      ...defaultSettings,
      contentModification: true,
      allowlist: ['example.com'],
    });
  });

  it('rejects when the write fails, so the page is not told it was stored', async () => {
    vi.spyOn(fakeBrowser.storage.sync, 'set').mockRejectedValueOnce(new Error('quota'));
    await expect(updateSettings({ enabled: false })).rejects.toThrow('quota');
  });

  it('a stuck worker that lands its writes late does not bring back a removed entry', async () => {
    vi.stubEnv('BROWSER', 'safari');
    await fakeBrowser.storage.sync.set({ [SETTINGS_KEY]: defaultSettings });
    // The first native call hangs, so everything queued after it waits.
    const { release } = gatedNative(() => null);
    const landed: Promise<unknown>[] = [];
    const answer = async (message: { change: SettingsChange }) => {
      const landing = updateSettings(message.change);
      landed.push(landing);
      await landing;
      return { ok: true };
    };
    vi.spyOn(fakeBrowser.runtime, 'sendMessage').mockImplementation(answer as never);
    const writer = createSettingsWriter();

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const adding = writer.change({ allowlist: { add: ['a.com'], remove: [] } });
      await vi.advanceTimersByTimeAsync(10_000);
      await adding;
      expect((await getSettings()).allowlist).toEqual(['a.com']);

      const removing = writer.change({ allowlist: { add: [], remove: ['a.com'] } });
      await vi.advanceTimersByTimeAsync(10_000);
      await removing;
      expect((await getSettings()).allowlist).toEqual([]);
    } finally {
      vi.useRealTimers();
    }

    release();
    await Promise.all(landed);
    expect(landed).toHaveLength(2);
    expect((await getSettings()).allowlist).toEqual([]);
  });
});
