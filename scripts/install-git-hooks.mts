#!/usr/bin/env node
/**
 * `lefthook install`, from a primary checkout or a plain clone only. Run by the
 * root `prepare`.
 *
 * Every linked worktree shares the primary checkout's `.git/hooks`, and lefthook
 * writes the installing tree's own `node_modules` path into them. An install in
 * a worktree therefore repoints every checkout's hooks at a tree that is removed
 * later (docs/pitfalls.md §19). A worktree needs no install of its own: it runs
 * the shared hooks.
 *
 * Never fails the dependency install: no git, no repository or no lefthook only
 * means no hooks. Self-test: `pnpm test:install-git-hooks`.
 */
import { execFileSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import nodePath from 'node:path';

/**
 * The environment minus the variables that would aim git at another repository
 * than the working directory's (a git hook exports `GIT_DIR`). The list is
 * `git rev-parse --local-env-vars`.
 */
function cwdGitEnv(): NodeJS.ProcessEnv {
  const local = new Set(
    execFileSync('git', ['rev-parse', '--local-env-vars'], { encoding: 'utf8' }).split(/\s+/),
  );
  return Object.fromEntries(Object.entries(process.env).filter(([name]) => !local.has(name)));
}

/** A linked worktree has its own git dir, apart from the one it shares. */
function isLinkedWorktree(env: NodeJS.ProcessEnv): boolean {
  const [gitDir = '', commonDir = ''] = execFileSync(
    'git',
    ['rev-parse', '--git-dir', '--git-common-dir'],
    { encoding: 'utf8', env, stdio: ['ignore', 'pipe', 'pipe'] },
  )
    .trim()
    .split(/\r?\n/);
  return realpathSync(nodePath.resolve(gitDir)) !== realpathSync(nodePath.resolve(commonDir));
}

try {
  const env = cwdGitEnv();
  if (isLinkedWorktree(env)) {
    console.log('lefthook install skipped: a linked worktree uses the primary checkout’s hooks');
  } else {
    const lefthook = createRequire(import.meta.url).resolve('lefthook/bin/index.js');
    execFileSync(process.execPath, [lefthook, 'install'], { env, stdio: 'inherit' });
  }
} catch (error) {
  console.warn(`git hooks not installed: ${error instanceof Error ? error.message : error}`);
}
