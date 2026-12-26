/** Pure choice of the simulator runtime to capture on. */

/** The part of `simctl list runtimes --json` this choice reads. */
export interface SimRuntime {
  readonly identifier: string;
  readonly name: string;
  readonly version: string;
  readonly supportedDeviceTypes?: readonly { readonly name: string }[];
}

/**
 * Newest iOS runtime that can run `deviceType`, or null. Newest alone is not
 * enough: GitHub's `xcode-27` image has two iOS 27.2 runtimes, and one of them
 * serves only the iPhone Duo.
 */
export function newestIosRuntime(
  runtimes: readonly SimRuntime[],
  deviceType: string,
): SimRuntime | null {
  return (
    runtimes
      .filter((r) => r.identifier.includes('SimRuntime.iOS-'))
      .filter((r) => (r.supportedDeviceTypes ?? []).some((d) => d.name === deviceType))
      .toSorted((a, b) => b.version.localeCompare(a.version, undefined, { numeric: true }))[0] ??
    null
  );
}
