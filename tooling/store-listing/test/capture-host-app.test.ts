import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SafariUi } from '../src/capture/desktop/safari';
import { log, out } from '../src/capture/sh';

vi.mock('../src/capture/sh', () => ({ out: vi.fn(), log: vi.fn() }));
vi.mock('../src/capture/retry', () => ({ sleepSync: vi.fn() }));

const AX = 'movar-ax';
const PRESSED = { labels: [], performed: true, before: 0, after: 1 };

/** A runner whose Movar window answers `press`; everything else succeeds with no output. */
function runner(press: () => string): void {
  vi.mocked(out).mockImplementation((command, args) => {
    if (command !== AX) return '';
    if (args[0] === 'dump') return JSON.stringify({ tree: 'AXWindow Movar' });
    return args.includes('AXMenuItem') ? '{}' : press();
  });
}

const commands = (): string[] =>
  vi.mocked(out).mock.calls.map(([command, args]) => [command, ...args].join(' '));

describe('turning content hiding on in the Mac app', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockReturnValue();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.mocked(out).mockReset();
    vi.mocked(log).mockReset();
  });

  it('uses the toggle in its window', () => {
    runner(() => JSON.stringify(PRESSED));
    new SafariUi(AX, '/nonexistent/debug').enableContentHiding('/Applications/Movar.app');
    expect(vi.mocked(log).mock.calls.flat()).toContain(
      '▸ host app ▸ Hide content in blocked languages: 0 → 1',
    );
  });

  // Run 51991260042: the window was empty, the setting was written behind its back, the job passed.
  it('fails when the window has no toggle, and never writes the setting itself', () => {
    runner(() => {
      throw new Error('no match');
    });
    const ui = new SafariUi(AX, '/nonexistent/debug');
    expect(() => {
      ui.enableContentHiding('/Applications/Movar.app');
    }).toThrow('host-sidebar: no match');
    expect(commands().filter((command) => command.startsWith('defaults write'))).toEqual([]);
  });

  it('quits the app after a failure, so the next locale starts clean', () => {
    runner(() => {
      throw new Error('no match');
    });
    const ui = new SafariUi(AX, '/nonexistent/debug');
    expect(() => {
      ui.enableContentHiding('/Applications/Movar.app');
    }).toThrow();
    expect(commands()).toContain('killall Movar');
  });
});
