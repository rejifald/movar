#!/usr/bin/env bash
#
# Regression test for the `ci-gate` job in .github/workflows/ci.yml, the single
# required status check on main.
#
# The gate once listed the BAD results (`*failure*`, `*cancelled*`), so a job no
# runner ever acquired (`abandoned`) passed it. This runs the step's real shell,
# cut out of the workflow, and asserts that only `success` and `skipped` pass. It
# also rejects any workflow condition that compares a `needs.*.result` against a
# bad value, the same defect in another place.
#
# Run: bash scripts/ci-gate.test.sh   (also `pnpm test:ci-gate`)
set -uo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
workflow="$root/.github/workflows/ci.yml"

# The `run: |` block of the `ci-gate` job, dedented.
gate="$(awk '
  /^  [A-Za-z0-9_-]+:[[:space:]]*$/ { in_job = ($1 == "ci-gate:"); in_run = 0 }
  in_job && /^        run: \|/ { in_run = 1; next }
  in_run && /^          / { print substr($0, 11); next }
  in_run && NF { in_run = 0 }
' "$workflow")"

if [ -z "$gate" ]; then
  echo "✗ could not find the ci-gate run block in $workflow" >&2
  exit 1
fi

fail=0

# The script is fed only through RESULTS, so an expression inlined into it would
# leave these cases testing something other than what GitHub runs.
if [[ "$gate" == *'${{'* ]] ||
  ! grep -qF "RESULTS: \${{ join(needs.*.result, ',') }}" "$workflow"; then
  echo "✗ the gate must read RESULTS from join(needs.*.result, ',') via env:" >&2
  fail=1
fi

# `assert <pass|block> <results>`: runs the gate the way Actions does (`bash -e`).
assert() {
  local expected="$1" results="$2" actual="pass" out
  out="$(RESULTS="$results" bash -e -c "$gate" 2>&1)" || actual="block"
  if [ "$actual" != "$expected" ]; then
    echo "✗ '$results': expected $expected, got $actual — $out" >&2
    fail=1
  elif [ "$expected" = "block" ] && [[ "$out" != *"::error::"*"($results)"* ]]; then
    echo "✗ '$results': blocked without naming the results — $out" >&2
    fail=1
  fi
}

assert pass 'success,success,success'
assert pass 'success,skipped,success'
assert pass 'skipped'
assert block 'success,success,success,success,success,abandoned'
assert block 'abandoned'
assert block 'success,failure'
assert block 'cancelled,success'
assert block 'success,timed_out,skipped'
assert block 'success,some_future_result'
assert block 'successful'
assert block 'success,'
assert block ''

# No condition anywhere may pick out bad job results: compare with 'success' or
# 'skipped' instead, so a result nobody listed stays blocking.
bad="$(grep -rnE \
  -e "needs\.[^}]*(result[^}]*['\"*](failure|cancelled)|(failure|cancelled)['\"*][^}]*result)" \
  -e '\*(failure|cancelled)\*' \
  "$root/.github" | grep -vE '^[^:]+:[0-9]+:[[:space:]]*#')"
if [ -n "$bad" ]; then
  echo "✗ a condition lists bad job results; allow only success/skipped:" >&2
  echo "$bad" >&2
  fail=1
fi

[ "$fail" = 0 ] && echo "✓ ci-gate passes only on success/skipped"
exit "$fail"
