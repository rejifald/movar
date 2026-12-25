#!/usr/bin/env bash
# One SHA-256 for a build output, a file or a whole directory (names and contents).
#
#   scripts/build-digest.sh print <path>             print the digest
#   scripts/build-digest.sh check <path> <digest>    exit 1 unless <path> has it
#
# release.yml: `prepare` prints the digest of what it built as a job output, and every
# job that hands the build to a store checks what it downloaded against it. An
# artifact can be replaced by another job of the same run; a job output can't.
# Runs on Linux and macOS, so it uses `shasum`, which both have.
set -euo pipefail

digest() {
  if [ -d "$1" ]; then
    (cd "$1" && find . -type f -print0 | LC_ALL=C sort -z | xargs -0 shasum -a 256) |
      shasum -a 256 | cut -d' ' -f1
  else
    shasum -a 256 <"$1" | cut -d' ' -f1
  fi
}

case "${1:-}" in
  print) digest "$2" ;;
  check)
    want="${3:-}"
    if ! [[ "$want" =~ ^[0-9a-f]{64}$ ]]; then
      echo "::error::no digest to check $2 against" >&2
      exit 1
    fi
    got="$(digest "$2")"
    if [ "$got" != "$want" ]; then
      echo "::error::$2 is not what the prepare job built (got $got, want $want)" >&2
      exit 1
    fi
    echo "$2 matches the prepare job's build"
    ;;
  *)
    echo "usage: $0 print <path> | check <path> <digest>" >&2
    exit 2
    ;;
esac
