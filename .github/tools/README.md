# CI tools with their own lockfile

Command-line tools that run in a job holding credentials, or next to a finished store package.
Each folder is a standalone npm project, outside the pnpm workspace:

| Folder     | Used by                                                           |
| ---------- | ----------------------------------------------------------------- |
| `web-ext`  | `scripts/verify-release.sh` (lint), `release.yml` (upload to AMO) |
| `wrangler` | `deploy-marketing.yml` (deploy of movar.fyi)                      |

Why not `npx` or the workspace install:

- `npx tool@10` takes whatever that range means on the day, with no lockfile and no review.
- `pnpm install` brings in, and runs, every dependency of the repository.

Install one with `npm ci --ignore-scripts --prefix .github/tools/<tool>`, then run
`.github/tools/<tool>/node_modules/.bin/<tool>`. A new version arrives as a Renovate PR that
changes `package.json` and `package-lock.json` together.
