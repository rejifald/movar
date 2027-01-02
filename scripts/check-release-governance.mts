#!/usr/bin/env node
/**
 * Release-governance guard — run via `pnpm check:release-governance` (wired into
 * the CI `verify` job and `pnpm validate`).
 *
 * Asserts two invariants that code-as-config could otherwise drift on silently
 * (this only checks the committed files; `pnpm repo:settings check` compares them
 * with GitHub, see docs/metrics-gate.md and docs/release-credentials.md):
 *
 *   1. METRICS-GATE BYPASS PARITY. `.github/rulesets/main-metrics-gate.json`
 *      `bypass_actors` must be empty AND `docs/metrics-gate.md` must document the
 *      same `bypass_actors: []` posture. If a future edit re-adds an admin
 *      bypass to the JSON without updating the doc (or vice versa), this fails —
 *      the two must agree so the documented "even the owner goes through the
 *      gate" promise can't quietly become false.
 *
 *   2. STORE-JOB ENVIRONMENT GATE. Every store-submission job in
 *      `.github/workflows/release.yml` (release-firefox / -chrome / -edge /
 *      -safari) must declare an `environment:` so a published Release pauses for
 *      manual approval before any store sees the upload. The `prepare` job must
 *      NOT be gated (it has to run unattended for dry-runs).
 *
 *   3. EVERY JOB IS CLASSIFIED, AND THE ONE EXCEPTION STAYS NARROW. The list in
 *      (2) was hardcoded, so a newly added job that reaches a store simply was
 *      not looked at — the guard went blind exactly when it mattered. Now every
 *      job in release.yml must be classified here, and an unknown one fails.
 *
 *      `submit-safari` is the single deliberate exception: it submits the Safari
 *      build for review from an environment that asks for NO approval, because
 *      re-gating it would let an approved release stall before finishing (the
 *      failure that stranded v1.7.0 and v1.9.0 at Apple). That is only safe
 *      because the job cannot run
 *      on its own — it is downstream of the approved `release-safari` upload and
 *      gated on that upload having happened. So the exception is checked, not
 *      merely allowed: lose the `needs:` or the `uploaded` condition and this
 *      fails.
 *
 *   4. NO JOB BOTH INSTALLS DEPENDENCIES AND HOLDS A KEY, in any workflow. An
 *      install runs, and a build executes, every npm dependency; such a job may
 *      not read a secret or write to the repository. Build there, hand the result
 *      over as an artifact. A tool the other job needs has a lockfile of its own
 *      (`.github/tools/README.md`), and `npx <tool>` is refused everywhere.
 *
 *   5. EVERY SECRET IS READ INSIDE A PROTECTED ENVIRONMENT, in any workflow. A
 *      repository secret is readable by a workflow on any branch, so each job that
 *      reads a secret declares an environment from `.github/settings/environments.json`
 *      that needs an approval or accepts only the branches and tags listed there.
 *      `GITHUB_TOKEN` is not a stored secret. Where a value is stored is not in any
 *      file, so this cannot see a copy left at the repository level.
 *
 * String/JSON-based on purpose: the repo has no YAML parser dependency, and the
 * existing repo guards (check-readme-parity, check-suppressions) are the same
 * shape — read the file, scan it, fail with a clear message.
 */
import { readFileSync, readdirSync } from 'node:fs';
import nodePath from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = nodePath.resolve(nodePath.dirname(fileURLToPath(import.meta.url)), '..');

const rulesetPath = nodePath.resolve(repoRoot, '.github/rulesets/main-metrics-gate.json');
const metricsDocPath = nodePath.resolve(repoRoot, 'docs/metrics-gate.md');
const releaseWorkflowPath = nodePath.resolve(repoRoot, '.github/workflows/release.yml');

/** Store-submission jobs that must each gate on an environment. */
const STORE_JOBS = ['release-firefox', 'release-chrome', 'release-edge', 'release-safari'] as const;
/** The build/validate job that must stay OUTSIDE the environment so dry-runs run unattended. */
const UNGATED_JOB = 'prepare';
/** Build/validate jobs that legitimately carry no environment — neither reaches a store. */
const BUILD_JOBS = [UNGATED_JOB, 'e2e'] as const;
/** Writes to the GitHub Release, which is already public by then; reaches no store. */
const ASSETS_JOB = 'release-assets';
/** Reads the store jobs' outcomes for the run summary; reaches no store. */
const REPORT_JOB = 'release-summary';
/**
 * The one job that reaches a store WITHOUT its own approval, and what has
 * to stay true for that to be safe. See invariant 3 in the header.
 */
const DOWNSTREAM_JOB = {
  name: 'submit-safari',
  /** Holds the key it submits with, and asks for no approval. */
  environment: 'store-unattended',
  /** The approved job whose output it must be chained to. */
  needs: 'release-safari',
  /** The condition proving that approved job actually uploaded something. */
  guard: "needs.release-safari.outputs.uploaded == 'true'",
} as const;

const failures: string[] = [];

// --- 1. metrics-gate bypass parity -------------------------------------------
interface Ruleset {
  bypass_actors?: unknown[];
}
let ruleset: Ruleset;
try {
  ruleset = JSON.parse(readFileSync(rulesetPath, 'utf8')) as Ruleset;
} catch (error) {
  throw new Error(`[release-governance] could not read ${rulesetPath}: ${String(error)}`);
}
const bypassActors = ruleset.bypass_actors ?? [];
const jsonSaysEmpty = Array.isArray(bypassActors) && bypassActors.length === 0;

const metricsDoc = readFileSync(metricsDocPath, 'utf8');
// The doc states the posture as the literal token `bypass_actors: []`.
const docSaysEmpty = /`?bypass_actors:\s*\[\]`?/.test(metricsDoc);

if (!jsonSaysEmpty) {
  failures.push(
    `main-metrics-gate.json declares ${bypassActors.length} bypass actor(s); the documented ` +
      `posture (docs/metrics-gate.md) is \`bypass_actors: []\` — an admin/role bypass lets a ` +
      `merge skip every required check. Empty bypass_actors, or update the doc to describe the ` +
      `bypass honestly so the JSON and the doc agree.`,
  );
}
if (jsonSaysEmpty && !docSaysEmpty) {
  failures.push(
    `main-metrics-gate.json has \`bypass_actors: []\` but docs/metrics-gate.md no longer documents ` +
      `that posture — keep the doc's bypass statement in sync with the ruleset.`,
  );
}

// --- 2. store jobs declare an environment ------------------------------------
const workflow = readFileSync(releaseWorkflowPath, 'utf8');

/** The job a line is the header of: `  build:`, a trailing comment allowed. */
function jobHeader(line: string): string | undefined {
  return /^ {2}([A-Za-z0-9_-]+):\s*(?:#.*)?$/.exec(line)?.[1];
}

/** Extract the YAML block (job body) for `jobName` from the `jobs:` map: every
 *  line after `  <jobName>:` up to (but not including) the next two-space-indented
 *  `  <key>:` sibling. */
function jobBody(source: string, jobName: string): string | null {
  const lines = source.split('\n');
  const headerIndex = lines.findIndex((line) => jobHeader(line) === jobName);
  if (headerIndex === -1) return null;
  const body: string[] = [];
  for (let i = headerIndex + 1; i < lines.length; i += 1) {
    const line = lines[i] ?? '';
    // A sibling job header is a non-comment line indented exactly two spaces.
    if (/^ {2}\S/.test(line) && !line.trimStart().startsWith('#')) break;
    body.push(line);
  }
  return body.join('\n');
}

/** True if the job body declares a job-level `environment:` (four-space indent,
 *  i.e. a direct child of the job — not a deeper nested key). */
function declaresEnvironment(body: string): boolean {
  return /^ {4}environment:\s*\S/m.test(body);
}

/** The environment a job names, or undefined. Only the inline form is read; the
 *  mapping form gives a name no file has, so it fails below instead of passing. */
function environmentOf(body: string): string | undefined {
  return /^ {4}environment:\s*(\S+)/m.exec(body)?.[1];
}

interface Environment {
  reviewers?: unknown[];
  wait_timer?: number;
  deployment_branch_policy?: { custom_branch_policies?: boolean } | null;
  deployment_branch_policies?: unknown[];
}
const environments = JSON.parse(
  readFileSync(nodePath.resolve(repoRoot, '.github/settings/environments.json'), 'utf8'),
) as Record<string, Environment | undefined>;

const needsApproval = (environment: Environment | undefined): boolean =>
  (environment?.reviewers?.length ?? 0) > 0;

/** Keeps a secret from a run nobody chose: an approval, or a list of the refs it accepts. */
const isProtected = (environment: Environment | undefined): boolean =>
  needsApproval(environment) ||
  (environment?.deployment_branch_policy?.custom_branch_policies === true &&
    (environment.deployment_branch_policies?.length ?? 0) > 0);

for (const job of STORE_JOBS) {
  const body = jobBody(workflow, job);
  if (body === null) {
    failures.push(`release.yml: store job "${job}" not found — did it get renamed?`);
    continue;
  }
  if (!declaresEnvironment(body)) {
    failures.push(
      `release.yml: store job "${job}" is missing a job-level \`environment:\` — add ` +
        `\`environment: production\` so a published Release pauses for manual approval before ` +
        `submitting to the store.`,
    );
  }
}

// --- 3. every job classified; the ungated store job stays chained -----------
/** Every job name in release.yml, in file order. `jobs:` is the last top-level
 *  key, so two-space-indented keys after it are job headers. */
function jobNames(source: string): string[] {
  const lines = source.split('\n');
  const start = lines.indexOf('jobs:');
  if (start === -1) return [];
  const names: string[] = [];
  for (const line of lines.slice(start + 1)) {
    const name = jobHeader(line);
    if (name) names.push(name);
  }
  return names;
}

const classified = new Set<string>([
  ...STORE_JOBS,
  ...BUILD_JOBS,
  ASSETS_JOB,
  REPORT_JOB,
  DOWNSTREAM_JOB.name,
]);
for (const job of jobNames(workflow)) {
  if (classified.has(job)) continue;
  failures.push(
    `release.yml: job "${job}" is not classified in check-release-governance.mts. Add it to ` +
      `STORE_JOBS if it submits to a store (it then needs \`environment: production\`), or to ` +
      `BUILD_JOBS if it only builds/validates. An unclassified job is one this guard cannot ` +
      `see, which is how an ungated upload would ship.`,
  );
}

const downstreamBody = jobBody(workflow, DOWNSTREAM_JOB.name);
if (downstreamBody === null) {
  failures.push(
    `release.yml: "${DOWNSTREAM_JOB.name}" not found — if Safari submission moved or was renamed, ` +
      `update DOWNSTREAM_JOB here so its exception keeps being checked.`,
  );
} else {
  // It must NOT wait for a person: a second approval is what would leave an approved
  // release uploaded-but-unsubmitted, which is the whole reason this job exists.
  const unattended = environments[DOWNSTREAM_JOB.environment];
  if (
    environmentOf(downstreamBody) !== DOWNSTREAM_JOB.environment ||
    needsApproval(unattended) ||
    (unattended?.wait_timer ?? 0) > 0
  ) {
    failures.push(
      `release.yml: "${DOWNSTREAM_JOB.name}" must run in \`${DOWNSTREAM_JOB.environment}\`, and that ` +
        `environment must have no reviewer and no wait timer — the approval on ` +
        `"${DOWNSTREAM_JOB.needs}" already authorised shipping Safari, and a second gate here ` +
        `would park an unattended release after the build is already at Apple. That is precisely ` +
        `how v1.7.0 and v1.9.0 were stranded.`,
    );
  }
  // …and it must stay chained to the approved upload, which is what makes the
  // missing gate safe.
  if (!downstreamBody.includes(DOWNSTREAM_JOB.needs)) {
    failures.push(
      `release.yml: "${DOWNSTREAM_JOB.name}" no longer declares \`needs: ${DOWNSTREAM_JOB.needs}\`. ` +
        `Without it the job is an unapproved store submission that can run on its own.`,
    );
  }
  if (!downstreamBody.includes(DOWNSTREAM_JOB.guard)) {
    failures.push(
      `release.yml: "${DOWNSTREAM_JOB.name}" no longer gates on ` +
        `\`${DOWNSTREAM_JOB.guard}\` — it could then submit when the approved upload was skipped ` +
        `(absent Apple secrets) or failed.`,
    );
  }
}

// --- 4. no job both installs dependencies and holds a key --------------------
const workflowsDir = nodePath.resolve(repoRoot, '.github/workflows');
/** Source without comments, so prose about a command is not the command. */
const code = (source: string): string => source.replaceAll(/(?:^|\s)#.*$/gm, '');

/** Every `permissions:` value directly under `indent`, inline or as a block. */
function permissionsAt(source: string, indent: string): string[] {
  const block = new RegExp(String.raw`^${indent}permissions:.*(?:\n${indent} +.*)*`, 'gm');
  return source.match(block) ?? [];
}

/** Runs npm dependencies: any pnpm use (it installs on its own when it has to), an
 *  npm or yarn install, or a local action, whose steps this guard does not read.
 *  A locked tool from `.github/tools` is the exception. */
function runsDependencies(body: string): boolean {
  const steps = body.replaceAll(/npm ci --ignore-scripts --prefix \.github\/tools\/\S+/g, '');
  return (
    /(?:^|\s)pnpm(?:\/action-setup@|\s)/m.test(steps) ||
    /(?:^|\s)(?:npm|yarn|bun)\s(?:.*\s)?(?:install|i|ci|add)(?:\s|$)/m.test(steps) ||
    /uses:\s+\.\/(?!\.github\/workflows\/)/.test(steps)
  );
}

/** Any use of the `secrets` context except the run's own token, `secrets: inherit` included. */
const readsSecret = (source: string): boolean =>
  /\bsecrets\b/.test(source.replaceAll(/\bsecrets\.GITHUB_TOKEN\b/g, ''));

for (const file of readdirSync(workflowsDir).filter((name) => /\.ya?ml$/.test(name))) {
  const source = code(readFileSync(nodePath.resolve(workflowsDir, file), 'utf8'));
  // Everything above `jobs:`: the permissions and the environment a job inherits.
  const header = source.slice(0, source.indexOf('\njobs:') + 1);
  if (readsSecret(header)) {
    failures.push(
      `${file}: reads a secret above \`jobs:\`, where every job inherits it and no environment ` +
        `applies. Read it in the step that needs it.`,
    );
  }
  for (const job of jobNames(source)) {
    const body = jobBody(source, job) ?? '';
    const environment = environmentOf(body);
    if (readsSecret(body) && !isProtected(environment ? environments[environment] : undefined)) {
      failures.push(
        `${file}: job "${job}" reads a secret ${environment ? `in the environment "${environment}"` : 'outside any environment'}, ` +
          `so a workflow on any branch could read it too. Give the job an environment from ` +
          `.github/settings/environments.json that needs an approval or lists the branches and ` +
          `tags it accepts, and store the secret there.`,
      );
    }
    if (/\bnpx\s/.test(body)) {
      failures.push(
        `${file}: job "${job}" runs \`npx\`, which resolves outside every lockfile. Give the ` +
          `tool a folder under .github/tools.`,
      );
    }
    if (!runsDependencies(body)) continue;
    const own = permissionsAt(body, ' '.repeat(4));
    const permissions = own.length > 0 ? own : permissionsAt(header, '');
    // None declared means the repository default, `read` (.github/settings).
    const canWrite = /\bwrite(?:-all)?\b/.test(permissions.join('\n'));
    if (canWrite || /\$\{\{[^}]*\bsecrets\b/.test(header + body)) {
      failures.push(
        `${file}: job "${job}" installs the npm dependencies and also holds a secret or a write ` +
          `token. Install and build in a job without either, and pass the result as an artifact.`,
      );
    }
  }
}

const prepareBody = jobBody(workflow, UNGATED_JOB);
if (prepareBody !== null && declaresEnvironment(prepareBody)) {
  failures.push(
    `release.yml: the "${UNGATED_JOB}" job declares an \`environment:\` — it must stay ungated so ` +
      `dry-runs and the pre-submission suite run unattended. Only the store jobs gate on approval.`,
  );
}

// --- report ------------------------------------------------------------------
if (failures.length > 0) {
  console.error(`✗ release-governance guard FAILED:\n  - ${failures.join('\n  - ')}`);
  process.exit(1);
}
console.log(
  '✓ release governance: metrics-gate bypass is empty (JSON + doc agree); all store jobs gate on ' +
    `an environment; no job installs dependencies and holds a key; every secret is read in a protected environment; every release.yml job is classified; "${DOWNSTREAM_JOB.name}" stays chained ` +
    `to the approved "${DOWNSTREAM_JOB.needs}" upload.`,
);
