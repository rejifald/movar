#!/usr/bin/env bash
#
# Regression test for scripts/push-listing-refresh.sh, against a throwaway remote.
#
# Run 52029864923 was restarted for its Mac captures. Its first attempt had
# already pushed the refresh branch without them, so the second attempt's push
# was rejected and the Mac pictures never reached the branch.
#
# Run: bash scripts/push-listing-refresh.test.sh   (also `pnpm test:push-listing-refresh`)
set -euo pipefail

# From a git hook these point at the repository being pushed, not at the fixture.
while IFS= read -r name; do unset "$name"; done < <(git rev-parse --local-env-vars)
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1
export GIT_AUTHOR_NAME=test GIT_AUTHOR_EMAIL=test@example.com
export GIT_COMMITTER_NAME=test GIT_COMMITTER_EMAIL=test@example.com

script="$(cd "$(dirname "$0")" && pwd)/push-listing-refresh.sh"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

shots=apps/extension/store-assets/screenshots
drum=apps/marketing/public/listing
branch=listing/refresh-1
remote="$work/remote.git"
fail=0

check() {
  if [ "$2" != "$3" ]; then
    echo "✗ $1: expected '$2', got '$3'" >&2
    fail=1
  fi
}

# `place <name> <phone> <mac>`: what the `place` job would hand over.
place() {
  mkdir -p "$work/$1/$shots" "$work/$1/$drum"
  echo "$2" > "$work/$1/$shots/phone.png"
  echo "$3" > "$work/$1/$shots/mac.png"
  echo "$2" > "$work/$1/$drum/phone.webp"
}

# `attempt <n> <placed>`: a fresh shallow checkout of main, as in Actions; prints `pushed`.
attempt() {
  git clone --quiet --depth=1 --branch main "file://$remote" "$work/checkout-$1"
  : > "$work/output-$1"
  (cd "$work/checkout-$1" &&
    GITHUB_OUTPUT="$work/output-$1" bash "$script" "$branch" "$work/$2" 1) > "$work/log-$1" 2>&1 ||
    { cat "$work/log-$1" >&2; echo failed; return; }
  sed -n 's/^pushed=//p' "$work/output-$1"
}

on_branch() { git --git-dir="$remote" show "refs/heads/$branch:$1"; }
commits() { git --git-dir="$remote" rev-list --count "main..refs/heads/$branch"; }

git init --quiet --bare --initial-branch=main "$remote"
git init --quiet --initial-branch=main "$work/seed"
place seed old old
echo old > "$work/seed/$shots/removed.png"
echo old > "$work/seed/$shots/removed-later.png"
echo old > "$work/seed/$shots/by-hand.png"
git -C "$work/seed" add .
git -C "$work/seed" commit --quiet -m seed
git -C "$work/seed" push --quiet "$remote" main

place unchanged old old
for name in removed removed-later by-hand; do echo old > "$work/unchanged/$shots/$name.png"; done
check 'unchanged captures push nothing' false "$(attempt 1 unchanged)"
check 'unchanged captures leave no branch' '' "$(git --git-dir="$remote" branch --list "$branch")"

place without-mac new old
for name in removed-later by-hand; do echo old > "$work/without-mac/$shots/$name.png"; done
check 'a first attempt pushes' true "$(attempt 2 without-mac)"
check 'its phone picture' new "$(on_branch "$shots/phone.png")"
check 'its drum picture' new "$(on_branch "$drum/phone.webp")"
check 'a removed shot goes' '' "$(git --git-dir="$remote" ls-tree --name-only "refs/heads/$branch" "$shots/removed.png")"

# Someone works on the branch between the two attempts.
git clone --quiet --branch "$branch" "file://$remote" "$work/person"
echo kept > "$work/person/baseline.txt"
echo hand > "$work/person/$shots/by-hand.png"
git -C "$work/person" add .
git -C "$work/person" commit --quiet -m baseline
git -C "$work/person" push --quiet origin "$branch"

# This attempt has the Mac captures and not the phone ones, which stay as committed.
place with-mac old new
echo old > "$work/with-mac/$shots/by-hand.png"
check 'a restarted run pushes too' true "$(attempt 3 with-mac)"
check 'its Mac picture' new "$(on_branch "$shots/mac.png")"
check 'the earlier phone picture stays' new "$(on_branch "$shots/phone.png")"
check 'and the earlier drum picture' new "$(on_branch "$drum/phone.webp")"
check 'a shot removed on the restart goes' '' "$(git --git-dir="$remote" ls-tree --name-only "refs/heads/$branch" "$shots/removed-later.png")"
check 'the work in between is kept' kept "$(on_branch baseline.txt)"
check 'also inside a store folder' hand "$(on_branch "$shots/by-hand.png")"
check 'one commit per push' 3 "$(commits)"

check 'the same captures again still link the branch' true "$(attempt 4 with-mac)"
check 'and add no commit' 3 "$(commits)"

[ "$fail" -eq 0 ] || exit 1
echo '✓ push-listing-refresh: first attempt, restart, repeat and no change'
