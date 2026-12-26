import { describe, expect, it } from 'vitest';
import { newestIosRuntime } from '../src/capture/ios-runtime';
import type { SimRuntime } from '../src/capture/ios-runtime';

const PRO_MAX = 'iPhone 17 Pro Max';

function runtime(platform: string, version: string, suffix: string, devices: string[]): SimRuntime {
  return {
    identifier: `com.apple.CoreSimulator.SimRuntime.${platform}-${version.replace('.', '-')}${suffix}`,
    name: `${platform} ${version}`,
    version,
    supportedDeviceTypes: devices.map((name) => ({ name })),
  };
}

describe('newestIosRuntime', () => {
  it('skips a runtime of the same version that cannot run the device', () => {
    const runtimes = [
      runtime('iOS', '27.0', '', [PRO_MAX]),
      runtime('iOS', '27.2', '-iPhone19-4', ['iPhone Duo']),
      runtime('iOS', '27.2', '', [PRO_MAX]),
    ];
    expect(newestIosRuntime(runtimes, PRO_MAX)?.identifier).toMatch(/iOS-27-2$/);
  });

  it('orders versions by number, not by text', () => {
    const runtimes = [
      runtime('iOS', '27.10', '', [PRO_MAX]),
      runtime('iOS', '27.9', '', [PRO_MAX]),
    ];
    expect(newestIosRuntime(runtimes, PRO_MAX)?.version).toBe('27.10');
  });

  it('finds nothing when only other platforms or devices are installed', () => {
    const runtimes = [
      runtime('tvOS', '27.2', '', [PRO_MAX]),
      runtime('iOS', '27.1', '', ['iPhone Duo']),
    ];
    expect(newestIosRuntime(runtimes, PRO_MAX)).toBeNull();
  });
});
