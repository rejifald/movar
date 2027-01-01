#!/usr/bin/env node
/**
 * Self-test for the workflow reader the release-governance guard is built on.
 *
 * Run: tsx scripts/lib/workflow-jobs.test.mts   (also `pnpm test:workflow-jobs`)
 */
import assert from 'node:assert/strict';
import {
  jobBody,
  jobConditions,
  jobEnvironment,
  jobNames,
  jobNeeds,
  withoutComments,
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
