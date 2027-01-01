# Repository settings

The GitHub settings of this repository, as files. Change one in a reviewed PR; after it
merges, the owner applies it with their own `gh` login. Never change a setting in the
dashboard: the next `check` reports it as drift.

```sh
pnpm repo:settings check         # live vs files: exit 0 match, 1 differs, 2 error
pnpm repo:settings apply         # print the plan, write nothing
pnpm repo:settings apply --yes   # print the plan, then write what differs
```

| File                                     | Holds                                                                           |
| ---------------------------------------- | ------------------------------------------------------------------------------- |
| [`repository.json`](repository.json)     | merge options, features, secret scanning, Dependabot security updates           |
| [`actions.json`](actions.json)           | what Actions may run, the default token's rights, fork approval, log retention  |
| [`security.json`](security.json)         | vulnerability alerts, private vulnerability reporting, immutable releases       |
| [`environments.json`](environments.json) | who approves a deployment to each environment, and from which branches and tags |
| [`../rulesets/`](../rulesets/)           | the branch ruleset, found on GitHub by its `name` (see `docs/metrics-gate.md`)  |

- **Field names are GitHub's.** Each block has the shape its REST endpoint returns, except
  that an environment's protection rules are flattened and a reviewer is named by login.
- **A field the files don't name is unmanaged:** `check` lists it and never fails on it, and
  `apply` keeps its live value. To manage one, add it here with its live value.
- **A list is complete.** A reviewer, bypass actor or ruleset rule that is live but not in the
  file is a difference, and `apply` removes it.
- **Renaming the ruleset** in its JSON makes `apply` create a second one; rename the live one
  first.
- `has_pages` is checked but not applied: turning Pages on needs a build source.
- **An environment limited to named branches or tags** sets `deployment_branch_policy` to
  `custom_branch_policies: true` and lists the patterns in `deployment_branch_policies`. The
  list has its own endpoint on GitHub; `apply` writes the environment first, then the patterns.
  A pattern is matched against the ref of the run: `*` does not match a `/`.
- No secret value belongs here. Which secret lives in which environment:
  [`docs/release-credentials.md`](../../docs/release-credentials.md).
