#!/usr/bin/env bash
# Point a CI job at the newest released Xcode whose major version is at least <major>.
#
#   scripts/select-xcode.sh <major>
#
# A floor, not an exact pin. App Store Connect's minimum SDK moves: a pin on 16.4
# went stale on 2026-08-11 and failed at the last step of a release. When Apple
# raises the minimum again, raise the number each workflow passes, and move the job
# to a runner image that has that Xcode.
#
# Betas and Release Candidates are skipped, because App Store Connect refuses builds
# made with most of them. GitHub's image names them in the app's real path only
# (`Xcode_27.3.app` is a link to `Xcode_27.3_Release_Candidate.app`, and the version
# inside says plain 27.3), so the link is resolved before the name is judged.
set -euo pipefail

min_major="${1:?usage: select-xcode.sh <major>}"
applications="${XCODE_APPLICATIONS_DIR:-/Applications}"

echo "Xcode versions on this runner:"
best=""
best_version=""
for candidate in "$applications"/Xcode*.app; do
  [ -d "$candidate" ] || continue
  app="$(cd -P "$candidate" && pwd)"
  version="$(defaults read "$app/Contents/Info" CFBundleShortVersionString 2>/dev/null || echo '?')"
  if [[ "$(basename "$app" | tr '[:upper:]' '[:lower:]')" =~ beta|release_candidate|_rc ]]; then
    echo "  $candidate → $version (prerelease, skipped)"
    continue
  fi
  echo "  $candidate → $version"
  [[ "$version" =~ ^[0-9]+ ]] || continue
  [ "${version%%.*}" -ge "$min_major" ] || continue
  # sort -V puts the higher version last, so the newest wins.
  if [ -z "$best" ] || [ "$(printf '%s\n%s\n' "$best_version" "$version" | sort -V | tail -1)" = "$version" ]; then
    best="$app"
    best_version="$version"
  fi
done

if [ -z "$best" ]; then
  echo "::error::No released Xcode >= $min_major on this runner. App Store Connect rejects anything built with an older SDK; move the job to a runner image that ships one."
  exit 1
fi

echo "Selected $best ($best_version)"
sudo xcode-select -s "$best/Contents/Developer"
echo "DEVELOPER_DIR=$best/Contents/Developer" >> "$GITHUB_ENV"
DEVELOPER_DIR="$best/Contents/Developer" xcodebuild -version
