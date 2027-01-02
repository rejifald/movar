#!/usr/bin/env node
/**
 * GitHub Actions SHA-pin guard — run via `pnpm check:action-pins` (wired into
 * the CI `verify` job and `pnpm validate`).
 *
 * Every `uses:` across `.github/workflows/*.yml` must reference a third-party
 * action by a full 40-character commit SHA, not a mutable tag. A major-version
 * tag like `actions/checkout@v6` is a moving Git ref: whoever controls the
 * action's repo can retarget it to arbitrary code, and our release / regen /
 * override-guard jobs run with store-publishing and repo-write credentials in
 * scope. Pinning to a SHA makes each run execute exactly the reviewed bytes;
 * updates then arrive only as Renovate digest-bump PRs (renovate.json extends
 * `helpers:pinGitHubActionDigests`), each a reviewable diff.
 *
 * Allowed: a 40-hex SHA, optionally followed by a `# vX.Y.Z` comment, and
 * local-action / reusable-workflow refs that start with `./` (`ci.yml` and
 * `release.yml` both call `./.github/workflows/e2e.yml`, and `ci.yml` also
 * calls `./.github/workflows/safari-wrapper.yml`; there is no SHA to pin on a
 * ref that resolves inside this repo at this commit).
 *
 * Container images (`image:`, `container: <image>`) follow the same rule with a
 * `@sha256:` digest, and `scripts/e2e-baselines.sh` must run the image CI runs:
 * every workflow image from the same repository as its `PW_IMAGE` (today
 * `e2e.yml` and `deploy-marketing.yml`) must be that exact reference.
 *
 * `extractUsesPins`, `extractImagePins` and `findImageDrift` are exported so the guard's own test
 * can exercise them without spawning a process.
 */
import { readFileSync, readdirSync } from 'node:fs';
import nodePath from 'node:path';
import { fileURLToPath } from 'node:url';
import { unquoted, withoutComments } from './lib/workflow-jobs.mts';

const repoRoot = nodePath.resolve(nodePath.dirname(fileURLToPath(import.meta.url)), '..');
const workflowsDir = nodePath.resolve(repoRoot, '.github/workflows');

/** A reference that ends in a 40-char lowercase hex SHA. This is the ONLY shape
 *  an external `uses:` may take. */
const PINNED = /@[0-9a-f]{40}$/;

export interface UsesPin {
  /** The full `uses:` value (everything after `uses:`), trimmed. */
  value: string;
  /** 1-based line number within the source. */
  line: number;
  /** True when the value is acceptably pinned (SHA, or a local `./` ref). */
  pinned: boolean;
}

/** Every value one line of YAML gives `key`, without its quotes; none when the
 *  line has no such key. Reads the spellings YAML allows for the same pair:
 *  `key: v`, `"key": v`, `key : v`, `{ key: v, … }` and `{"key":"v"}`, as often as
 *  a line has it. A comment never counts as part of a value, whatever it ends in. */
function valuesOf(key: string, line: string): string[] {
  // Only a quoted key lets the value follow the colon without white space.
  const pair = new RegExp(
    String.raw`(?<=^|[\s{[,])(?:(['"])${key}\1\s*:|${key}\s*:(?=\s|$))\s*("[^"]*"|'[^']*'|[^,}\]]*)`,
    'g',
  );
  return Array.from(withoutComments(line).matchAll(pair), (match) => unquoted(match[2] ?? ''));
}

/** Pull every `uses:` value out of one workflow's YAML source and classify each
 *  as pinned or not. Pure string work — no YAML parser dependency. A `uses:` with
 *  its value on another line reads as empty, so as not pinned. */
export function extractUsesPins(source: string): UsesPin[] {
  return source.split('\n').flatMap((line, index) =>
    valuesOf('uses', line).map((value) => {
      // Local actions and reusable workflows referenced by path are exempt — they
      // live in this repo and aren't a mutable upstream tag.
      const isLocal = value.startsWith('./') || value.startsWith('.\\');
      return { value, line: index + 1, pinned: isLocal || PINNED.test(value) };
    }),
  );
}

/** An image reference that ends in a 64-hex digest. */
const PINNED_IMAGE = /@sha256:[0-9a-f]{64}$/;

/** The scalar on the line below a key that has nothing after it; empty when what
 *  follows is a mapping, or is not under the key at all. */
function scalarBelow(lines: string[], index: number): string {
  const next = lines
    .slice(index + 1)
    .map((line) => withoutComments(line))
    .find((line) => line.trim() !== '');
  if (next === undefined || next.search(/\S/) <= (lines[index] ?? '').search(/\S/)) return '';
  const isMapping = /^\s*(?:\{|(['"])[\w.-]+\1\s*:|[\w.-]+\s*:(?:\s|$))/.test(next);
  return isMapping ? '' : unquoted(next);
}

/** Pull every container image out of one workflow's YAML source: a job's
 *  `container: <image>`, and `image:` under `container:` or a service. */
export function extractImagePins(source: string): UsesPin[] {
  const lines = source.split('\n');
  return lines.flatMap((line, index) => {
    // `container:` with a mapping names no image itself; its `image:` does.
    const containers = valuesOf('container', line).filter((value) => !value.startsWith('{'));
    return [...valuesOf('image', line), ...containers]
      .map((value) => value || scalarBelow(lines, index))
      .filter(Boolean)
      .map((value) => ({ value, line: index + 1, pinned: PINNED_IMAGE.test(value) }));
  });
}

export interface WorkflowImage {
  /** Workflow file name. */
  file: string;
  /** 1-based line number within the file. */
  line: number;
  /** The full image reference. */
  value: string;
}

/** An image reference without its tag and digest. A registry port stays: only a
 *  `:` after the last `/` starts a tag. */
function imageRepository(reference: string): string {
  return reference.replace(/@.*$/, '').replace(/:[^/:]*$/, '');
}

/** The workflow images that share `expected`'s repository but are not the same
 *  reference: each one runs something other than what the baselines script runs. */
export function findImageDrift(expected: string, images: WorkflowImage[]): WorkflowImage[] {
  const repository = imageRepository(expected);
  return images.filter(({ value }) => value !== expected && imageRepository(value) === repository);
}

// When imported (by the test), don't scan the tree or exit.
const isMain = process.argv[1] === fileURLToPath(import.meta.url);
if (isMain) {
  const failures: string[] = [];
  const images: WorkflowImage[] = [];
  let total = 0;
  for (const file of readdirSync(workflowsDir).filter(
    (f) => f.endsWith('.yml') || f.endsWith('.yaml'),
  )) {
    const source = readFileSync(nodePath.join(workflowsDir, file), 'utf8');
    for (const pin of extractImagePins(source)) {
      images.push({ file, line: pin.line, value: pin.value });
      if (!pin.pinned) {
        failures.push(
          `${file}:${pin.line}: image "${pin.value}" is not pinned — write it as ` +
            `\`<image>:<tag>@sha256:<digest>\`.`,
        );
      }
    }
    for (const pin of extractUsesPins(source)) {
      total += 1;
      if (!pin.pinned) {
        failures.push(
          `${file}:${pin.line}: "${pin.value}" is not pinned to a 40-char commit SHA — ` +
            `resolve the SHA the tag points to (\`gh api repos/<owner>/<repo>/git/ref/tags/<tag>\`) ` +
            `and pin as \`owner/repo@<sha> # <tag>\`.`,
        );
      }
    }
  }

  const baselines = readFileSync(nodePath.join(repoRoot, 'scripts/e2e-baselines.sh'), 'utf8');
  const baselineImage = /^readonly PW_IMAGE="([^"]+)"$/m.exec(baselines)?.[1];
  if (baselineImage === undefined || !images.some(({ value }) => value === baselineImage)) {
    failures.push(
      `scripts/e2e-baselines.sh: PW_IMAGE (${String(baselineImage)}) is not an image any workflow ` +
        `runs — copy the \`image:\` line of e2e.yml, digest included.`,
    );
  }
  if (baselineImage !== undefined) {
    for (const { file, line, value } of findImageDrift(baselineImage, images)) {
      failures.push(
        `${file}:${line}: image "${value}" differs from PW_IMAGE (${baselineImage}) in ` +
          `scripts/e2e-baselines.sh — the workflows and the baselines script must run the same image.`,
      );
    }
  }

  if (failures.length > 0) {
    console.error(`✗ action-pin guard FAILED:\n  - ${failures.join('\n  - ')}`);
    process.exit(1);
  }
  console.log(
    `✓ all ${total} \`uses:\` references across .github/workflows are SHA-pinned, ${images.length} image(s) by digest.`,
  );
}
