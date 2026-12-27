#!/usr/bin/env bash
#
# Commit the placed store pictures and push them to the run's refresh branch.
# Called by the `propose` job of .github/workflows/store-listing.yml, from the
# root of the checkout.
#
# A restarted run keeps its run id, so its branch may exist already, from an
# attempt that had only some of the captures. The new pictures then go on top of
# it, never over it by force: someone may have pushed to that branch since.
#
# Writes `pushed=true` to $GITHUB_OUTPUT when the branch holds a refresh to
# review, `pushed=false` when the captures match what is committed.
#
# Usage: scripts/push-listing-refresh.sh <branch> <placed-dir> <run-id>
set -euo pipefail

STORE_FOLDERS=(apps/extension/store-assets/screenshots apps/marketing/public/listing)

# A function, so bash has read all of it before the switch below can change this file.
main() {
  local branch="$1" placed="$2" run_id="$3" existing dir pushed=true

  existing="$(git ls-remote --heads origin "refs/heads/$branch")"
  if [ -n "$existing" ]; then
    echo "$branch exists from an earlier attempt: adding to it."
    git fetch --quiet --depth=1 origin "refs/heads/$branch"
    git switch --quiet -C "$branch" FETCH_HEAD
  else
    git switch --quiet -c "$branch"
  fi

  # Both folders are replaced as a whole, so a shot that `place` removed goes too.
  for dir in "${STORE_FOLDERS[@]}"; do
    rm -rf "$dir"
    cp -R "$placed/$dir" "$dir"
  done
  git add "${STORE_FOLDERS[@]}"

  if ! git diff --cached --quiet; then
    git config user.name 'github-actions[bot]'
    git config user.email '41898282+github-actions[bot]@users.noreply.github.com'
    git commit --quiet -m "chore(listing): refresh store screenshots from run $run_id"
    git push origin "refs/heads/$branch:refs/heads/$branch"
  elif [ -n "$existing" ]; then
    echo 'Nothing new: the branch already holds these captures.'
  else
    echo 'Nothing changed: the captures match what is committed.'
    pushed=false
  fi
  echo "pushed=$pushed" >> "${GITHUB_OUTPUT:-/dev/stdout}"
}

main "$@"
exit
