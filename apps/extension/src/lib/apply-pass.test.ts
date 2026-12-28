import { describe, expect, it } from 'vitest';
import { defaultSettings } from '@movar/settings';
import type { MovarSettings } from '@movar/settings';
import { createApplyPass } from './apply-pass';
import type { ApplyPass, IsCurrent } from './apply-pass';

const first: MovarSettings = { ...defaultSettings, priority: ['uk'] };
const second: MovarSettings = { ...defaultSettings, priority: ['en'] };
const third: MovarSettings = { ...defaultSettings, priority: ['pl'] };

interface StartedPass {
  settings: MovarSettings;
  isCurrent: IsCurrent;
  finish: (navigated?: boolean) => void;
  fail: (error: Error) => void;
}

/** Passes that run until the test finishes them, in the order they started. */
function harness(): { passes: ApplyPass; started: StartedPass[] } {
  const started: StartedPass[] = [];
  const passes = createApplyPass(
    async (settings, isCurrent) =>
      new Promise<boolean>((resolve, reject) => {
        started.push({
          settings,
          isCurrent,
          finish: (navigated = false) => {
            resolve(navigated);
          },
          fail: reject,
        });
      }),
  );
  return { passes, started };
}

function settingsOf(started: readonly StartedPass[]): MovarSettings[] {
  return started.map((pass) => pass.settings);
}

describe('run', () => {
  it('resolves to what the pass returned', async () => {
    const { passes, started } = harness();
    const result = passes.run(first);
    started[0]!.finish(true);
    expect(await result).toBe(true);
  });

  it('holds a request made during a pass, and runs only the latest one after it', async () => {
    const { passes, started } = harness();
    const result = passes.run(first);
    expect(await passes.run(second)).toBe(false);
    expect(await passes.run(third)).toBe(false);
    expect(settingsOf(started)).toEqual([first]);
    // Nothing moved on: the pass in flight still counts.
    expect(started[0]!.isCurrent()).toBe(true);

    started[0]!.finish();
    await result;

    expect(settingsOf(started)).toEqual([first, third]);
  });

  it('runs nothing extra after a pass that nobody interrupted', async () => {
    const { passes, started } = harness();
    const result = passes.run(first);
    started[0]!.finish();
    await result;
    expect(started).toHaveLength(1);
  });

  it('still runs the waiting request when the pass in flight throws', async () => {
    const { passes, started } = harness();
    const result = passes.run(first);
    void passes.run(second);
    started[0]!.fail(new Error('extension context invalidated'));
    await expect(result).rejects.toThrow('extension context invalidated');
    expect(settingsOf(started)).toEqual([first, second]);
  });
});

describe('supersede', () => {
  it('puts the running pass out of date and follows it with the new settings', async () => {
    const { passes, started } = harness();
    const result = passes.run(first);
    passes.supersede(second);
    expect(started[0]!.isCurrent()).toBe(false);

    started[0]!.finish();
    await result;

    expect(settingsOf(started)).toEqual([first, second]);
    expect(started[1]!.isCurrent()).toBe(true);
  });

  it('follows with the settings it already had when they are not what changed', async () => {
    const { passes, started } = harness();
    const result = passes.run(first);
    passes.supersede();
    started[0]!.finish();
    await result;
    expect(settingsOf(started)).toEqual([first, first]);
  });

  it('keeps newer settings that are already waiting', async () => {
    const { passes, started } = harness();
    const result = passes.run(first);
    passes.supersede(second);
    passes.supersede();
    started[0]!.finish();
    await result;
    expect(settingsOf(started)).toEqual([first, second]);
  });

  it('runs one follow-up for a supersede and a run of the same event', async () => {
    const { passes, started } = harness();
    const result = passes.run(first);
    passes.supersede(second);
    void passes.run(second);
    started[0]!.finish();
    await result;
    started[1]!.finish();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(settingsOf(started)).toEqual([first, second]);
  });

  it('follows a follow-up that is overtaken in its turn', async () => {
    const { passes, started } = harness();
    const result = passes.run(first);
    passes.supersede(second);
    started[0]!.finish();
    await result;
    passes.supersede(third);
    expect(started[1]!.isCurrent()).toBe(false);
    started[1]!.finish();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(settingsOf(started)).toEqual([first, second, third]);
  });

  it('follows with nothing when the new settings leave nothing to do', async () => {
    const { passes, started } = harness();
    const result = passes.run(first);
    void passes.run(second);
    passes.supersede(null);
    expect(started[0]!.isCurrent()).toBe(false);

    started[0]!.finish();
    await result;

    expect(settingsOf(started)).toEqual([first]);
  });

  it('starts nothing on an idle page, but puts what a finished pass left behind out of date', async () => {
    const { passes, started } = harness();
    const result = passes.run(first);
    started[0]!.finish();
    await result;
    expect(started[0]!.isCurrent()).toBe(true);

    passes.supersede(second);

    expect(started[0]!.isCurrent()).toBe(false);
    expect(started).toHaveLength(1);
  });
});

describe('standDown and resume', () => {
  it('puts the running pass out of date and follows it with nothing', async () => {
    const { passes, started } = harness();
    const result = passes.run(first);
    void passes.run(second);
    passes.standDown();
    expect(started[0]!.isCurrent()).toBe(false);

    started[0]!.finish();
    await result;

    expect(await passes.run(second)).toBe(false);
    expect(started).toHaveLength(1);
  });

  it('starts nothing for a settings change while standing down', async () => {
    const { passes, started } = harness();
    const result = passes.run(first);
    passes.standDown();
    passes.supersede(second);
    started[0]!.finish();
    await result;
    expect(started).toHaveLength(1);
  });

  it('runs a pass with the given settings on resume', () => {
    const { passes, started } = harness();
    passes.standDown();
    passes.resume(second);
    expect(settingsOf(started)).toEqual([second]);
    expect(started[0]!.isCurrent()).toBe(true);
  });

  it('keeps a pass from before the stand-down out of date after a resume, and follows it', async () => {
    const { passes, started } = harness();
    const result = passes.run(first);
    passes.standDown();
    passes.resume(second);
    expect(started[0]!.isCurrent()).toBe(false);
    expect(started).toHaveLength(1);

    started[0]!.finish();
    await result;

    expect(settingsOf(started)).toEqual([first, second]);
  });

  it('ignores a repeated stand-down and a resume that ends nothing', () => {
    const { passes, started } = harness();
    passes.resume(first);
    expect(started).toHaveLength(0);
    expect(passes.standDown()).toBe(true);
    expect(passes.standDown()).toBe(false);
    passes.resume(second);
    passes.resume(third);
    expect(settingsOf(started)).toEqual([second]);
  });

  it('drops a pass that was waiting when the resume has nothing to do', async () => {
    const { passes, started } = harness();
    const result = passes.run(first);
    void passes.run(second);
    passes.standDown();
    passes.supersede(third);
    passes.resume(null);

    started[0]!.finish();
    await result;

    expect(started).toHaveLength(1);
  });

  it('runs nothing on a resume with nothing to do, and works again after it', () => {
    const { passes, started } = harness();
    passes.standDown();
    passes.resume(null);
    expect(started).toHaveLength(0);
    void passes.run(first);
    expect(settingsOf(started)).toEqual([first]);
  });
});
