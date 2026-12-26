#!/usr/bin/env node
/**
 * Self-test for the git-hook Nx daemon guard (issue #693): fixtures for what
 * reaches Nx and what fails, then the live `lefthook.yml`.
 *
 * Run: tsx scripts/check-hook-nx-daemon.test.mts   (also `pnpm test:hook-nx-daemon`)
 */
import assert from 'node:assert/strict';

import {
  findOffenders,
  reachesNx,
  readLefthookConfig,
  readWorkspace,
  type Workspace,
} from './check-hook-nx-daemon.mts';

const workspace: Workspace = {
  root: {
    direct: 'nx run-many -t lint',
    chained: 'pnpm lint:root && pnpm run direct',
    'lint:root': 'eslint scripts/',
    filtered: 'pnpm --filter @x/app gen',
    harmless: 'pnpm lint:root',
    loop: 'pnpm loop',
  },
  members: { '@x/app': { gen: 'pnpm build', build: 'nx build app' }, '@x/lib': { gen: 'tsc' } },
};

const reaching = [
  'nx affected -t test',
  'pnpm exec nx run-many -t build',
  './node_modules/.bin/nx build',
  'pnpm direct',
  'pnpm run chained',
  'pnpm filtered',
  'pnpm --filter=@x/app run gen',
  'pnpm -r gen',
  'echo ok; NODE_OPTIONS=--x pnpm direct',
];
for (const command of reaching) assert.ok(reachesNx(command, workspace), command);

const quiet = [
  'pnpm harmless',
  'pnpm --filter @x/lib gen',
  'pnpm exec prettier --write {staged_files}',
  'pnpm loop',
];
for (const command of quiet) assert.ok(!reachesNx(command, workspace), command);

const off = { NX_DAEMON: 'false' };
assert.deepEqual(
  findOffenders(
    {
      'pre-commit': {
        commands: {
          bare: { run: 'pnpm direct' },
          nested: { run: 'pnpm chained' },
          enabled: { run: 'pnpm direct', env: { NX_DAEMON: 'true' } },
          set: { run: 'pnpm direct', env: off },
          quiet: { run: 'pnpm harmless' },
        },
        scripts: { 'check.sh': { runner: 'bash' } },
      },
      'pre-push': {
        jobs: [
          { name: 'covered', env: off, group: { jobs: [{ name: 'a', run: 'nx build' }] } },
          { name: 'open', group: { jobs: [{ name: 'b', run: 'nx build' }] } },
        ],
      },
    },
    workspace,
  ),
  [
    'pre-commit.bare',
    'pre-commit.nested',
    'pre-commit.enabled',
    'pre-commit.check.sh',
    'pre-push.open.b',
  ],
);

const live = readLefthookConfig();
assert.ok('pre-commit' in live && 'pre-push' in live, 'lefthook dump returned no hooks');
assert.deepEqual(
  findOffenders(live, readWorkspace()),
  [],
  "lefthook.yml: a command reaches Nx without `env: NX_DAEMON: 'false'` (docs/pitfalls.md)",
);

console.log('✓ check-hook-nx-daemon: fixtures and the live lefthook.yml');
