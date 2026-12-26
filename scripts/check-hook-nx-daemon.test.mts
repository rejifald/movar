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
    offline: 'NX_DAEMON=false nx build',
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
  'pnpm --reporter silent direct',
  'pnpm --loglevel error direct',
  'npx nx@22 build',
  'pnpm dlx nx@latest build',
  'node node_modules/nx/bin/nx.js build',
  'NX_DAEMON=true pnpm direct',
  // The setting reaches the first command only.
  'NX_DAEMON=false pnpm direct && pnpm direct',
  'echo NX_DAEMON=false nx build',
];
for (const command of reaching) assert.ok(reachesNx(command, workspace), command);

const quiet = [
  'pnpm harmless',
  'pnpm --filter @x/lib gen',
  'pnpm exec prettier --write {staged_files}',
  'pnpm loop',
  'NX_DAEMON=false pnpm direct',
  'CI=1 NX_DAEMON=false nx build',
  'pnpm offline',
  'cat nx.json',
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
