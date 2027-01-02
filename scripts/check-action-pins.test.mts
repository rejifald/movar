#!/usr/bin/env node
/**
 * Unit test for the action-pin guard's classification (issue #112).
 *
 * The repo has no vitest project that globs the root `scripts/` dir, so this is
 * a tiny self-contained assertion runner (same pattern as
 * scripts/edge-poll-gate.test.sh). It exercises `extractUsesPins` directly —
 * the pure classifier the guard is built on — asserting it REJECTS a tag-pinned
 * `uses:` and ACCEPTS a SHA-pinned one (and the other edge cases).
 *
 * Run: tsx scripts/check-action-pins.test.mts   (also `pnpm test:action-pins`)
 */
import { extractImagePins, extractUsesPins, findImageDrift } from './check-action-pins.mts';

const SHA = 'df4cb1c069e1874edd31b4311f1884172cec0e10';

interface Case {
  label: string;
  yaml: string;
  expectPinned: boolean;
}

const cases: Case[] = [
  {
    label: 'tag-pinned uses: is REJECTED',
    yaml: '      - uses: actions/checkout@v6',
    expectPinned: false,
  },
  {
    label: 'SHA-pinned uses: (with # comment) is ACCEPTED',
    yaml: `      - uses: actions/checkout@${SHA} # v6.0.3`,
    expectPinned: true,
  },
  {
    label: 'SHA-pinned uses: (no comment) is ACCEPTED',
    yaml: `      - uses: actions/setup-node@${SHA}`,
    expectPinned: true,
  },
  {
    label: 'short-sha uses: is REJECTED',
    yaml: '      - uses: actions/checkout@df4cb1c',
    expectPinned: false,
  },
  {
    label: 'branch-ref uses: is REJECTED',
    yaml: '      - uses: actions/checkout@main',
    expectPinned: false,
  },
  {
    label: 'local ./ ref is ACCEPTED (exempt)',
    yaml: '      - uses: ./.github/actions/local-thing',
    expectPinned: true,
  },
  {
    label: 'step-level (deeper indent) uses: is still classified',
    yaml: `        uses: cloudflare/wrangler-action@${SHA} # v4.0.0`,
    expectPinned: true,
  },
  {
    label: 'a tag whose comment ends in a SHA is REJECTED',
    yaml: `      - uses: actions/checkout@v6 # was actions/checkout@${SHA}`,
    expectPinned: false,
  },
  {
    label: 'quoted tag is REJECTED',
    yaml: "      - uses: 'actions/checkout@v6'",
    expectPinned: false,
  },
  {
    label: 'quoted SHA (with # comment) is ACCEPTED',
    yaml: `      - uses: "actions/checkout@${SHA}" # v6.0.3`,
    expectPinned: true,
  },
  {
    label: 'tag under a quoted key is REJECTED',
    yaml: '      - "uses": actions/checkout@v6',
    expectPinned: false,
  },
  {
    label: 'tag with a space before the colon is REJECTED',
    yaml: '      - uses : actions/checkout@v6',
    expectPinned: false,
  },
  {
    label: 'tag in a flow mapping is REJECTED',
    yaml: `      - { uses: actions/checkout@v6, name: "x@${SHA}" }`,
    expectPinned: false,
  },
  {
    label: 'SHA in a flow mapping is ACCEPTED',
    yaml: `      - { name: checkout, uses: actions/checkout@${SHA} }`,
    expectPinned: true,
  },
  {
    label: 'tag in a JSON-style flow mapping is REJECTED',
    yaml: '      - {"uses":"actions/checkout@v6"}',
    expectPinned: false,
  },
  {
    label: 'tag after a quoted # is REJECTED',
    yaml: '      - { name: "step #1", uses: actions/checkout@v6 }',
    expectPinned: false,
  },
  {
    label: 'tag in a flow sequence is REJECTED',
    yaml: '    steps: [uses: actions/checkout@v6]',
    expectPinned: false,
  },
  {
    label: 'value on the next line is REJECTED',
    yaml: '      - uses: >-',
    expectPinned: false,
  },
];

let failed = 0;
console.log('==> action-pin classifier unit test (issue #112)');
for (const { label, yaml, expectPinned } of cases) {
  const pins = extractUsesPins(yaml);
  const [pin] = pins;
  if (pins.length !== 1 || !pin) {
    console.error(`  ✗ ${label} — expected exactly 1 uses: parsed, got ${pins.length}`);
    failed += 1;
    continue;
  }
  const got = pin.pinned;
  if (got === expectPinned) {
    console.log(`  ✓ ${label}`);
  } else {
    console.error(`  ✗ ${label} — expected pinned=${expectPinned}, got ${got}`);
    failed += 1;
  }
}

// A non-uses line must not be picked up.
if (extractUsesPins('      - run: pnpm install').length > 0) {
  console.error('  ✗ a `run:` line must not be parsed as a uses: pin');
  failed += 1;
} else {
  console.log('  ✓ non-uses lines are ignored');
}

// Every `uses:` on a line counts, not only the first.
const twoOnALine = extractUsesPins(`    steps: [{uses: a/b@${SHA}}, {uses: c/d@v1}]`)
  .map((pin) => pin.pinned)
  .join(',');
if (twoOnALine === 'true,false') {
  console.log('  ✓ a second uses: on a line is classified');
} else {
  console.error(`  ✗ two uses: on a line — expected [true,false], got [${twoOnALine}]`);
  failed += 1;
}

// Container images: pinned means a digest, whichever way the image is written.
const DIGEST = `sha256:${'a'.repeat(64)}`;
const images: [label: string, yaml: string, expected: boolean[]][] = [
  ['image: with a digest', `      image: example.test/browser:v1@${DIGEST}`, [true]],
  ['quoted image: with a digest', `      image: "example.test/browser@${DIGEST}" # v1`, [true]],
  ['image: with only a tag', '      image: example.test/browser:v1', [false]],
  ['container: shorthand with only a tag', '    container: example.test/browser:v1', [false]],
  ['container: as a mapping has no image itself', '    container:', []],
  ['a tag whose comment ends in a digest', `      image: a.test/b:v1 # @${DIGEST}`, [false]],
  ['a tag in a flow mapping', '    container: { image: a.test/b:v1 }', [false]],
  ['a tag in a JSON-style mapping', '    "container":{"image":"a.test/b:v1"}', [false]],
  [
    'image: and container: on one line',
    `    x: {image: a.test/b@${DIGEST}, y: {container: a.test/b:v1}}`,
    [true, false],
  ],
  ['a tag on the line below image:', '      image:\n        a.test/b:v1', [false]],
  ['a tag on the line below container:', '    container:\n      a.test/b:v1', [false]],
  [
    'a mapping below container: is read once',
    `    container:\n      image: a.test/b@${DIGEST}`,
    [true],
  ],
];
for (const [label, yaml, expected] of images) {
  const got = extractImagePins(yaml).map((pin) => pin.pinned);
  if (got.join(',') === expected.join(',')) {
    console.log(`  ✓ ${label}`);
  } else {
    console.error(`  ✗ ${label} — expected [${expected.join(',')}], got [${got.join(',')}]`);
    failed += 1;
  }
}

// Parity with the baselines script: every workflow image of its repository must equal it.
const BASELINE = `example.test/browser:v1@${DIGEST}`;
const DRIFTED = `example.test/browser:v2@sha256:${'b'.repeat(64)}`;
const OTHER = `example.test/database:v2@${DIGEST}`;
const parity: [label: string, e2e: string, deploy: string, expected: string[]][] = [
  ['all images equal passes', BASELINE, BASELINE, []],
  ['only e2e.yml differs fails', DRIFTED, BASELINE, ['e2e.yml:10']],
  ['only deploy-marketing.yml differs fails', BASELINE, DRIFTED, ['deploy-marketing.yml:20']],
  ['another repository is not compared', BASELINE, OTHER, []],
];
for (const [label, e2e, deploy, expected] of parity) {
  const got = findImageDrift(BASELINE, [
    { file: 'e2e.yml', line: 10, value: e2e },
    { file: 'deploy-marketing.yml', line: 20, value: deploy },
  ]).map(({ file, line }) => `${file}:${line}`);
  if (got.join(',') === expected.join(',')) {
    console.log(`  ✓ ${label}`);
  } else {
    console.error(`  ✗ ${label} — expected [${expected.join(',')}], got [${got.join(',')}]`);
    failed += 1;
  }
}

if (failed > 0) {
  console.error(`✗ action-pin classifier test FAILED (${failed} case(s))`);
  process.exit(1);
}
console.log('✓ action-pin classifier test passed');
