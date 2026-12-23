# Metrics gate

A PR-time check that fails when a change **degrades measured quality**, with a
human-only override for intentional regressions. It's the enforcement half of
the README [`## Metrics`](../README.md#metrics) story — the rendering half
(`pnpm check:readme`) keeps the README text in sync with the committed snapshot,
but can't notice when the snapshot itself drifts from reality. This gate does.

## What it checks

Implemented in [`scripts/metrics-gate.mts`](../scripts/metrics-gate.mts), run by
[`.github/workflows/metrics-gate.yml`](../.github/workflows/metrics-gate.yml) on
every PR. It recomputes the dynamic metrics for the PR head and compares them
three ways:

| #   | Check                       | Fails when                                                                                        | Overridable?                                  |
| --- | --------------------------- | ------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| 1   | **Coverage freshness**      | the committed `readme-metrics.snapshot.json` coverage ≠ recomputed coverage                       | No — a wrong number is wrong, not a trade-off |
| 2   | **Coverage regression**     | recomputed line/branch coverage drops below the base commit's snapshot                            | Yes (label)                                   |
| 3   | **Code-quality regression** | `fallow audit --base <base>` finds new dead code, complexity, or duplication                      | Yes (label)                                   |
| 4   | **Coverage floor**          | recomputed line/branch coverage drops below the absolute `COVERAGE_FLOOR`                         | No — a waivable floor is the ratchet it stops |
| 5   | **Source freshness**        | the committed `loc` drifts past `LOC_TOLERANCE`, or a suppression count differs, from a live scan | No — same reason as 1                         |

Check 1 does double duty: enforcing it on every PR keeps `main`'s committed
snapshot honest, which is what lets check 2 use that snapshot as the baseline
instead of re-running coverage on the base commit.

Check 4 is the backstop check 2 can't be: base-relative regression only catches
a single large drop, so a run of sub-threshold PRs — or repeated use of the
override label — could ratchet coverage down indefinitely. The absolute floor
(`COVERAGE_FLOOR` in [`scripts/metrics-gate.mts`](../scripts/metrics-gate.mts),
seeded a whole point below the current snapshot at `lines 91.7 / branches 84.6`)
is a hard minimum that the `accept-metrics-regression` label does **not** bypass.
Raise it deliberately as real coverage climbs (commit the new numbers); never
lower it to make a red gate pass. A breach exits with code `3`.

Check 5 closes the gap check 1 left. Coverage is snapshotted because
recomputing it costs a full test run; `loc` and the suppression counts come from
a filesystem walk that takes milliseconds, so they were un-checked out of habit
rather than cost — and an unchecked `loc` is a number the README states _about
the project_ that nothing had ever compared to the project. It is deliberately
asymmetric. `loc` gets a ±`LOC_TOLERANCE` (500) band because it moves on nearly
every TypeScript PR, and an exact pin would force the remedy after every review
fixup that touches one line; the README renders it as `~61k`, so precision past
that is precision nobody reads. Suppression counts are matched **exactly**,
because each one is a deliberate decision to silence a linter and this number is
the only thing that makes adding one visible — a tolerance there would be a
budget for accumulating them quietly. A breach exits with code `4`.

The absolute fallow **health score** is intentionally _not_ gated — it folds in
git churn and drifts commit-to-commit independent of the diff, which would make
the check flaky. Base-relative quality regressions are caught by `fallow audit`
(check 3) instead.

## Fixing a red gate

- **Stale coverage (exit 2):** run `pnpm metrics` and commit the updated
  `scripts/readme-metrics.snapshot.json` (and `README.md`).
- **Stale source metrics (exit 4):** run `pnpm gen:readme --refresh-source` and
  commit the updated snapshot (and `README.md`). Unlike exit 2 this needs no
  coverage or fallow run — it rescans the tree and re-pins only `loc` and the
  suppression counts, in well under a second. If the failure names a
  _suppression_ count you did not intend to change, that is the check working:
  find the `eslint-disable` / `fallow-ignore` the diff added.
- **Coverage regression (exit 1):** add tests, or accept it (below).
- **`fallow audit` regression (exit 1):** remove the dead code / split the
  complex function / de-duplicate, or accept it (below). `pnpm metrics:audit`
  reproduces it locally.

## The override (intentional regressions)

Sometimes a regression is the right call (deleting a well-tested module, adding
inherently-untestable glue). To merge anyway, a **maintainer** adds the
`accept-metrics-regression` label to the PR. The `labeled` event re-runs the
gate, which now passes with the regression logged in the check output.

**Only a human maintainer may apply it.** The `override-guard` job in
[`metrics-gate.yml`](../.github/workflows/metrics-gate.yml) looks up which
account applied the label, on every run of a PR that carries it. The gate honors
the label only when that account is on the job's `MAINTAINERS` allowlist and is
not a bot; if the job fails, the label does not count. So `github-actions[bot]`,
any GitHub App, and any non-maintainer account are hard-blocked from waving a
regression through. The job also removes a rejected label and comments why. On a
fork PR its token is read-only, so there the label stays on but is ignored.

The guard was its own `pull_request_target` workflow until 2026-12. GitHub
[blocks that event in public repositories by default](https://docs.github.com/en/actions/reference/security/securely-using-pull_request_target#default-policy-for-pull_request_target)
since 2026-12-02, so it could not start.
[`scripts/metrics-override-guard.test.mts`](../scripts/metrics-override-guard.test.mts)
runs the job's real script and fails on any workflow that uses the event.

> [!IMPORTANT]
> GitHub gates on **identity**, not intent. The guard hard-blocks other
> accounts, but it cannot tell an agent driving a maintainer's _own_ account
> from the maintainer. Today agents run under the `rejifald` account, so for
> agent-authored PRs the override is an **audited, deliberate action** (it shows
> in the PR timeline and the gate log) rather than a technical wall. The moment
> agents get a distinct identity, leave that identity off `MAINTAINERS` and the
> wall becomes real — no other change needed.

## Enforcement (the ruleset)

The gate only blocks merges because the branch **ruleset** marks `metrics-gate`
a required status check. The config is committed as code at
[`.github/rulesets/main-metrics-gate.json`](../.github/rulesets/main-metrics-gate.json):

- **Requires a PR** with `required_approving_review_count: 0`. Requiring a PR is
  what forces every change through the gate; 0 approvals is necessary because
  this is a solo repo and GitHub blocks self-approval — a `>= 1` requirement
  would lock the sole maintainer out of their own PRs.
- **Requires** `ci-gate` and `metrics-gate` to pass (strict / up-to-date).
  `ci-gate` (in [`ci.yml`](../.github/workflows/ci.yml)) is an aggregator that
  passes only when every job in its `needs:` list ends `success` or `skipped` —
  so the ruleset references one stable context and never has to change when a job
  is added, renamed, or split.
  (`verify-release` runs post-merge via its own
  [`verify-release.yml`](../.github/workflows/verify-release.yml) on pushes to
  `main`, not on PRs, so it is deliberately not a merge gate.)
- **`bypass_actors: []`** — applies to admins too, so even the owner must add
  the override label rather than silently force-merging a regression. The
  committed JSON is config-as-code, not auto-synced: after a PR that edits it
  merges, the owner applies it with the command below, or the live ruleset keeps
  its previous (possibly admin-bypassing) state.

### Applying / updating it

The ruleset is one of the repository settings kept as files (the rest are in
[`.github/settings/`](../.github/settings/README.md)). One command compares them with
GitHub and writes the difference, with the owner's own `gh` login:

```sh
pnpm repo:settings check         # exit 0 = GitHub matches the files, 1 = it differs, 2 = error
pnpm repo:settings apply         # print the plan, write nothing
pnpm repo:settings apply --yes   # print the plan, then write what differs
```

It finds the ruleset by its `name`: it updates the one that exists and creates it only
when none has that name. A live field the JSON doesn't name is listed as unmanaged and
keeps its value; a live rule or bypass actor the JSON doesn't have is a difference, and
`apply` removes it. CI can't run `check` (a workflow's `GITHUB_TOKEN` has no
administration permission), so it is a step in
[cutting a release](release-credentials.md#cutting-a-release).

> **Rollout order:** land `metrics-gate.yml` on `main` **before** activating the
> ruleset. If `metrics-gate` is required before the workflow exists on `main`,
> PRs wait forever on a check that never reports. To stage safely, create it with
> `"enforcement": "evaluate"` first (logs but doesn't block), then flip to
> `"active"`.

### When a second maintainer joins

Switch the human override from "label only" to "label **and** a required Code
Owner approval": set `require_code_owner_review: true` and
`required_approving_review_count: 1` in the `pull_request` rule, and add them to
[`.github/CODEOWNERS`](../.github/CODEOWNERS). Self-approval stops being a
blocker once there are two humans.
