#!/usr/bin/env node
/**
 * Self-test for the `prepare` hook installer: real repositories in a temp dir
 * and the real lefthook, then the settings that keep the other two installers
 * out of a linked worktree (docs/pitfalls.md §19).
 *
 * Run: tsx scripts/install-git-hooks.test.mts   (also `pnpm test:install-git-hooks`)
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import nodePath from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repoRoot = nodePath.join(import.meta.dirname, '..');
const script = fileURLToPath(new URL('install-git-hooks.mts', import.meta.url));
const tsx = pathToFileURL(createRequire(import.meta.url).resolve('tsx')).href;

// This test runs from the pre-push hook, whose git variables would aim every
// command below at the repository being pushed. The user's own git config stays
// out too: a global `core.hooksPath` would receive the fixture's hooks.
const local = execFileSync('git', ['rev-parse', '--local-env-vars'], { encoding: 'utf8' });
const localVars = new Set(local.split(/\s+/));
const baseEnv: NodeJS.ProcessEnv = {
  ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !localVars.has(name))),
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
};

const scratch = mkdtempSync(nodePath.join(tmpdir(), 'install-git-hooks-'));
const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', args, { cwd, env: baseEnv, stdio: 'pipe' });
const install = (cwd: string, env: Record<string, string> = {}) =>
  execFileSync(process.execPath, ['--import', tsx, script], {
    cwd,
    encoding: 'utf8',
    env: { ...baseEnv, ...env },
    stdio: 'pipe',
  });

try {
  const primary = nodePath.join(scratch, 'primary');
  const linked = nodePath.join(scratch, 'linked');
  const hook = nodePath.join(primary, '.git/hooks/pre-commit');

  git(scratch, 'init', '-q', 'primary');
  writeFileSync(
    nodePath.join(primary, 'lefthook.yml'),
    'pre-commit:\n  commands:\n    noop:\n      run: exit 0\n',
  );
  git(primary, 'add', 'lefthook.yml');
  git(primary, '-c', 'user.name=t', '-c', 'user.email=t@t.test', 'commit', '-qm', 'init');
  git(primary, 'worktree', 'add', '-q', linked);

  const skipped = install(linked);
  assert.match(skipped, /skipped: a linked worktree/);
  assert.ok(!existsSync(hook), 'a linked worktree installed the shared hooks');

  // A hook's GIT_DIR must not pass a worktree off as the primary checkout.
  assert.match(install(linked, { GIT_DIR: nodePath.join(primary, '.git') }), /skipped/);
  assert.ok(!existsSync(hook), 'GIT_DIR made a linked worktree install the shared hooks');

  install(primary);
  assert.ok(existsSync(hook), 'the primary checkout did not install the hooks');

  // The worktree runs those shared hooks, and they stay as the primary left them.
  const installed = readFileSync(hook, 'utf8');
  install(linked);
  git(linked, 'hook', 'run', 'pre-commit');
  assert.equal(readFileSync(hook, 'utf8'), installed, 'a linked worktree rewrote the shared hooks');

  // Outside a repository (the AMO source archive) the install still succeeds.
  install(scratch);
} finally {
  rmSync(scratch, { recursive: true, force: true });
}

const read = (file: string) => readFileSync(nodePath.join(repoRoot, file), 'utf8');
const { scripts } = JSON.parse(read('package.json')) as { scripts: Record<string, string> };
assert.equal(scripts.prepare, 'tsx scripts/install-git-hooks.mts && tsx scripts/gen-theme-css.mts');
assert.match(
  read('pnpm-workspace.yaml'),
  /^ {2}lefthook: false$/m,
  'pnpm-workspace.yaml: lefthook’s own postinstall runs `lefthook install -f` in any tree',
);
assert.match(
  read('lefthook.yml'),
  /^no_auto_install: true$/m,
  'lefthook.yml: without it `lefthook run` reinstalls the hooks from any tree',
);

console.log('✓ install-git-hooks: primary installs, linked worktree skips');
