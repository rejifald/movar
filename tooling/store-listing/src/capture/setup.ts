/**
 * The order of the device setup between the before pass and the listing shots:
 * switch the extension on, let Safari run it once, then change the setting in the
 * host app. The device calls are passed in, so a test can hold the order.
 */

export const SAFARI_BUNDLE_ID = 'com.apple.mobilesafari';

/** How long Safari gets to run the extension's first-run setup before the host app changes a setting. */
const FIRST_RUN_SETTLE_MS = 20_000;

export interface SetupDevice {
  readonly terminate: (bundleId: string) => void;
  /** Runs a Maestro setup flow; throws when it fails. */
  readonly runFlow: (flow: string) => void;
  readonly openUrl: (url: string) => void;
  readonly sleep: (ms: number) => void;
}

/**
 * Safari must not be running while Settings switches the extension on. A live
 * Safari loads the new extension at once: it reads `WebExtensions/Extensions.plist`
 * and later writes its copy back. On a slow runner that write lands after Settings
 * saved "All Websites: Allow" and restores "Ask": Movar then never acts on a page,
 * and Safari shows "Additional permission requested" (CI run 51470188967, iPhone uk).
 *
 * The first Safari run comes BEFORE the host-app change: on the extension's very
 * first launch, its install initialiser can race the adoption of a host-app change
 * and write the defaults over it (content hiding silently off); a change made after
 * the first run is adopted cleanly. `warmupUrl` is a page the run serves anyway.
 */
export function setUpExtension(device: SetupDevice, warmupUrl: string, hostAppId: string): void {
  device.terminate(SAFARI_BUNDLE_ID);
  device.runFlow('00-enable-extension');
  device.openUrl(warmupUrl);
  device.sleep(FIRST_RUN_SETTLE_MS);
  device.terminate(SAFARI_BUNDLE_ID);
  device.runFlow('01-host-app-hide-content');
  device.terminate(hostAppId);
}
