#!/usr/bin/env node
/**
 * Git-hook Nx daemon guard — run via `pnpm check:hook-nx-daemon`; its self-test,
 * which also checks the live `lefthook.yml`, is part of `pnpm test:scripts`.
 *
 * Every hook command in `lefthook.yml` that reaches Nx must set
 * `env: NX_DAEMON: 'false'`, or start with `NX_DAEMON=false` (issue #693,
 * docs/pitfalls.md): an Nx daemon that a hook starts or talks to takes on git's
 * `GIT_INDEX_FILE` and can overwrite the index with another repository's files
 * (nrwl/nx#37436, fixed in Nx 24.0.1; the setting and this guard can go once the
 * repo is on it).
 *
 * "Reaches Nx" is read from what the command runs, not from a list of names: it
 * names `nx` itself, or it runs a package.json script that does, followed
 * through nested `pnpm <script>` and `pnpm --filter <member> <script>` calls.
 * A lefthook `script:` entry cannot be read at all, so it needs the setting
 * regardless.
 *
 * Not followed, so set it by hand:
 *   - a shell or TypeScript file that spawns Nx;
 *   - a `pre<name>` or `post<name>` script;
 *   - a shorthand or alias (`pnpm t`, `npm run-script`), and `npm --prefix <dir>`;
 *   - the root package named by `--filter`;
 *   - a pnpm flag with a separate value that `FLAGS_WITH_VALUE` lacks
 *     (`pnpm --workspace-concurrency 1 lint`);
 *   - a command continued on the next line with a backslash;
 *   - lefthook's hook-level `setup:`.
 * A command that runs in a member through
 * `pnpm -C <dir>`, `cd <dir>` or lefthook's `root:` is looked up among the root
 * scripts, so it can be missed or reported for nothing.
 *
 * The config is parsed by lefthook itself (`lefthook dump`), since the repo has
 * no YAML parser of its own.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import nodePath from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = nodePath.resolve(nodePath.dirname(fileURLToPath(import.meta.url)), '..');

type Scripts = Record<string, string>;

export interface Workspace {
  root: Scripts;
  /** Member package name → its `scripts`. */
  members: Record<string, Scripts>;
}

interface Job {
  name?: string;
  run?: string;
  script?: string;
  env?: Record<string, unknown>;
  group?: { jobs?: Job[] };
}

interface Hook {
  commands?: Record<string, Job>;
  scripts?: Record<string, Job>;
  jobs?: Job[];
}

export type LefthookConfig = Record<string, unknown>;

const PACKAGE_MANAGERS = new Set(['pnpm', 'npm', 'yarn']);
const FLAGS_WITH_VALUE = new Set(['--filter', '-F', '--dir', '-C', '--reporter', '--loglevel']);
/** `nx`, `nx@22` or `nx.js`, with or without a path. */
const NX_BINARY = /^nx(?:@.+|\.js)?$/;

/** The shell words of each simple command in a command line. */
function segments(command: string): string[][] {
  return command
    .split(/&&|\|\||[;|&\n()]/)
    .map((segment) => segment.split(/[\s'"`]+/).filter((word) => word !== ''));
}

/** Whether the command starts with its own `NX_DAEMON=false`. */
function isDaemonOff(words: string[]): boolean {
  const command = words.findIndex((word) => !/^\w+=/.test(word));
  return words.slice(0, command === -1 ? undefined : command).includes('NX_DAEMON=false');
}

/** The script maps a `pnpm …` call made in `scope` may run from, and the
 *  script it names. */
function resolveCall(
  args: string[],
  scope: Scripts,
  workspace: Workspace,
): { from: Scripts[]; name?: string } {
  const filters: string[] = [];
  let isRecursive = false;
  let isWorkspaceRoot = false;
  let index = 0;
  for (; index < args.length; index += 1) {
    const word = args[index] ?? '';
    if (word === 'run') continue;
    if (!word.startsWith('-')) break;
    const [flag = '', inline] = word.split('=', 2);
    if (flag === '-r' || flag === '--recursive') isRecursive = true;
    if (flag === '-w' || flag === '--workspace-root') isWorkspaceRoot = true;
    if (!FLAGS_WITH_VALUE.has(flag)) continue;
    const value = inline ?? args[(index += 1)] ?? '';
    if (flag === '--filter' || flag === '-F') filters.push(value);
  }
  const name = args[index];
  const members = Object.values(workspace.members);
  if (filters.length > 0) {
    // A selector that is not a plain member name (a glob, `...`) may match any.
    const from = filters.flatMap((filter) => workspace.members[filter] ?? members);
    return { from, name };
  }
  if (isRecursive) return { from: members, name };
  return { from: [isWorkspaceRoot ? workspace.root : scope], name };
}

/** Whether running `command` in `scope` can start Nx with its daemon. `seen`
 *  breaks cycles. */
export function reachesNx(
  command: string,
  workspace: Workspace,
  scope: Scripts = workspace.root,
  seen = new Map<Scripts, Set<string>>(),
): boolean {
  return segments(command).some((words) => {
    if (isDaemonOff(words)) return false;
    return words.some((word, index) => {
      if (NX_BINARY.test(nodePath.basename(word))) return true;
      if (!PACKAGE_MANAGERS.has(word)) return false;
      const { from, name } = resolveCall(words.slice(index + 1), scope, workspace);
      if (name === undefined) return false;
      return from.some((scripts) => {
        const body = scripts[name];
        const visited = seen.get(scripts) ?? new Set<string>();
        if (body === undefined || visited.has(name)) return false;
        seen.set(scripts, visited.add(name));
        return reachesNx(body, workspace, scripts, seen);
      });
    });
  });
}

interface Entry {
  label: string;
  job: Job;
  env: Record<string, unknown>;
}

/** Every runnable entry of a hook, with `env` inherited from its group. */
function entries(label: string, jobs: Job[], inherited: Record<string, unknown>): Entry[] {
  return jobs.flatMap((job, index) => {
    const name = `${label}.${job.name ?? String(index)}`;
    const env = { ...inherited, ...job.env };
    if (job.group !== undefined) return entries(name, job.group.jobs ?? [], env);
    return [{ label: name, job, env }];
  });
}

const named = (record: Record<string, Job> = {}): Job[] =>
  Object.entries(record).map(([name, job]) => ({ name, ...job }));

/** `<hook>.<command>` for each entry that needs the setting and lacks it. */
export function findOffenders(config: LefthookConfig, workspace: Workspace): string[] {
  return Object.entries(config).flatMap(([hookName, value]) => {
    if (typeof value !== 'object' || value === null) return [];
    const { commands, scripts, jobs = [] } = value as Hook;
    const scriptJobs = named(scripts).map((job) => ({ ...job, script: job.name }));
    return entries(hookName, [...named(commands), ...scriptJobs, ...jobs], {})
      .filter(({ env }) => String(env['NX_DAEMON']) !== 'false')
      .filter(({ job }) => job.script !== undefined || reachesNx(String(job.run ?? ''), workspace))
      .map(({ label }) => label);
  });
}

function readPackage(dir: string): { name?: string; scripts?: Scripts } {
  return JSON.parse(readFileSync(nodePath.join(dir, 'package.json'), 'utf8')) as {
    name?: string;
    scripts?: Scripts;
  };
}

/** The root scripts plus those of every member `pnpm-workspace.yaml` globs. */
export function readWorkspace(): Workspace {
  const workspaceFile = readFileSync(nodePath.join(repoRoot, 'pnpm-workspace.yaml'), 'utf8');
  const parents = [...workspaceFile.matchAll(/^ {2}- ['"]?([\w.-]+)\/\*['"]?$/gm)];
  const members: Record<string, Scripts> = {};
  for (const [, parent = ''] of parents) {
    for (const entry of readdirSync(nodePath.join(repoRoot, parent))) {
      const dir = nodePath.join(repoRoot, parent, entry);
      if (!existsSync(nodePath.join(dir, 'package.json'))) continue;
      const { name = entry, scripts = {} } = readPackage(dir);
      members[name] = scripts;
    }
  }
  return { root: readPackage(repoRoot).scripts ?? {}, members };
}

export function readLefthookConfig(): LefthookConfig {
  const lefthook = nodePath.join(repoRoot, 'node_modules/.bin/lefthook');
  const json = execFileSync(lefthook, ['dump', '--format', 'json'], {
    cwd: repoRoot,
    encoding: 'utf8',
  });
  return JSON.parse(json) as LefthookConfig;
}

function main(): void {
  const offenders = findOffenders(readLefthookConfig(), readWorkspace());
  if (offenders.length > 0) {
    console.error(
      `✖ lefthook.yml: these hook commands reach Nx without \`env: NX_DAEMON: 'false'\`, so a ` +
        `daemon started in the hook can overwrite the git index (docs/pitfalls.md):\n` +
        offenders.map((label) => `  - ${label}`).join('\n'),
    );
    process.exitCode = 1;
    return;
  }
  console.log('✓ no git-hook command can start or use the Nx daemon');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
