import { describe, expect, it } from 'vitest';
import { runSetupSteps } from '../src/capture/setup';

/** A device that records each step, with Safari left open by the before pass. */
function recordingDevice() {
  const steps: string[] = [];
  const safariOpenDuring: Record<string, boolean> = {};
  let isSafariOpen = true;
  return {
    steps,
    safariOpenDuring,
    actions: {
      closeSafari: () => {
        isSafariOpen = false;
      },
      openInSafari: (url: string) => {
        isSafariOpen = true;
        steps.push(`open ${url}`);
      },
      closeHostApp: () => steps.push('close host app'),
      runFlow: (flow: string) => {
        safariOpenDuring[flow] = isSafariOpen;
        steps.push(flow);
      },
      settle: () => steps.push('settle'),
      log: () => {},
    },
  };
}

describe('runSetupSteps', () => {
  it('keeps Safari closed while a setup flow changes what Safari or Movar stores', () => {
    const device = recordingDevice();
    runSetupSteps(device.actions, 'https://warmup.example/');
    expect(device.safariOpenDuring).toEqual({
      '00-enable-extension': false,
      '01-host-app-hide-content': false,
    });
  });

  it('lets the extension finish its first run in Safari before the host app changes a setting', () => {
    const device = recordingDevice();
    runSetupSteps(device.actions, 'https://warmup.example/');
    expect(device.steps).toEqual([
      '00-enable-extension',
      'open https://warmup.example/',
      'settle',
      '01-host-app-hide-content',
      'close host app',
    ]);
  });
});
