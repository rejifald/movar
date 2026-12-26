#!/usr/bin/env node
/**
 * Guard: a release run reports every store, and no skip reads as a publish.
 *
 * Two halves. The table itself (lib/release-outcomes.mjs), and release.yml's
 * wiring into it: a job or a skip path added without reporting it would leave
 * the table silent, which is how the docs came to record Edge publishes that
 * never happened.
 *
 * Run: node scripts/lib/release-outcomes.test.mjs  (also `pnpm test:release-outcomes`)
 */
import { readFileSync } from 'node:fs';
import nodePath from 'node:path';
import { fileURLToPath } from 'node:url';
import { SAFARI, STORES, storeOutcomes, renderSummary } from './release-outcomes.mjs';

const repoRoot = nodePath.resolve(nodePath.dirname(fileURLToPath(import.meta.url)), '..', '..');
let failed = 0;
const check = (label, value, detail = '') => {
  if (value) {
    console.log(`  ✓ ${label}`);
    return;
  }
  failed++;
  console.error(`  ✗ ${label}${detail ? `\n    ${detail}` : ''}`);
};

console.log('Release store outcomes: the table');

const ok = (outputs) => ({ result: 'success', outputs });
const submittedRows = (needs) =>
  storeOutcomes(needs)
    .filter((r) => r.outcome.startsWith('✅'))
    .map((r) => r.store);
const detailOf = (needs, store) => storeOutcomes(needs).find((r) => r.store === store).detail;

const allSubmitted = {
  ...Object.fromEntries(STORES.map((s) => [s.job, ok({ submitted: 'true' })])),
  'release-safari': ok({ uploaded: 'true', platforms: 'IOS,MAC_OS' }),
  'submit-safari': ok({
    results: JSON.stringify([
      { platform: 'IOS', submitted: true },
      { platform: 'MAC_OS', submitted: true },
    ]),
  }),
};
check('everything submitted reads as 5 of 5', submittedRows(allSubmitted).length === 5);

const edgeSkipped = {
  ...allSubmitted,
  'release-edge': ok({ submitted: 'false', skip_reason: 'Edge credentials missing' }),
};
check(
  'a green job that skipped is not submitted',
  !submittedRows(edgeSkipped).includes('Edge Add-ons'),
);
check(
  'the skip carries its reason',
  detailOf(edgeSkipped, 'Edge Add-ons') === 'Edge credentials missing',
);
check('the heading counts it out', renderSummary(edgeSkipped).includes('4 of 5 submitted'));

check(
  'a green job with no evidence is not submitted',
  submittedRows({ 'release-chrome': ok({}) }).length === 0,
);
check('jobs that never ran are not submitted', submittedRows({}).length === 0);

for (const result of ['failure', 'cancelled', 'skipped']) {
  const needs = Object.fromEntries(
    Object.entries(allSubmitted).map(([id, job]) => [id, { ...job, result }]),
  );
  check(`jobs ending "${result}" are not submitted`, submittedRows(needs).length === 0);
}

const iosOnly = {
  ...allSubmitted,
  'release-safari': ok({
    uploaded: 'true',
    platforms: 'IOS',
    macos_skip_reason: 'no installer cert',
  }),
};
check('a macOS drop is not submitted', !submittedRows(iosOnly).includes('App Store (macOS)'));
check('a macOS drop says why', detailOf(iosOnly, 'App Store (macOS)') === 'no installer cert');
check('iOS still reads submitted', submittedRows(iosOnly).includes('App Store (iOS)'));

for (const [label, submit] of [
  ['an upload whose submission failed', { result: 'failure' }],
  ['an upload that was never submitted', { result: 'skipped' }],
  [
    'a version left staged by a green submit-safari',
    ok({ results: JSON.stringify([{ platform: 'IOS', skipped: 'staged, awaiting resume' }]) }),
  ],
]) {
  check(
    `${label} is not submitted`,
    !submittedRows({ ...allSubmitted, 'submit-safari': submit }).includes('App Store (iOS)'),
  );
}

// One platform failing fails submit-safari, after it has recorded both results.
const partial = {
  ...allSubmitted,
  'submit-safari': {
    result: 'failure',
    outputs: {
      results: JSON.stringify([
        { platform: 'IOS', submitted: true },
        { platform: 'MAC_OS', error: '409' },
      ]),
    },
  },
};
const macRow = storeOutcomes(partial).find((r) => r.store === 'App Store (macOS)');
check(
  'a submitted platform reads submitted though the job failed',
  submittedRows(partial).includes('App Store (iOS)'),
);
check(
  'the failed platform reads failed, with its error',
  macRow.outcome.startsWith('❌') && macRow.detail.includes('409'),
);

console.log('Release store outcomes: release.yml wiring');

const workflow = readFileSync(nodePath.resolve(repoRoot, '.github/workflows/release.yml'), 'utf8');

/** Job id → body. `jobs:` is the last top-level key. */
const jobs = new Map();
let current;
for (const line of workflow.slice(workflow.indexOf('\njobs:\n') + 7).split('\n')) {
  const name = /^ {2}([\w-]+):\s*$/.exec(line)?.[1];
  if (name) jobs.set((current = name), []);
  else jobs.get(current)?.push(line);
}
const body = (id) => (jobs.get(id) ?? []).join('\n');

const NON_STORE_JOBS = new Set(['prepare', 'e2e', 'release-assets', 'release-summary']);
const reported = [...STORES.map((s) => s.job), SAFARI.upload, SAFARI.submit];
const needs = /^ {4}needs: \[([^\]]*)\]/m
  .exec(body('release-summary'))?.[1]
  .split(',')
  .map((n) => n.trim());

check(
  'release-summary runs even after a failure',
  /^ {4}if: always\(\)$/m.test(body('release-summary')),
);
check(
  'release-summary passes its needs to the table',
  body('release-summary').includes('NEEDS: ${{ toJSON(needs) }}'),
);

for (const id of jobs.keys()) {
  if (NON_STORE_JOBS.has(id)) continue;
  check(
    `${id} has a row in the table`,
    reported.includes(id),
    'add it to lib/release-outcomes.mjs',
  );
  check(`${id} is in release-summary's needs`, needs?.includes(id));
}
for (const id of reported) check(`${id} exists in release.yml`, jobs.has(id));

/** `name: ${{ steps.<step>.… }}` in a job's outputs, with that step declared. */
const wired = (id, output) => {
  const step = new RegExp(String.raw`^ {6}${output}: \$\{\{ steps\.([\w-]+)\.`, 'm').exec(
    body(id),
  )?.[1];
  return Boolean(step) && new RegExp(`^ {8}id: ${step}$|^ {6}- id: ${step}$`, 'm').test(body(id));
};
const OUTPUTS = {
  ...Object.fromEntries(STORES.map((s) => [s.job, ['submitted', 'skip_reason']])),
  [SAFARI.upload]: ['uploaded', 'platforms', 'skip_reason', 'macos_skip_reason'],
  [SAFARI.submit]: ['results'],
};
for (const [id, outputs] of Object.entries(OUTPUTS)) {
  for (const output of outputs) check(`${id} outputs ${output}`, wired(id, output));
}

// Every way a store job drops a submission has to leave a reason behind: the
// `skip=true` switch, or a warning that says something is skipped or partial.
for (const id of reported) {
  const lines = jobs.get(id) ?? [];
  lines.forEach((line, index) => {
    if (!/\bskip=true\b|::warning::.*(skip|only)/i.test(line)) return;
    const nearby = lines.slice(index, index + 4).join('\n');
    check(
      `${id}: "${line.trim().slice(0, 50)}…" records a reason`,
      /skip_reason=.+>> "\$GITHUB_OUTPUT"/.test(nearby),
      'write `skip_reason=…` (or `<what>_skip_reason=…`) to $GITHUB_OUTPUT and report it',
    );
  });
}

if (failed > 0) {
  console.error(`\n${failed} check(s) failed`);
  process.exit(1);
}
console.log('All release-outcome checks passed.');
