#!/usr/bin/env node
// scripts/repo-settings.mjs
//
// Compare this repository's GitHub settings with the files under .github/settings
// and .github/rulesets, and make GitHub match them. Zero npm dependencies; Node 22
// built-ins and the `gh` CLI, whose login does the reading and writing — no admin
// credential is stored anywhere.
//
//   pnpm repo:settings check         print each difference
//   pnpm repo:settings apply         print the same plan, write nothing
//   pnpm repo:settings apply --yes   print the plan, then write what differs
//
// Exit codes: 0 GitHub matches the files, 1 it differs, 2 an error (a failed read
// is always 2, never a match).
//
// CI cannot run this: a workflow's GITHUB_TOKEN has no administration permission,
// so `check` is a release step (docs/release-credentials.md).
//
// All decisions live in scripts/lib/repo-settings.mjs (tested with a fake client);
// this file is the I/O.

import { spawnSync } from 'node:child_process';
import nodePath from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseGhResponse, run } from './lib/repo-settings.mjs';

const REPO = 'rejifald/movar';
const TIMEOUT_MS = 30_000;
const repoRoot = nodePath.resolve(nodePath.dirname(fileURLToPath(import.meta.url)), '..');

function gh(method, path, body) {
  const args = ['api', '--hostname', 'github.com', '--include', '--method', method, path];
  if (body) args.push('--input', '-');
  const res = spawnSync('gh', args, {
    encoding: 'utf8',
    input: body ? JSON.stringify(body) : '',
    timeout: TIMEOUT_MS,
  });
  // gh exits non-zero on a 4xx but still prints the response; no response at all
  // means gh is missing, not logged in, or offline.
  const parsed = parseGhResponse(res.stdout ?? '');
  if (parsed) return parsed;
  const reason = res.error?.message ?? (res.stderr.trim() || `gh exited with ${res.status}`);
  throw new Error(`${method} ${path} got no answer: ${reason}`);
}

process.exitCode = await run({
  argv: process.argv.slice(2),
  client: gh,
  repo: REPO,
  repoRoot,
  log: console.log,
  logError: console.error,
});
