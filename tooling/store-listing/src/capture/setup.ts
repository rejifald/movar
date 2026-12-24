/** The order of the capture's setup steps, apart from the simulator that runs them, so it is unit-tested. */

/** How long Safari gets to run the extension's first-run setup before the host app changes a setting. */
const FIRST_RUN_SETTLE_MS = 20_000;

/** What setup does to the device; `run.ts` binds these to the simulator and Maestro. */
export interface SetupActions {
  readonly closeSafari: () => void;
  readonly openInSafari: (url: string) => void;
  readonly closeHostApp: () => void;
  /** Runs one setup flow; throws when it fails. */
  readonly runFlow: (flow: string) => void;
  readonly settle: (ms: number) => void;
  readonly log: (message: string) => void;
}

/**
 * Enable the extension with Safari closed, let it finish its first run in
 * Safari, THEN change the setting in the host app.
 *
 * Safari is closed first because the before pass leaves it running. A running
 * Safari reacts to the extension being switched on by reading Safari's
 * `Extensions.plist`, and writes it back a moment later. On a slow runner that
 * write lands after Settings has stored "Allow" and puts "Ask" back: Movar then
 * never acts on a page, and Safari shows "Additional permission requested".
 *
 * On the extension's very first launch, its install initialiser can race the
 * adoption of a host-app change and write the defaults over it (content hiding
 * silently off); a host-app change made after the first run is adopted cleanly.
 * `warmupUrl` is a page this run serves anyway.
 */
export function runSetupSteps(actions: SetupActions, warmupUrl: string): void {
  actions.closeSafari();
  actions.runFlow('00-enable-extension');
  actions.log('▸ warm-up: Safari first run for the extension');
  actions.openInSafari(warmupUrl);
  actions.settle(FIRST_RUN_SETTLE_MS);
  actions.closeSafari();
  actions.runFlow('01-host-app-hide-content');
  actions.closeHostApp();
}
