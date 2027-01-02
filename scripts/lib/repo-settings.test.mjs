#!/usr/bin/env node
// Tests for the repository settings command. No network: `run` gets a fake client
// that serves live responses (shapes read from GitHub on 2026-12-23) and records
// every request.
import { deepStrictEqual as deep, match, strictEqual as eq } from 'node:assert';
import { describe, it } from 'node:test';
import nodePath from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildPlan,
  compare,
  flattenEnvironment,
  loadSettings,
  parseGhResponse,
  run,
  validateSettings,
} from './repo-settings.mjs';

const repoRoot = nodePath.resolve(nodePath.dirname(fileURLToPath(import.meta.url)), '../..');
const settings = loadSettings(repoRoot);

const REPO = 'rejifald/movar';
const BASE = `repos/${REPO}`;
const RULESETS = `${BASE}/rulesets?includes_parents=false&per_page=100`;
const ENVIRONMENTS = `${BASE}/environments?per_page=100`;
const RULESET = `${BASE}/rulesets/17640330`;
const REVIEWER_ID = 42;
/** Read only when an environment's live reviewers do not already give the id. */
const USERS = { 'users/rejifald': [200, { id: REVIEWER_ID, login: 'rejifald' }] };

const ok = (payload) => [200, payload];

const SELECTED_REFS = { protected_branches: false, custom_branch_policies: true };
const refPolicies = (name) =>
  `${BASE}/environments/${name}/deployment-branch-policies?per_page=100`;
const refLimited = (id, name) => ({
  id,
  name,
  can_admins_bypass: false,
  protection_rules: [{ id: id * 10, node_id: 'x', type: 'branch_policy' }],
  deployment_branch_policy: SELECTED_REFS,
});

/** Every live response, as [status, body] by GET path; a test edits its own copy. */
function liveState() {
  return {
    [BASE]: ok({
      id: 1,
      full_name: REPO,
      html_url: 'https://github.com/rejifald/movar',
      pushed_at: '2026-12-23T20:14:30Z',
      has_issues: true,
      has_projects: true,
      has_wiki: true,
      has_pages: false,
      has_discussions: false,
      default_branch: 'main',
      allow_squash_merge: true,
      allow_merge_commit: true,
      allow_rebase_merge: true,
      allow_auto_merge: true,
      delete_branch_on_merge: true,
      allow_update_branch: false,
      security_and_analysis: {
        secret_scanning: { status: 'enabled' },
        secret_scanning_push_protection: { status: 'enabled' },
        dependabot_security_updates: { status: 'disabled' },
        secret_scanning_validity_checks: { status: 'disabled' },
      },
    }),
    [`${BASE}/actions/permissions`]: ok({
      enabled: true,
      allowed_actions: 'all',
      sha_pinning_required: false,
    }),
    [`${BASE}/actions/permissions/workflow`]: ok({
      default_workflow_permissions: 'read',
      can_approve_pull_request_reviews: false,
    }),
    [`${BASE}/actions/permissions/fork-pr-contributor-approval`]: ok({
      approval_policy: 'all_external_contributors',
    }),
    [`${BASE}/actions/permissions/artifact-and-log-retention`]: ok({
      days: 90,
      maximum_allowed_days: 90,
    }),
    [`${BASE}/vulnerability-alerts`]: [404, { message: 'Vulnerability alerts are disabled.' }],
    [`${BASE}/private-vulnerability-reporting`]: ok({ enabled: false }),
    [`${BASE}/immutable-releases`]: ok({ enabled: false, enforced_by_owner: false }),
    [ENVIRONMENTS]: ok({
      total_count: 4,
      environments: [
        {
          id: 2,
          name: 'preview',
          can_admins_bypass: true,
          protection_rules: [],
          deployment_branch_policy: null,
        },
        {
          id: 3,
          name: 'production',
          can_admins_bypass: true,
          protection_rules: [
            {
              id: 4,
              node_id: 'x',
              type: 'required_reviewers',
              prevent_self_review: false,
              reviewers: [{ type: 'User', reviewer: { login: 'rejifald', id: REVIEWER_ID } }],
            },
          ],
          deployment_branch_policy: null,
        },
        refLimited(5, 'store-unattended'),
        refLimited(6, 'marketing-site'),
      ],
    }),
    [refPolicies('store-unattended')]: ok({
      total_count: 2,
      branch_policies: [
        { id: 51, node_id: 'x', name: 'main', type: 'branch' },
        { id: 52, node_id: 'x', name: 'extension-v*', type: 'tag' },
      ],
    }),
    [refPolicies('marketing-site')]: ok({
      total_count: 1,
      branch_policies: [{ id: 61, node_id: 'x', name: 'main', type: 'branch' }],
    }),
    [RULESETS]: ok([{ id: 17_640_330, name: 'main: metrics gate + green CI' }]),
    [RULESET]: ok({
      id: 17_640_330,
      name: 'main: metrics gate + green CI',
      target: 'branch',
      source_type: 'Repository',
      source: REPO,
      enforcement: 'active',
      conditions: { ref_name: { exclude: [], include: ['~DEFAULT_BRANCH'] } },
      rules: [
        { type: 'deletion' },
        { type: 'non_fast_forward' },
        {
          type: 'pull_request',
          parameters: {
            required_approving_review_count: 0,
            dismiss_stale_reviews_on_push: true,
            required_reviewers: [],
            require_code_owner_review: false,
            require_last_push_approval: false,
            required_review_thread_resolution: false,
            require_extra_approval_for_unattributed_changes: true,
            allowed_merge_methods: ['merge', 'squash', 'rebase'],
          },
        },
        {
          type: 'required_status_checks',
          parameters: {
            strict_required_status_checks_policy: true,
            do_not_enforce_on_create: false,
            required_status_checks: [{ context: 'ci-gate' }, { context: 'metrics-gate' }],
          },
        },
      ],
      created_at: '2026-06-13T18:34:21.911+03:00',
      bypass_actors: [],
      current_user_can_bypass: 'never',
      _links: {},
    }),
  };
}

const body = (live, path) => live[path][1];
const rule = (live, type) => body(live, RULESET).rules.find((r) => r.type === type);
const environment = (live, name) =>
  body(live, ENVIRONMENTS).environments.find((e) => e.name === name);

/** Serves `live`; a write is recorded, then handed to `onWrite` to change `live`. */
function fake(live, onWrite = () => {}) {
  const writes = [];
  const client = async (method, path, sent) => {
    if (method === 'GET') {
      const [status, payload] = live[path] ?? USERS[path] ?? [404, { message: 'Not Found' }];
      return { status, body: structuredClone(payload) };
    }
    writes.push({ method, path, body: sent });
    const [status, payload] = onWrite({ method, path, body: sent }) ?? [204, null];
    return { status, body: payload };
  };
  return { client, writes };
}

async function command(argv, live, onWrite) {
  const { client, writes } = fake(live, onWrite);
  const out = [];
  const err = [];
  const code = await run({
    argv,
    client,
    repo: REPO,
    repoRoot,
    log: (line) => out.push(line),
    logError: (line) => err.push(line),
  });
  return { code, writes, out: out.join('\n'), err: err.join('\n') };
}

const plan = (live, wanted = settings) =>
  buildPlan({ client: fake(live).client, repo: REPO, settings: wanted });
const diffPaths = async (live, wanted) => (await plan(live, wanted)).diffs.map((d) => d.path);

const environmentOf = (reviewers) => ({
  reviewers,
  prevent_self_review: false,
  can_admins_bypass: true,
  wait_timer: 0,
  deployment_branch_policy: null,
});

const refLimitedTo = (...policies) => ({
  ...environmentOf([]),
  can_admins_bypass: false,
  deployment_branch_policy: SELECTED_REFS,
  deployment_branch_policies: policies,
});
const MAIN = { name: 'main', type: 'branch' };
const RELEASE_TAGS = { name: 'extension-v*', type: 'tag' };

describe('the committed files', () => {
  it('are valid', () => deep(validateSettings(settings), []));

  it('hold the state GitHub was in on 2026-12-23, and the two environments added since', () => {
    deep(settings.actions, {
      permissions: { enabled: true, allowed_actions: 'all', sha_pinning_required: false },
      'permissions/workflow': {
        default_workflow_permissions: 'read',
        can_approve_pull_request_reviews: false,
      },
      'permissions/fork-pr-contributor-approval': { approval_policy: 'all_external_contributors' },
      'permissions/artifact-and-log-retention': { days: 90 },
    });
    deep(settings.security, {
      'vulnerability-alerts': { enabled: false },
      'private-vulnerability-reporting': { enabled: false },
      'immutable-releases': { enabled: false },
    });
    deep(settings.environments, {
      production: environmentOf([{ type: 'User', login: 'rejifald' }]),
      preview: environmentOf([]),
      'store-unattended': refLimitedTo(MAIN, RELEASE_TAGS),
      'marketing-site': refLimitedTo(MAIN),
    });
    deep(settings.repository, {
      allow_merge_commit: true,
      allow_squash_merge: true,
      allow_rebase_merge: true,
      allow_auto_merge: true,
      delete_branch_on_merge: true,
      allow_update_branch: false,
      has_issues: true,
      has_projects: true,
      has_wiki: true,
      has_discussions: false,
      has_pages: false,
      security_and_analysis: {
        secret_scanning: { status: 'enabled' },
        secret_scanning_push_protection: { status: 'enabled' },
        dependabot_security_updates: { status: 'disabled' },
      },
    });
    const { parameters } = settings.ruleset.rules.find((r) => r.type === 'pull_request');
    deep(parameters.allowed_merge_methods, ['merge', 'squash', 'rebase']);
    eq(parameters.require_extra_approval_for_unattributed_changes, true);
    deep(parameters.required_reviewers, []);
    deep(settings.ruleset.bypass_actors, []);
  });

  it('are rejected when an endpoint is missing, misspelt or half-specified', () => {
    const broken = structuredClone(settings);
    broken.actions['permissions/workflows'] = broken.actions['permissions/workflow'];
    delete broken.actions['permissions/workflow'];
    broken.actions.permissions.allowed_actions = 'selected';
    broken.security['immutable-releases'] = {};
    broken.environments.production.reviewers = ['rejifald'];
    delete broken.ruleset.bypass_actors;
    eq(validateSettings(broken).length, 6);
  });
});

describe('check', () => {
  it('exits 0 and reports no difference when live matches', async () => {
    const { code, writes, out } = await command(['check'], liveState());
    eq(code, 0);
    deep(writes, []);
    match(out, /GitHub matches the files/);
  });

  it('exits 1 and prints a changed value with both sides', async () => {
    const live = liveState();
    body(live, `${BASE}/actions/permissions/workflow`).default_workflow_permissions = 'write';
    const { code, writes, out } = await command(['check'], live);
    eq(code, 1);
    deep(writes, []);
    match(
      out,
      /actions\/permissions\/workflow › default_workflow_permissions\n\s+live: +"write"\n\s+wanted: +"read"/,
    );
  });

  it('reports drift in every area', async () => {
    const live = liveState();
    body(live, `${BASE}/actions/permissions`).sha_pinning_required = true;
    body(live, `${BASE}/actions/permissions/fork-pr-contributor-approval`).approval_policy =
      'first_time_contributors';
    body(live, `${BASE}/actions/permissions/artifact-and-log-retention`).days = 7;
    live[`${BASE}/vulnerability-alerts`] = [204, null];
    body(live, `${BASE}/immutable-releases`).enabled = true;
    body(live, BASE).allow_merge_commit = false;
    body(live, BASE).security_and_analysis.secret_scanning.status = 'disabled';
    environment(live, 'preview').protection_rules = [{ id: 9, type: 'wait_timer', wait_timer: 5 }];
    deep(await diffPaths(live), [
      'actions/permissions › sha_pinning_required',
      'actions/permissions/fork-pr-contributor-approval › approval_policy',
      'actions/permissions/artifact-and-log-retention › days',
      'vulnerability-alerts › enabled',
      'immutable-releases › enabled',
      'repository › allow_merge_commit',
      'repository › security_and_analysis.secret_scanning.status',
      'environments/preview › wait_timer',
    ]);
  });

  it('reports a missing reviewer, an added one, and a missing environment', async () => {
    const live = liveState();
    environment(live, 'production').protection_rules = [];
    deep((await plan(live)).diffs, [
      {
        path: 'environments/production › reviewers',
        live: [],
        wanted: [{ type: 'User', login: 'rejifald' }],
      },
    ]);

    const added = liveState();
    environment(added, 'production').protection_rules[0].reviewers.push({
      type: 'Team',
      reviewer: { slug: 'ops', id: 7 },
    });
    deep(await diffPaths(added), ['environments/production › reviewers']);

    const gone = liveState();
    body(gone, ENVIRONMENTS).environments.splice(1, 1);
    body(gone, ENVIRONMENTS).total_count = 3;
    deep(await diffPaths(gone), ['environments/production › (environment)']);
  });

  it('reports a changed, a removed and an added ruleset rule, and a bypass actor', async () => {
    const at = 'ruleset "main: metrics gate + green CI" ›';
    const live = liveState();
    rule(live, 'pull_request').parameters.required_approving_review_count = 1;
    rule(live, 'required_status_checks').parameters.required_status_checks.pop();
    body(live, RULESET).rules.shift();
    body(live, RULESET).rules.push({ type: 'required_signatures' });
    body(live, RULESET).bypass_actors = [{ actor_type: 'RepositoryRole', actor_id: 5 }];
    deep((await diffPaths(live)).toSorted(), [
      `${at} bypass_actors`,
      `${at} rules[deletion]`,
      `${at} rules[pull_request].parameters.required_approving_review_count`,
      `${at} rules[required_signatures]`,
      `${at} rules[required_status_checks].parameters.required_status_checks[metrics-gate]`,
    ]);
  });

  it('ignores the order of lists', async () => {
    const live = liveState();
    body(live, RULESET).rules.reverse();
    rule(live, 'pull_request').parameters.allowed_merge_methods.reverse();
    rule(live, 'required_status_checks').parameters.required_status_checks.reverse();
    deep(await diffPaths(live), []);
  });

  it('does not lose a duplicate list item behind its twin', async () => {
    const live = liveState();
    const { parameters } = rule(live, 'required_status_checks');
    parameters.required_status_checks.push({ context: 'ci-gate', integration_id: 1 });
    eq((await diffPaths(live)).length, 1);
  });

  it('lists what the files do not name as unmanaged, without failing', async () => {
    const live = liveState();
    body(live, `${BASE}/actions/permissions/workflow`).new_actions_setting = true;
    rule(live, 'pull_request').parameters.new_rule_setting = 'x';
    body(live, RULESETS).push({ id: 5, name: 'tags' });
    body(live, ENVIRONMENTS).environments.push({ id: 6, name: 'staging' });
    body(live, ENVIRONMENTS).total_count = 5;
    environment(live, 'production').protection_rules.push({ id: 8, type: 'custom', app: 'y' });
    const { unmanaged, diffs } = await plan(live);
    deep(diffs, []);
    deep(
      unmanaged.map((u) => u.path),
      [
        'actions/permissions/workflow › new_actions_setting',
        'repository › security_and_analysis.secret_scanning_validity_checks',
        'repository › default_branch',
        'environments/production › protection_rules[custom]',
        'environments › "staging"',
        'ruleset "main: metrics gate + green CI" › rules[pull_request].parameters.new_rule_setting',
        'rulesets › "tags"',
      ],
    );
    const { code, out } = await command(['check'], live);
    eq(code, 0);
    match(out, /Unmanaged[^]*new_actions_setting = true/);
  });
});

/** How many problems the files have after `change` to the store-unattended entry. */
function problemsAfter(change) {
  const broken = structuredClone(settings);
  change(broken.environments['store-unattended']);
  return validateSettings(broken).length;
}

describe('the branches and tags an environment accepts', () => {
  const ENV = `${BASE}/environments/store-unattended`;
  const AT = 'environments/store-unattended ›';

  it('reports an added and a removed pattern, and fixes only the list', async () => {
    const live = liveState();
    const policies = body(live, refPolicies('store-unattended'));
    policies.branch_policies[1] = { id: 53, name: '*', type: 'branch' };
    const { diffs, writes } = await plan(live);
    deep(
      diffs.map((d) => d.path),
      [`${AT} deployment_branch_policies`],
    );
    deep(writes, [
      { method: 'POST', path: `${ENV}/deployment-branch-policies`, body: RELEASE_TAGS },
      { method: 'DELETE', path: `${ENV}/deployment-branch-policies/53` },
    ]);
  });

  it('does not take a branch for the tag of the same name', async () => {
    const live = liveState();
    body(live, refPolicies('store-unattended')).branch_policies[1].type = 'branch';
    deep(await diffPaths(live), [`${AT} deployment_branch_policies`]);
  });

  it('creates a missing environment first, then its patterns', async () => {
    const live = liveState();
    const list = body(live, ENVIRONMENTS);
    list.environments = list.environments.filter((e) => e.name !== 'store-unattended');
    list.total_count = 3;
    delete live[refPolicies('store-unattended')];
    const { writes } = await plan(live);
    deep(
      writes.map((w) => [w.method, w.path, w.body.name]),
      [
        ['PUT', ENV, undefined],
        ['POST', `${ENV}/deployment-branch-policies`, 'main'],
        ['POST', `${ENV}/deployment-branch-policies`, 'extension-v*'],
      ],
    );
    eq('deployment_branch_policies' in writes[0].body, false);
    deep(writes[0].body.deployment_branch_policy, SELECTED_REFS);
  });

  it('turns the limit back on when someone opened the environment to every ref', async () => {
    const live = liveState();
    environment(live, 'store-unattended').deployment_branch_policy = null;
    delete live[refPolicies('store-unattended')];
    const { diffs, writes } = await plan(live);
    deep(
      diffs.map((d) => d.path),
      [`${AT} deployment_branch_policy`, `${AT} deployment_branch_policies`],
    );
    deep(
      writes.map((w) => w.method),
      ['PUT', 'POST', 'POST'],
    );
  });

  it('is an error when the list is truncated', async () => {
    const live = liveState();
    body(live, refPolicies('marketing-site')).total_count = 101;
    eq((await command(['check'], live)).code, 2);
  });

  it('rejects a file whose switch and list disagree', () => {
    eq(
      problemsAfter((env) => delete env.deployment_branch_policies),
      1,
    );
    eq(
      problemsAfter((env) => (env.deployment_branch_policies = [])),
      1,
    );
    eq(
      problemsAfter((env) => delete env.deployment_branch_policies[1].type),
      1,
    );
    eq(
      problemsAfter((env) => (env.deployment_branch_policy = null)),
      1,
    );
  });
});

describe('a failed read', () => {
  for (const status of [401, 403, 404]) {
    it(`exits 2 and names the endpoint on ${status}, whichever read fails`, async () => {
      for (const path of Object.keys(liveState())) {
        const live = liveState();
        live[path] = [status, { message: 'Not Found' }];
        const { code, out, err, writes } = await command(['apply', '--yes'], live);
        eq(code, 2, path);
        eq(err.includes(`GET ${path} answered ${status}`), true, `${path}: ${err}`);
        eq(out, '', path);
        deep(writes, []);
      }
    });
  }

  it('is not a match when a 200 leaves out what only an admin sees', async () => {
    const live = liveState();
    delete body(live, BASE).allow_auto_merge;
    const repo = await command(['check'], live);
    eq(repo.code, 2);
    match(repo.err, /repos\/rejifald\/movar did not return allow_auto_merge/);

    const other = liveState();
    delete body(other, RULESET).bypass_actors;
    const ruleset = await command(['check'], other);
    eq(ruleset.code, 2);
    match(ruleset.err, /rulesets\/17640330 did not return bypass_actors/);
  });

  it('is an error when a list is truncated, a body is not JSON, or the client throws', async () => {
    const truncated = liveState();
    body(truncated, ENVIRONMENTS).total_count = 101;
    eq((await command(['check'], truncated)).code, 2);

    const html = liveState();
    html[BASE] = [200, null];
    eq((await command(['check'], html)).code, 2);

    const err = [];
    const code = await run({
      argv: ['check'],
      client: async () => {
        throw new Error('gh is not logged in');
      },
      repo: REPO,
      repoRoot,
      log: () => {},
      logError: (line) => err.push(line),
    });
    eq(code, 2);
    match(err[0], /not logged in/);
  });

  it('is an error, not a check, when the arguments are wrong', async () => {
    for (const argv of [[], ['sync'], ['check', '--yes'], ['apply', '--force']])
      eq((await command(argv, liveState())).code, 2, argv.join(' '));
  });
});

const drift = () => {
  const live = liveState();
  body(live, `${BASE}/actions/permissions/workflow`).can_approve_pull_request_reviews = true;
  return live;
};

describe('apply', () => {
  it('prints the plan and sends nothing without the confirmation flag', async () => {
    const { code, writes, out } = await command(['apply'], drift());
    eq(code, 1);
    deep(writes, []);
    match(out, /can_approve_pull_request_reviews[^]*PUT .*\/workflow[^]*Nothing was written/);
  });

  it('writes only what differs, then confirms by reading again', async () => {
    const live = drift();
    const { code, writes, out } = await command(
      ['apply', '--yes'],
      live,
      ({ path, body: sent }) => {
        live[path] = [200, sent];
      },
    );
    eq(code, 0);
    deep(writes, [
      {
        method: 'PUT',
        path: `${BASE}/actions/permissions/workflow`,
        body: { default_workflow_permissions: 'read', can_approve_pull_request_reviews: false },
      },
    ]);
    match(out, /now matches/);
  });

  it('sends nothing when live already matches', async () => {
    const { code, writes } = await command(['apply', '--yes'], liveState());
    eq(code, 0);
    deep(writes, []);
  });

  it('patches only the changed repository fields, and routes Dependabot to its endpoint', async () => {
    const live = liveState();
    body(live, BASE).allow_auto_merge = false;
    body(live, BASE).security_and_analysis.secret_scanning.status = 'disabled';
    body(live, BASE).security_and_analysis.dependabot_security_updates.status = 'enabled';
    const { writes } = await plan(live);
    deep(writes, [
      {
        method: 'PATCH',
        path: BASE,
        body: {
          allow_auto_merge: true,
          security_and_analysis: { secret_scanning: { status: 'enabled' } },
        },
      },
      { method: 'DELETE', path: `${BASE}/automated-security-fixes` },
    ]);
  });

  it('turns a toggle on with PUT and off with DELETE', async () => {
    const live = liveState();
    live[`${BASE}/vulnerability-alerts`] = [204, null];
    const wanted = structuredClone(settings);
    wanted.security['immutable-releases'].enabled = true;
    deep((await plan(live, wanted)).writes, [
      { method: 'DELETE', path: `${BASE}/vulnerability-alerts` },
      { method: 'PUT', path: `${BASE}/immutable-releases` },
    ]);
  });

  it('reports has_pages without pretending to write it', async () => {
    const live = liveState();
    body(live, BASE).has_pages = true;
    const { code, writes, out } = await command(['apply', '--yes'], live);
    eq(code, 1);
    deep(writes, []);
    match(out, /has_pages is not applied/);
  });

  it('sends a whole environment, with reviewers by id and unmanaged fields kept', async () => {
    const live = liveState();
    environment(live, 'production').protection_rules = [
      { id: 9, type: 'wait_timer', wait_timer: 30 },
    ];
    environment(live, 'production').new_field = 'kept';
    deep((await plan(live)).writes, [
      {
        method: 'PUT',
        path: `${BASE}/environments/production`,
        body: {
          wait_timer: 0,
          prevent_self_review: false,
          reviewers: [{ type: 'User', id: REVIEWER_ID }],
          can_admins_bypass: true,
          deployment_branch_policy: null,
          new_field: 'kept',
        },
      },
    ]);
  });

  it('stops at a refused write and says how far it got', async () => {
    const live = drift();
    body(live, BASE).allow_auto_merge = false;
    const { code, writes, err } = await command(['apply', '--yes'], live, ({ method }) =>
      method === 'PATCH' ? [422, { message: 'Validation Failed' }] : null,
    );
    eq(code, 2);
    eq(writes.length, 2);
    match(err, /PATCH .* answered 422 Validation Failed; 1 of 2 requests went through/);
  });

  it('exits 1 when GitHub accepts a write and ignores it', async () => {
    const { code, out } = await command(['apply', '--yes'], drift());
    eq(code, 1);
    match(out, /still differs: .*can_approve_pull_request_reviews/);
  });

  it('exits 1 when a write moved a value the files do not name', async () => {
    const live = drift();
    body(live, `${BASE}/actions/permissions/workflow`).other = 'kept';
    const { code, out } = await command(['apply', '--yes'], live, ({ path, body: sent }) => {
      live[path] = [200, { ...sent, other: 'reset' }];
    });
    eq(code, 1);
    match(out, /unmanaged .* other changed while applying; it was "kept"/);
  });
});

describe('the ruleset write', () => {
  it('updates the ruleset found by name, whatever its id, and never creates a second', async () => {
    const live = liveState();
    live[RULESETS] = [
      200,
      [
        { id: 1, name: 'something else' },
        { id: 99, name: settings.ruleset.name },
      ],
    ];
    live[`${BASE}/rulesets/99`] = live[RULESET];
    delete live[RULESET];
    body(live, `${BASE}/rulesets/99`).enforcement = 'disabled';
    const { writes } = await plan(live);
    deep(
      writes.map((w) => [w.method, w.path]),
      [['PUT', `${BASE}/rulesets/99`]],
    );
  });

  it('creates it only when no ruleset has the name, and refuses two', async () => {
    const none = liveState();
    none[RULESETS] = [200, []];
    deep((await plan(none)).writes, [
      { method: 'POST', path: `${BASE}/rulesets`, body: settings.ruleset },
    ]);
    const two = liveState();
    body(two, RULESETS).push({ id: 2, name: settings.ruleset.name });
    eq((await command(['check'], two)).code, 2);
  });

  it('changes nothing that the plan does not show', async () => {
    const live = liveState();
    const before = body(live, RULESET);
    before.enforcement = 'disabled';
    before.new_top_level = { a: 1 };
    rule(live, 'pull_request').parameters.new_rule_setting = 'x';
    rule(live, 'required_status_checks').parameters.required_status_checks[0].integration_id = 15;
    before.rules.push({ type: 'required_signatures' });
    const { writes, diffs } = await plan(live);
    const sent = writes[0].body;

    // Unnamed fields travel at their live value, at every depth.
    deep(sent.new_top_level, { a: 1 });
    const sentRule = (type) => sent.rules.find((r) => r.type === type).parameters;
    eq(sentRule('pull_request').new_rule_setting, 'x');
    eq(sentRule('required_status_checks').required_status_checks[0].integration_id, 15);
    // GitHub's own record fields do not travel.
    for (const key of ['id', 'source', '_links', 'current_user_can_bypass'])
      eq(key in sent, false, key);

    // Live -> body differs in exactly the planned places, nowhere else.
    const { id: _i, source: _s, source_type: _t, created_at: _c, ...rest } = before;
    const { current_user_can_bypass: _b, _links: _l, ...liveFields } = rest;
    const shown = diffs.map((d) => d.path.split(' › ')[1]);
    const moved = compare(sent, liveFields);
    deep(
      moved.diffs.map((d) => d.path),
      shown,
    );
    deep(moved.unmanaged, []);
    deep(shown, ['enforcement', 'rules[required_signatures]']);
  });
});

describe('helpers', () => {
  it('flattens a team reviewer and a branch policy', () => {
    const { live, ids, other } = flattenEnvironment({
      name: 'x',
      can_admins_bypass: false,
      deployment_branch_policy: { protected_branches: true, custom_branch_policies: false },
      protection_rules: [
        { id: 1, node_id: 'n', type: 'branch_policy' },
        {
          id: 2,
          type: 'required_reviewers',
          prevent_self_review: true,
          reviewers: [{ type: 'Team', reviewer: { slug: 'ops', id: 7 } }],
        },
      ],
    });
    deep(live, {
      wait_timer: 0,
      prevent_self_review: true,
      reviewers: [{ type: 'Team', slug: 'ops' }],
      can_admins_bypass: false,
      deployment_branch_policy: { protected_branches: true, custom_branch_policies: false },
    });
    eq(ids.get('Team:ops'), 7);
    deep(other, []);
  });

  it('reads the status and body gh prints', () => {
    deep(parseGhResponse('HTTP/2.0 200 OK\r\nA: b\r\n\r\n{"enabled":true}'), {
      status: 200,
      body: { enabled: true },
    });
    deep(parseGhResponse('HTTP/2.0 204 No Content\r\nA: b\r\n\r\n'), { status: 204, body: null });
    deep(parseGhResponse('HTTP/1.1 502 Bad Gateway\n\n<html>'), { status: 502, body: null });
    eq(parseGhResponse('error connecting to api.github.com'), null);
  });
});
