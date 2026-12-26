#!/usr/bin/env bash
# Runs scripts/select-xcode.sh against fake /Applications folders. The macOS-only
# commands are stubs on PATH, so this runs on Linux too.
set -euo pipefail

script="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/select-xcode.sh"
work="$(cd -P "$(mktemp -d)" && pwd)"
trap 'rm -rf "$work"' EXIT

mkdir "$work/bin"
printf '#!/bin/sh\ncat "$2.version"\n' > "$work/bin/defaults"
printf '#!/bin/sh\nexit 0\n' | tee "$work/bin/sudo" "$work/bin/xcodebuild" >/dev/null
chmod +x "$work/bin/"*

install_xcode() { # <folder> <app name> <version>
  mkdir -p "$work/$1/$2/Contents"
  echo "$3" > "$work/$1/$2/Contents/Info.version"
}

failures=0
expect() { # <name> <folder> <major> <selected app, or "none">
  local env_file="$work/env" want="" got
  : > "$env_file"
  mkdir -p "$work/$2"
  [ "$4" = none ] || want="DEVELOPER_DIR=$work/$2/$4/Contents/Developer"
  if PATH="$work/bin:$PATH" XCODE_APPLICATIONS_DIR="$work/$2" GITHUB_ENV="$env_file" \
    bash "$script" "$3" > "$work/log" 2>&1; then
    got="$(cat "$env_file")"
  else
    got=""
  fi
  if [ "$got" = "$want" ] && { [ "$4" != none ] || grep -q '::error::' "$work/log"; }; then
    echo "ok   $1"
  else
    echo "FAIL $1: wanted '${want:-an error}', got '${got:-an error}'"
    cat "$work/log"
    failures=$((failures + 1))
  fi
}

# The xcode-27 image as of 2026-12-16: 27.3 is a Release Candidate behind plain links.
install_xcode image27 Xcode_27.app 27.0
install_xcode image27 Xcode_27.1.app 27.1
install_xcode image27 Xcode_27.2.app 27.2
install_xcode image27 Xcode_27.3_Release_Candidate.app 27.3
ln -s Xcode_27.1.app "$work/image27/Xcode.app"
ln -s Xcode_27.3_Release_Candidate.app "$work/image27/Xcode_27.3.app"
expect 'skips a Release Candidate behind a plainly named link' image27 27 Xcode_27.2.app

install_xcode beta Xcode_27.2.app 27.2
install_xcode beta Xcode_27.4_beta_2.app 27.4
expect 'skips a beta' beta 27 Xcode_27.2.app

install_xcode only-prerelease Xcode_27.3_Release_Candidate.app 27.3
expect 'fails when only a prerelease meets the floor' only-prerelease 27 none

install_xcode image15 Xcode_16.4.app 16.4
install_xcode image15 Xcode_26.3.app 26.3
expect 'fails when every Xcode is below the floor' image15 27 none
expect 'takes an Xcode at the floor' image15 26 Xcode_26.3.app

install_xcode double-digit Xcode_27.9.app 27.9
install_xcode double-digit Xcode_27.10.app 27.10
expect 'orders versions by number, not by text' double-digit 27 Xcode_27.10.app

expect 'fails with no Xcode at all' empty 27 none

[ "$failures" = 0 ] || exit 1
