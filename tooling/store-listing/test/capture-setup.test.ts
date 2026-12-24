import { describe, expect, it } from 'vitest';
import { SAFARI_BUNDLE_ID, setUpExtension } from '../src/capture/setup';

const WARMUP_URL = 'https://example.test/';
const HOST_APP_ID = 'app.host';

/** A simulator stand-in that tracks which apps run; Safari is still open from the before pass. */
function fakeDevice() {
  const running = new Set([SAFARI_BUNDLE_ID]);
  const flows: { flow: string; isSafariRunning: boolean }[] = [];
  const events: string[] = [];
  setUpExtension(
    {
      terminate: (bundleId) => {
        running.delete(bundleId);
      },
      runFlow: (flow) => {
        flows.push({ flow, isSafariRunning: running.has(SAFARI_BUNDLE_ID) });
        events.push(flow);
      },
      openUrl: (url) => {
        running.add(SAFARI_BUNDLE_ID);
        events.push(url);
      },
      sleep: () => {
        events.push('settle');
      },
    },
    WARMUP_URL,
    HOST_APP_ID,
  );
  return { events, flows };
}

describe('extension setup order', () => {
  // A live Safari writes its stale extension state over the access Settings just granted.
  it('has Safari closed during every setup flow', () => {
    expect(fakeDevice().flows).toEqual([
      { flow: '00-enable-extension', isSafariRunning: false },
      { flow: '01-host-app-hide-content', isSafariRunning: false },
    ]);
  });

  it('lets Safari run the extension once before the host app changes a setting', () => {
    expect(fakeDevice().events).toEqual([
      '00-enable-extension',
      WARMUP_URL,
      'settle',
      '01-host-app-hide-content',
    ]);
  });
});
