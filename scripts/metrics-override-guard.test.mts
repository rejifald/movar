#!/usr/bin/env node
/**
 * Regression test for the `override-guard` job in
 * .github/workflows/metrics-gate.yml, which decides whether the
 * `accept-metrics-regression` label counts.
 *
 * The guard was once a `pull_request_target` workflow. GitHub blocks that event
 * in public repositories by default since 2026-12-02, so every run ended in
 * `startup_failure` and nothing checked who applied the label. This runs the
 * job's real script, cut out of the workflow, against a fake GitHub client, and
 * asserts that the gate takes the override only from the guard and that no
 * workflow uses the blocked event.
 *
 * Run: tsx scripts/metrics-override-guard.test.mts   (also `pnpm test:override-guard`)
 */
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import nodePath from 'node:path';
import { fileURLToPath } from 'node:url';

const LABEL = 'accept-metrics-regression';
const workflowsDir = nodePath.resolve(
  nodePath.dirname(fileURLToPath(import.meta.url)),
  '../.github/workflows',
);
const readWorkflow = (name: string) => readFileSync(nodePath.join(workflowsDir, name), 'utf8');
const metricsGate = readWorkflow('metrics-gate.yml');

interface Actor {
  login: string;
  type: string;
}
interface LabelEvent {
  event: string;
  label?: { name: string };
  actor: Actor | null;
}
interface Case {
  name: string;
  action: string;
  /** The label a `labeled` event added. */
  label?: string;
  sender: Actor;
  /** The PR's event history, oldest first; an Error makes the lookup fail. */
  history?: LabelEvent[] | Error;
  isTokenReadOnly?: boolean;
  expected: { isAccepted: boolean; isRejected: boolean; writes: string[] };
}

const owner: Actor = { login: 'rejifald', type: 'User' };
const stranger: Actor = { login: 'someone', type: 'User' };
const bot: Actor = { login: 'github-actions[bot]', type: 'Bot' };
const labeled = (actor: Actor | null, name = LABEL): LabelEvent => ({
  event: 'labeled',
  label: { name },
  actor,
});
const unlabeled = (actor: Actor): LabelEvent => ({ ...labeled(actor), event: 'unlabeled' });

const accepted = { isAccepted: true, isRejected: false, writes: [] };
const rejected = { isAccepted: false, isRejected: true, writes: ['removeLabel', 'createComment'] };

const cases: Case[] = [
  {
    name: 'accepts a maintainer adding the label',
    action: 'labeled',
    label: LABEL,
    sender: owner,
    expected: accepted,
  },
  {
    name: 'rejects a bot adding the label',
    action: 'labeled',
    label: LABEL,
    sender: bot,
    expected: rejected,
  },
  {
    name: 'rejects an allowlisted login whose account is a bot',
    action: 'labeled',
    label: LABEL,
    sender: { ...owner, type: 'Bot' },
    expected: rejected,
  },
  {
    name: 'rejects an account that is not on the allowlist',
    action: 'labeled',
    label: LABEL,
    sender: stranger,
    expected: rejected,
  },
  {
    name: 'keeps an accepted override across a push by someone else',
    action: 'synchronize',
    sender: stranger,
    history: [labeled(owner), { event: 'closed', actor: owner }],
    expected: accepted,
  },
  {
    name: "rejects a bot's label on a maintainer's push",
    action: 'synchronize',
    sender: owner,
    history: [labeled(owner), unlabeled(owner), labeled(bot)],
    expected: rejected,
  },
  {
    name: "rejects a bot's label when a maintainer adds another label",
    action: 'labeled',
    label: 'drain:review',
    sender: owner,
    history: [labeled(bot), labeled(owner, 'drain:review')],
    expected: rejected,
  },
  {
    name: 'rejects a label whose account was deleted',
    action: 'synchronize',
    sender: owner,
    history: [labeled(null)],
    expected: rejected,
  },
  {
    name: 'does not accept a label removed since the event',
    action: 'synchronize',
    sender: owner,
    history: [labeled(owner), unlabeled(owner)],
    expected: { isAccepted: false, isRejected: false, writes: [] },
  },
  {
    name: 'still rejects when a fork token cannot remove the label',
    action: 'labeled',
    label: LABEL,
    sender: stranger,
    isTokenReadOnly: true,
    expected: { isAccepted: false, isRejected: true, writes: [] },
  },
  {
    name: 'does not accept when the history lookup fails',
    action: 'synchronize',
    sender: owner,
    history: new Error('API down'),
    expected: { isAccepted: false, isRejected: true, writes: [] },
  },
];

/** The top-level job `name`, up to the next job. */
function jobBlock(name: string): string {
  const [, rest] = metricsGate.split(`\n  ${name}:\n`);
  assert.ok(rest, `metrics-gate.yml has no \`${name}\` job`);
  return rest.split(/\n {2}\S/)[0] ?? '';
}

/** Runs the guard's script the way actions/github-script does. */
async function runGuard(script: string, testCase: Case) {
  const outcome = { isAccepted: false, isRejected: false, writes: [] as string[] };
  const write = (name: string) => async () => {
    if (testCase.isTokenReadOnly) throw new Error('Resource not accessible by integration');
    outcome.writes.push(name);
  };
  const github = {
    paginate: async () => {
      if (testCase.history instanceof Error) throw testCase.history;
      return testCase.history ?? [];
    },
    rest: {
      issues: {
        listEvents: {},
        removeLabel: write('removeLabel'),
        createComment: write('createComment'),
      },
    },
  };
  const core = {
    info: String,
    warning: String,
    setFailed: () => {
      outcome.isRejected = true;
    },
    setOutput: (name: string, value: string) => {
      if (name === 'accepted') outcome.isAccepted = value === 'true';
    },
  };
  const context = {
    repo: { owner: 'rejifald', repo: 'movar' },
    payload: {
      action: testCase.action,
      label: testCase.label && { name: testCase.label },
      sender: testCase.sender,
      pull_request: { number: 1 },
    },
  };
  const AsyncFunction = Object.getPrototypeOf(runGuard).constructor;
  try {
    await new AsyncFunction('github', 'context', 'core', script)(github, context, core);
  } catch {
    // An uncaught error fails the step, as setFailed does.
    outcome.isRejected = true;
  }
  return outcome;
}

const guardJob = jobBlock('override-guard');
const script = guardJob.split('          script: |\n')[1];
assert.ok(script, 'the override-guard job has no inline script');

for (const testCase of cases) {
  assert.deepEqual(await runGuard(script, testCase), testCase.expected, testCase.name);
}

assert.doesNotMatch(guardJob, /actions\/checkout|\n\s+(- )?run:/, 'the guard runs no PR code');

const gateJob = jobBlock('metrics-gate');
assert.ok(
  gateJob.includes("HAS_ACCEPT_LABEL: ${{ needs.override-guard.outputs.accepted == 'true' }}"),
  'the gate must take the override from the guard, not from the label',
);
assert.ok(
  gateJob.includes('if: ${{ !cancelled() }}'),
  'the gate must run when the guard fails or is skipped: a skipped required check passes',
);

for (const name of readdirSync(workflowsDir).filter((file) => /\.ya?ml$/.test(file))) {
  assert.doesNotMatch(
    readWorkflow(name).replaceAll(/(^|\s)#.*$/gm, ''),
    /\bpull_request_target\b/,
    `${name}: GitHub blocks pull_request_target in public repositories, so it would never start`,
  );
}

console.log(`✓ override guard: ${cases.length} cases, and no workflow uses pull_request_target`);
