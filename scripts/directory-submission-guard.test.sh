#!/usr/bin/env bash
#
# Regression test for .github/workflows/directory-submission-guard.yml: a
# submission that moves a file from elsewhere into the directory folder removes
# that file, so it must be refused like any other change outside the folder.
#
# Runs the step's real shell, cut out of the workflow, in a throwaway repository.
#
# Run: bash scripts/directory-submission-guard.test.sh   (also `pnpm test:submission-guard`)
set -uo pipefail

# A git hook exports GIT_DIR and friends, which would aim the git commands below
# at the repository being committed to.
while IFS= read -r name; do unset "$name"; done < <(git rev-parse --local-env-vars)

root="$(cd "$(dirname "$0")/.." && pwd)"
workflow="$root/.github/workflows/directory-submission-guard.yml"

guard="$(awk '
  /^        run: \|/ { in_run = 1; next }
  in_run && /^          / { print substr($0, 11); next }
  in_run && NF { in_run = 0 }
' "$workflow")"
if [ -z "$guard" ] || [[ "$guard" == *'${{'* ]]; then
  echo "✗ no run block that reads only BASE_SHA and HEAD_SHA in $workflow" >&2
  exit 1
fi

repo="$(mktemp -d)"
trap 'rm -rf "$repo"' EXIT
cd "$repo" || exit 1
projects=apps/marketing/src/content/projects
git init -q . && [ "$(git rev-parse --absolute-git-dir)" = "$(pwd -P)/.git" ] || exit 1
git config user.email test@example.test && git config user.name test
# The default in git, whatever this machine's config says.
git config diff.renames true
mkdir -p "$projects" scripts
echo '{ "name": "one" }' >"$projects/one.json"
seq 1 40 >scripts/check.sh
git add -A && git -c core.hooksPath=/dev/null commit -qm base
base="$(git rev-parse HEAD)"

fail=0
# `assert <pass|block> <label> <command>`: the guard's verdict on a commit that <command> makes.
assert() {
  local expected="$1" label="$2" actual=pass
  git reset -q --hard "$base"
  eval "$3"
  git add -A && git -c core.hooksPath=/dev/null commit -qm change
  BASE_SHA="$base" HEAD_SHA="$(git rev-parse HEAD)" bash -e -c "$guard" >/dev/null 2>&1 || actual=block
  if [ "$actual" = "$expected" ]; then
    echo "  ✓ $label"
  else
    echo "  ✗ $label: expected $expected, got $actual" >&2
    fail=1
  fi
}

assert pass 'a new entry' "echo '{}' >$projects/two.json"
assert pass 'an entry renamed inside the folder' "git mv $projects/one.json $projects/uno.json"
assert block 'a change elsewhere' 'echo x >>scripts/check.sh'
assert block 'a file moved into the folder' "git mv scripts/check.sh $projects/two.json"

[ "$fail" -eq 0 ] && echo '✓ directory submission guard test passed'
exit "$fail"
