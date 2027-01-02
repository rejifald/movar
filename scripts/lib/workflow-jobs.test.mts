#!/usr/bin/env node
/**
 * Self-test for the workflow reader the release-governance guard is built on.
 *
 * Run: tsx scripts/lib/workflow-jobs.test.mts   (also `pnpm test:workflow-jobs`)
 */
import assert from 'node:assert/strict';
import {
  jobBody,
  jobCanWrite,
  jobConditions,
  jobEnvironment,
  jobNames,
  jobNeeds,
  runsDependencies,
  withoutComments,
  workflowHeader,
} from './workflow-jobs.mts';

const workflow = `on: push
jobs:
  build: # first
    runs-on: ubuntu-latest
    steps:
      - run: echo environment
  # a comment between jobs
  ship:
    needs: [build]
    environment: production # the gate
    steps:
      - run: echo done
`;
assert.deepEqual(jobNames(workflow), ['build', 'ship']);
assert.equal(jobBody(workflow, 'missing'), null);
assert.match(jobBody(workflow, 'build') ?? '', /echo environment/);
assert.doesNotMatch(jobBody(workflow, 'build') ?? '', /production/);
assert.equal(withoutComments('run: a # npx b'), 'run: a');

assert.equal(withoutComments('name: "step #1" # why'), 'name: "step #1"');

// A job is a job however its key is spelled.
for (const header of ['"rogue":', "'rogue':", 'rogue :', 'rogue: # why']) {
  const spelled = `jobs:\n  ${header}\n    runs-on: a\n`;
  assert.deepEqual(jobNames(spelled), ['rogue'], header);
  assert.match(jobBody(spelled, 'rogue') ?? '', /runs-on: a/, header);
}
const inlineJobs = 'jobs:\n  rogue: { runs-on: a } # why\n  next:\n    runs-on: b\n';
assert.deepEqual(jobNames(inlineJobs), ['rogue', 'next']);
assert.equal(jobBody(inlineJobs, 'rogue'), '{ runs-on: a }');
assert.deepEqual(jobNames('"jobs": # why\n  build:\n'), ['build']);
assert.equal(workflowHeader('on: push\n"jobs":\n  build:\n'), 'on: push');
assert.equal(jobEnvironment('    "environment" : production'), 'production');

const installs = [
  '    - run: pnpm build',
  '    - run: "pnpm install"',
  '{ steps: [{run: npm ci}] }',
  '    - uses: "./.github/actions/setup"',
  '    - {"uses":"./.github/actions/setup"}',
  '{ steps: [{name: "step #1", run: npm install}] }',
];
for (const body of installs) assert.equal(runsDependencies(withoutComments(body)), true, body);
assert.equal(runsDependencies('    uses: "./.github/workflows/e2e.yml"'), false);
assert.equal(runsDependencies('    - run: echo "did it run \'pnpm pack\'?"'), false);
assert.equal(
  runsDependencies('    - run: npm ci --ignore-scripts --prefix .github/tools/a'),
  false,
);

const writes: [header: string, body: string, expected: boolean][] = [
  ['', '    permissions:\n      contents: write', true],
  ['', '    "permissions": write-all', true],
  ['', '{ permissions: { contents: write } }', true],
  ['permissions: write-all', '{ runs-on: a }', true],
  ['permissions: write-all', '    permissions:\n      contents: read', false],
  ['', '    runs-on: a', false],
];
for (const [header, body, expected] of writes) {
  assert.equal(jobCanWrite(header, body), expected, body);
}

// Another environment has other reviewers, or none: the name is what counts.
const environments: [body: string, expected: string | undefined][] = [
  ['    environment: production', 'production'],
  ["    environment: 'production' # gate", 'production'],
  ['    environment:\n      name: production\n      url: https://a.test', 'production'],
  ['    environment: preview', 'preview'],
  ['    environment: ${{ inputs.where }}', '${{ inputs.where }}'],
  ['    # environment: production\n    runs-on: a', undefined],
  ['    steps:\n      - environment: production', undefined],
];
for (const [body, expected] of environments) assert.equal(jobEnvironment(body), expected, body);

const needs: [body: string, expected: string[]][] = [
  ['    needs: upload', ['upload']],
  ['    needs: [build, "upload"]', ['build', 'upload']],
  ['    needs:\n      - build\n      - upload\n    runs-on: a', ['build', 'upload']],
  ['    needs:\n    - build\n    - upload\n    runs-on: a', ['build', 'upload']],
  ['    needs: [build]\n    # needs: upload\n    name: after upload', ['build']],
  ['    runs-on: a', []],
];
for (const [body, expected] of needs) assert.deepEqual(jobNeeds(body), expected, body);

const conditions: [body: string, expected: string[]][] = [
  ["    if: needs.a.outputs.up == 'true'", ["needs.a.outputs.up == 'true'"]],
  ["    if: ${{ a == 'b' && c }}", ["a == 'b'", 'c']],
  ['    if: >-\n      a &&\n      b\n    runs-on: x', ['a', 'b']],
  ['    if: a || b', ['a || b']],
  ['    # if: a\n    steps:\n      - if: a', []],
];
for (const [body, expected] of conditions) assert.deepEqual(jobConditions(body), expected, body);

console.log('✓ workflow-jobs self-test passed');
