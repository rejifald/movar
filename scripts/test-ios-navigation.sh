#!/usr/bin/env bash
# Run the iPhone app's navigation test (NavigationUITests) on a throwaway simulator.
#
#   scripts/test-ios-navigation.sh [device type]     # default: iPhone 17 Pro
#
# The gitignored app resources must be built first, as for any Xcode build of the
# app: see the steps before this one in .github/workflows/safari-wrapper.yml.
#
# It creates its own simulator and deletes it afterwards, so it never touches a
# device you are using. The result bundle's path is printed for a failed run.
set -euo pipefail

device_type="${1:-iPhone 17 Pro}"
root="$(cd "$(dirname "$0")/.." && pwd)"
work="${RUNNER_TEMP:-$(mktemp -d)}/ios-navigation"
mkdir -p "$work"
rm -rf "$work/result.xcresult"

# With no runtime named, simctl takes the newest one that runs the device.
udid="$(xcrun simctl create "movar-navigation-$$" "$device_type")"
cleanup() {
  xcrun simctl shutdown "$udid" >/dev/null 2>&1 || true
  xcrun simctl delete "$udid" >/dev/null 2>&1 || true
}
trap cleanup EXIT
xcrun simctl bootstatus "$udid" -b >/dev/null

# Signed ad hoc, not unsigned: without entitlements the App Group is missing and
# the app's settings do not load (tooling/store-listing/src/capture/build.ts).
if ! xcodebuild test \
  -project "$root/apps/extension/safari/Movar/Movar.xcodeproj" \
  -scheme "Movar (iOS)" -configuration Debug \
  -destination "platform=iOS Simulator,id=$udid" \
  -derivedDataPath "$work/DerivedData" \
  -resultBundlePath "$work/result.xcresult" \
  -parallel-testing-enabled NO \
  CODE_SIGN_IDENTITY=- CODE_SIGN_STYLE=Manual DEVELOPMENT_TEAM= PROVISIONING_PROFILE_SPECIFIER=; then
  echo "✗ iPhone navigation test failed; result bundle: $work/result.xcresult" >&2
  exit 1
fi

# A run that executed nothing exits 0 as well.
passed="$(xcrun xcresulttool get test-results summary --path "$work/result.xcresult" \
  | plutil -extract passedTests raw -o - -)"
if [ "${passed:-0}" -lt 1 ]; then
  echo "✗ no navigation test ran" >&2
  exit 1
fi
echo "✓ iPhone navigation: $passed tests passed"
