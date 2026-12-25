#!/usr/bin/env bash
# Move the built web resources of the Safari wrapper between CI jobs.
#
#   scripts/safari-resources.sh pack   <file.tar>   # in a job without secrets
#   scripts/safari-resources.sh unpack <file.tar>   # in the job that signs
#
# Building them runs the whole dependency tree, so it happens in a job that holds
# no credentials; the signing job only receives files. `unpack` therefore treats
# the archive as untrusted: it takes the two Resources folders and nothing else,
# and fails if a committed file (an Xcode build script, a signing script) changed.
set -euo pipefail

mode="${1:?usage: safari-resources.sh pack|unpack <file.tar>}"
archive="${2:?usage: safari-resources.sh pack|unpack <file.tar>}"
cd "$(dirname "${BASH_SOURCE[0]}")/.."

project="apps/extension/safari/Movar"
folders=("Shared (App)/Resources" "Shared (Extension)/Resources")

committed_files_unchanged() {
  if ! git diff --quiet HEAD -- "$1"; then
    git diff --stat HEAD -- "$1" >&2
    echo "::error::the Safari resources changed committed files; commit the generated ones first" >&2
    exit 1
  fi
}

case "$mode" in
  pack)
    # Here too, so that a stale generated file stops the build, not an approved release.
    committed_files_unchanged "$project"
    tar -cf "$archive" -C "$project" "${folders[@]}"
    ;;
  unpack)
    tar -xf "$archive" -C "$project" "${folders[@]}"
    if [ -n "$(find "$project" -type l)" ]; then
      echo "::error::the Safari resources contain a symbolic link" >&2
      exit 1
    fi
    committed_files_unchanged .
    ;;
  *)
    echo "unknown mode: $mode" >&2
    exit 2
    ;;
esac

for file in "Shared (App)/Resources/host-app.js" "Shared (App)/Resources/engine.js" \
  "Shared (Extension)/Resources/manifest.json"; do
  [ -f "$project/$file" ] || { echo "::error::missing $file: was the Safari build run?" >&2; exit 1; }
done
