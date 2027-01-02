// scripts/lib/repo-settings.mjs
//
// The repository's GitHub settings, from files to API calls. Zero npm
// dependencies; Node 22 built-ins only. Used by scripts/repo-settings.mjs.
//
// Nothing here opens a connection: every request goes through the `client` the
// caller passes in, `client(method, path, body) -> {status, body}`, so the tests
// run the whole command against a fake one.
//
// HOW A WRITE AVOIDS DROPPING A LIVE FIELD. Most settings endpoints are PUTs that
// take the whole object. GitHub's REST docs do not say what a PUT does with a
// field the body leaves out (rules, environments and Actions pages, read
// 2026-12-23), and for environments it resets some: go-github's
// CreateUpdateEnvironment documents wait_timer going back to 0 and
// can_admins_bypass to true. So nothing is ever left out. `compare` walks the
// wanted and live objects once and returns the differences, the unmanaged fields
// AND the body to send: the live object with only the differences changed. The
// plan and the write cannot disagree, because they are the same walk. After
// writing, `apply` reads everything again and reports a difference that stayed or
// an unmanaged value that moved.

import { readFileSync } from 'node:fs';
import nodePath from 'node:path';

export const EXIT = { match: 0, differs: 1, error: 2 };
export const CONFIRM_FLAG = '--yes';
const USAGE = `usage: pnpm repo:settings check | apply [${CONFIRM_FLAG}]`;
const PAGE = 100;

// ------------------------------------------------------------ settings files

const ACTIONS_ENDPOINTS = [
  'permissions',
  'permissions/workflow',
  'permissions/fork-pr-contributor-approval',
  'permissions/artifact-and-log-retention',
];
const SECURITY_ENDPOINTS = [
  'vulnerability-alerts',
  'private-vulnerability-reporting',
  'immutable-releases',
];

/** The branches and tags an environment accepts; GitHub keeps them at their own endpoint. */
const REF_POLICIES = 'deployment_branch_policies';

const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Read the files under `.github` of the checkout at `repoRoot`. */
export function loadSettings(repoRoot) {
  const read = (rel) => {
    try {
      return JSON.parse(readFileSync(nodePath.join(repoRoot, '.github', rel), 'utf8'));
    } catch (error) {
      throw new Error(`could not read .github/${rel}: ${error.message}`);
    }
  };
  return {
    repository: read('settings/repository.json'),
    actions: read('settings/actions.json'),
    security: read('settings/security.json'),
    environments: read('settings/environments.json'),
    ruleset: read('rulesets/main-metrics-gate.json'),
  };
}

/** Each file must name exactly the endpoints the command knows: a typo would go unread. */
function endpointProblems(file, block, known) {
  if (!isObject(block)) return [`${file}: must be an object`];
  return [
    ...known.filter((k) => !isObject(block[k])).map((k) => `${file}: "${k}" is missing`),
    ...Object.keys(block)
      .filter((k) => !known.includes(k))
      .map((k) => `${file}: "${k}" is not an endpoint this command knows`),
  ];
}

/**
 * "Selected branches and tags" and the list of them are two settings on GitHub. The
 * switch without a list lets nothing deploy, and a list without the switch is ignored,
 * which would leave the environment open to every ref.
 */
function refPolicyProblems(name, env) {
  const list = env[REF_POLICIES];
  if (!env.deployment_branch_policy?.custom_branch_policies) {
    return list === undefined
      ? []
      : [`environments.json: ${name} lists ${REF_POLICIES} without custom_branch_policies: true`];
  }
  const valid =
    Array.isArray(list) &&
    list.length > 0 &&
    list.every((p) => p?.name && ['branch', 'tag'].includes(p.type));
  return valid
    ? []
    : [
        `environments.json: ${name} ${REF_POLICIES} must list {"name": "...", "type": "branch" | "tag"}`,
      ];
}

function environmentProblems(environments) {
  if (!isObject(environments)) return ['environments.json: must be an object'];
  const problems = [];
  for (const [name, env] of Object.entries(environments)) {
    if (!Array.isArray(env?.reviewers)) {
      problems.push(`environments.json: ${name} needs a "reviewers" list`);
      continue;
    }
    if (env.reviewers.some((r) => r?.type !== 'User' || !r.login)) {
      problems.push(
        `environments.json: ${name} reviewers must be {"type": "User", "login": "..."}`,
      );
    }
    problems.push(...refPolicyProblems(name, env));
  }
  return problems;
}

/** Problems in the files themselves; anything here stops the command before a request. */
export function validateSettings(settings) {
  const { repository, actions, security, environments, ruleset } = settings;
  const problems = [
    ...(isObject(repository) ? [] : ['repository.json: must be an object']),
    ...endpointProblems('actions.json', actions, ACTIONS_ENDPOINTS),
    ...endpointProblems('security.json', security, SECURITY_ENDPOINTS),
    ...environmentProblems(environments),
  ];
  for (const name of SECURITY_ENDPOINTS) {
    if (typeof security?.[name]?.enabled !== 'boolean')
      problems.push(`security.json: "${name}" needs "enabled": true or false`);
  }
  if (actions?.permissions?.allowed_actions === 'selected') {
    // The allow-list lives at another endpoint; writing "selected" alone would block every action.
    problems.push('actions.json: allowed_actions "selected" needs an allow-list, not supported');
  }
  if (!ruleset?.name || !Array.isArray(ruleset.rules) || !Array.isArray(ruleset.bypass_actors)) {
    problems.push('main-metrics-gate.json: needs a name, a rules list and a bypass_actors list');
  }
  return problems;
}

// ------------------------------------------------------------------- compare

/** Lists whose items have an identity, so one changed item is not a changed list. */
const ITEM_KEY = { rules: 'type', required_status_checks: 'context' };

/** Order-insensitive text of a value: GitHub does not promise an order in any list we hold. */
function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).toSorted().join(',')}]`;
  if (isObject(value)) {
    const keys = Object.keys(value).toSorted();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'undefined';
}

const same = (value) => ({ diffs: [], unmanaged: [], merged: value });
const changed = (path, live, wanted) => ({
  diffs: [{ path, live, wanted }],
  unmanaged: [],
  merged: wanted,
});

/** Items by identity, or null when the list has none or an identity repeats. */
function indexItems(list, key) {
  const byKey = new Map(list.map((item) => [item?.[key], item]));
  return byKey.size === list.length && !byKey.has(undefined) ? byKey : null;
}

function compareItems(wanted, live, path) {
  const out = { diffs: [], unmanaged: [], merged: [] };
  for (const [id, item] of wanted) {
    const at = `${path}[${id}]`;
    const one = live.has(id) ? compare(item, live.get(id), at) : changed(at, undefined, item);
    out.diffs.push(...one.diffs);
    out.unmanaged.push(...one.unmanaged);
    out.merged.push(one.merged);
  }
  for (const [id, item] of live) {
    if (!wanted.has(id)) out.diffs.push({ path: `${path}[${id}]`, live: item, wanted: undefined });
  }
  return out;
}

function compareLists(wanted, live, path) {
  const key = ITEM_KEY[path.split('.').at(-1)];
  const wantedItems = key && indexItems(wanted, key);
  const liveItems = key && indexItems(live, key);
  if (wantedItems && liveItems) return compareItems(wantedItems, liveItems, path);
  return canonical(wanted) === canonical(live) ? same(live) : changed(path, live, wanted);
}

function compareObjects(wanted, live, path) {
  const out = { diffs: [], unmanaged: [], merged: { ...live } };
  const at = (key) => (path ? `${path}.${key}` : key);
  for (const [key, value] of Object.entries(wanted)) {
    const one =
      key in live ? compare(value, live[key], at(key)) : changed(at(key), undefined, value);
    out.diffs.push(...one.diffs);
    out.unmanaged.push(...one.unmanaged);
    out.merged[key] = one.merged;
  }
  for (const [key, value] of Object.entries(live)) {
    if (!(key in wanted)) out.unmanaged.push({ path: at(key), value });
  }
  return out;
}

/**
 * Compare what the files want with what is live.
 *
 * - `diffs`: `{path, live, wanted}`; `live` undefined = GitHub has none, `wanted`
 *   undefined = a list item the file does not have.
 * - `unmanaged`: `{path, value}` for every live field the files do not name.
 * - `merged`: the live value with only the diffs changed — the body of a PUT.
 */
export function compare(wanted, live, path = '') {
  if (isObject(wanted) && isObject(live)) return compareObjects(wanted, live, path);
  if (Array.isArray(wanted) && Array.isArray(live)) return compareLists(wanted, live, path);
  return wanted === live ? same(live) : changed(path, live, wanted);
}

// ------------------------------------------------------------------ reading

const omit = (object, keys) =>
  Object.fromEntries(Object.entries(object).filter(([key]) => !keys.has(key)));

/**
 * What GitHub returns beside the settings: identity, counters, timestamps, links.
 * Everything else that the files do not name is reported as unmanaged, so a
 * setting GitHub adds tomorrow shows up instead of being filtered out here.
 */
const RECORD_FIELDS = ['id', 'node_id', 'url', 'html_url', 'created_at', 'updated_at'];
const words = (text) => text.trim().split(/\s+/);
const REPOSITORY_FIELDS = new Set([
  ...RECORD_FIELDS,
  ...words(`
    name full_name owner organization permissions temp_clone_token license
    fork parent source pushed_at size language disabled
    stargazers_count watchers_count forks_count open_issues_count
    watchers forks open_issues network_count subscribers_count
  `),
  // `visibility` says the same.
  'private',
  // GitHub's deprecated twin of squash_merge_commit_title.
  'use_squash_pr_title_as_default',
]);
const RULESET_FIELDS = new Set([
  ...RECORD_FIELDS,
  ...words('source source_type _links current_user_can_bypass'),
]);
const ENVIRONMENT_FIELDS = new Set([...RECORD_FIELDS, 'name', 'protection_rules']);
/** Read-only companions of the Actions and security settings. */
const ENDPOINT_FIELDS = new Set([
  'selected_actions_url',
  'maximum_allowed_days',
  'enforced_by_owner',
]);

const describe = ({ status, body }) => `${status}${body?.message ? ` ${body.message}` : ''}`;

/** A GET that must succeed: any other answer is an error, never an empty setting. */
async function read(client, path, isExpected = isObject) {
  const res = await client('GET', path);
  if (res.status !== 200) throw new Error(`GET ${path} answered ${describe(res)}`);
  if (!isExpected(res.body)) throw new Error(`GET ${path} answered 200 with an unexpected body`);
  return res.body;
}

/**
 * GitHub leaves fields out of a 200 for a login without admin rights (the merge
 * options, a ruleset's bypass_actors). That is a failed read, not a difference.
 */
function requireReturned(wanted, live, path) {
  const missing = Object.keys(wanted).filter((key) => !(key in live));
  if (missing.length > 0) {
    throw new Error(
      `GET ${path} did not return ${missing.join(', ')}: the gh login needs admin rights here, ` +
        'or the file names a field GitHub does not have',
    );
  }
}

/** vulnerability-alerts has no body: 204 is on, and a 404 with this one message is off. */
async function readToggle(client, path) {
  if (!path.endsWith('/vulnerability-alerts')) return read(client, path);
  const res = await client('GET', path);
  if (res.status === 204) return { enabled: true };
  if (res.status === 404 && /^Vulnerability alerts are disabled\.?$/.test(res.body?.message ?? ''))
    return { enabled: false };
  throw new Error(`GET ${path} answered ${describe(res)}`);
}

// --------------------------------------------------------------- the areas
//
// Each returns sections `{title, diffs, unmanaged, writes}`: `writes` are the
// requests that would remove the differences, and are empty when there are none.

const section = (title, compared, writes) => ({
  title,
  diffs: compared.diffs,
  unmanaged: compared.unmanaged,
  writes: compared.diffs.length > 0 ? writes : [],
});

async function planActions({ client, base, settings }) {
  const sections = [];
  for (const name of ACTIONS_ENDPOINTS) {
    const path = `${base}/actions/${name}`;
    const live = omit(await read(client, path), ENDPOINT_FIELDS);
    const compared = compare(settings.actions[name], live);
    sections.push(
      section(`actions/${name}`, compared, [{ method: 'PUT', path, body: compared.merged }]),
    );
  }
  return sections;
}

async function planSecurity({ client, base, settings }) {
  const sections = [];
  for (const name of SECURITY_ENDPOINTS) {
    const path = `${base}/${name}`;
    const live = omit(await readToggle(client, path), ENDPOINT_FIELDS);
    const wanted = settings.security[name];
    const method = wanted.enabled ? 'PUT' : 'DELETE';
    sections.push(section(name, compare(wanted, live), [{ method, path }]));
  }
  return sections;
}

const differs = (wanted, live) => compare(wanted, live).diffs.length > 0;
const DEPENDABOT = 'dependabot_security_updates';

/** The repo object is a PATCH, so it carries the changed fields and nothing else. */
function repositoryWrites(wanted, live, base) {
  const { security_and_analysis: wantedSecurity = {}, ...fields } = wanted;
  const liveSecurity = live.security_and_analysis ?? {};

  // Turning Pages on needs a build source, so has_pages is reported and never sent.
  const body = Object.fromEntries(
    Object.entries(fields).filter(([key, v]) => key !== 'has_pages' && differs(v, live[key])),
  );
  const features = Object.entries(wantedSecurity).filter(([key, v]) =>
    differs(v, liveSecurity[key]),
  );
  const patched = features.filter(([key]) => key !== DEPENDABOT);
  if (patched.length > 0) body.security_and_analysis = Object.fromEntries(patched);

  const writes = [];
  if (Object.keys(body).length > 0) writes.push({ method: 'PATCH', path: base, body });
  if (features.length > patched.length) {
    // Readable on the repo object, but writable only through its own endpoint.
    const method = wantedSecurity[DEPENDABOT].status === 'enabled' ? 'PUT' : 'DELETE';
    writes.push({ method, path: `${base}/automated-security-fixes` });
  }
  return writes;
}

async function planRepository({ client, base, settings }) {
  const wanted = settings.repository;
  const body = await read(client, base);
  const live = Object.fromEntries(
    Object.entries(body).filter(([key]) => !REPOSITORY_FIELDS.has(key) && !key.endsWith('_url')),
  );
  requireReturned(wanted, live, base);
  return [section('repository', compare(wanted, live), repositoryWrites(wanted, live, base))];
}

const reviewerKey = (r) => `${r.type}:${r.login ?? r.slug}`;

/**
 * Flatten an environment into the shape PUT takes. A protection rule that PUT
 * cannot express (a custom deployment rule has its own endpoint) is returned in
 * `other`, to be listed as unmanaged.
 */
export function flattenEnvironment(env) {
  const live = {
    wait_timer: 0,
    prevent_self_review: false,
    reviewers: [],
    ...omit(env, ENVIRONMENT_FIELDS),
  };
  const ids = new Map();
  const other = [];
  for (const { id: _id, node_id: _nodeId, type, ...rule } of env.protection_rules ?? []) {
    if (type === 'branch_policy') continue; // the same fact as deployment_branch_policy
    if (type !== 'required_reviewers' && type !== 'wait_timer') {
      other.push({ path: `protection_rules[${type}]`, value: rule });
      continue;
    }
    Object.assign(live, rule);
    if (type === 'wait_timer') continue;
    live.reviewers = rule.reviewers.map(({ type: kind, reviewer }) => {
      const named =
        kind === 'User'
          ? { type: kind, login: reviewer.login }
          : { type: kind, slug: reviewer.slug };
      ids.set(reviewerKey(named), reviewer.id);
      return named;
    });
  }
  return { live, ids, other };
}

/** PUT names reviewers by numeric id; the files name them by login. */
async function environmentBody(client, merged, ids) {
  const reviewers = [];
  for (const reviewer of merged.reviewers) {
    const id = ids.get(reviewerKey(reviewer)) ?? (await read(client, `users/${reviewer.login}`)).id;
    reviewers.push({ type: reviewer.type, id });
  }
  return { ...omit(merged, new Set([REF_POLICIES])), reviewers };
}

const refPolicyKey = (policy) => `${policy.type}:${policy.name}`;

/** The live patterns, and their ids for a DELETE. GitHub answers 404 when the switch is off. */
async function readRefPolicies(client, path, env) {
  if (!env?.deployment_branch_policy?.custom_branch_policies) return [];
  const listPath = `${path}/deployment-branch-policies?per_page=${PAGE}`;
  const list = await read(client, listPath, (body) => Array.isArray(body?.branch_policies));
  if (list.total_count > list.branch_policies.length)
    throw new Error(
      `GET ${listPath} returned ${list.branch_policies.length} of ${list.total_count}`,
    );
  // A pattern made before GitHub had tag patterns carries no type; it is a branch.
  return list.branch_policies.map(({ id, name, type = 'branch' }) => ({ id, name, type }));
}

/** Add before removing, so an environment in use never has an empty list in between. */
function refPolicyWrites(wanted, live, path) {
  const wantedKeys = new Set(wanted.map(refPolicyKey));
  const liveKeys = new Set(live.map(refPolicyKey));
  const list = `${path}/deployment-branch-policies`;
  return [
    ...wanted
      .filter((p) => !liveKeys.has(refPolicyKey(p)))
      .map((body) => ({ method: 'POST', path: list, body })),
    ...live
      .filter((p) => !wantedKeys.has(refPolicyKey(p)))
      .map(({ id }) => ({ method: 'DELETE', path: `${list}/${id}` })),
  ];
}

async function planEnvironments({ client, base, settings }) {
  const listPath = `${base}/environments?per_page=${PAGE}`;
  const list = await read(client, listPath, (body) => Array.isArray(body?.environments));
  if (list.total_count > list.environments.length)
    throw new Error(`GET ${listPath} returned ${list.environments.length} of ${list.total_count}`);
  const byName = new Map(list.environments.map((env) => [env.name, env]));

  const sections = [];
  for (const [name, wanted] of Object.entries(settings.environments)) {
    const title = `environments/${name}`;
    const env = byName.get(name);
    const path = `${base}/environments/${encodeURIComponent(name)}`;
    const livePolicies = await readRefPolicies(client, path, env);
    const { live, ids, other } = env
      ? flattenEnvironment(env)
      : { live: undefined, ids: new Map(), other: [] };
    // Not compared when the file turns the switch off: that difference covers the list.
    if (live && (REF_POLICIES in wanted || !('deployment_branch_policy' in wanted)))
      live[REF_POLICIES] = livePolicies.map(({ name: pattern, type }) => ({ name: pattern, type }));
    const compared = env ? compare(wanted, live) : changed('(environment)', undefined, wanted);
    compared.unmanaged.push(...other);
    const writes = [];
    if (compared.diffs.some((d) => d.path !== REF_POLICIES)) {
      const body = await environmentBody(client, compared.merged, ids);
      writes.push({ method: 'PUT', path, body });
    }
    // After the PUT, which turns the list on: until then its endpoint answers 404.
    if (wanted[REF_POLICIES])
      writes.push(...refPolicyWrites(wanted[REF_POLICIES], livePolicies, path));
    sections.push(section(title, compared, writes));
  }
  const extra = [...byName.keys()].filter((name) => !(name in settings.environments));
  sections.push(section('environments', unmanagedNames(extra), []));
  return sections;
}

const unmanagedNames = (names) => ({
  diffs: [],
  unmanaged: names.map((name) => ({ path: `"${name}"`, value: '(whole entry)' })),
});

async function planRuleset({ client, base, settings }) {
  const wanted = settings.ruleset;
  const listPath = `${base}/rulesets?includes_parents=false&per_page=${PAGE}`;
  const list = await read(client, listPath, Array.isArray);
  if (list.length >= PAGE) throw new Error(`GET ${listPath} may have a second page`);

  const named = list.filter((r) => r.name === wanted.name);
  if (named.length > 1)
    throw new Error(`GET ${listPath}: ${named.length} rulesets are named "${wanted.name}"`);
  const extra = list.filter((r) => r.name !== wanted.name).map((r) => r.name);
  const others = section('rulesets', unmanagedNames(extra), []);
  const title = `ruleset "${wanted.name}"`;

  if (named.length === 0) {
    const missing = changed('(ruleset)', undefined, wanted);
    return [
      section(title, missing, [{ method: 'POST', path: `${base}/rulesets`, body: wanted }]),
      others,
    ];
  }
  const path = `${base}/rulesets/${named[0].id}`;
  const live = omit(await read(client, path), RULESET_FIELDS);
  requireReturned(wanted, live, path);
  const compared = compare(wanted, live);
  return [section(title, compared, [{ method: 'PUT', path, body: compared.merged }]), others];
}

/** Read everything and work out what differs. GETs only. */
export async function buildPlan({ client, repo, settings }) {
  const context = { client, base: `repos/${repo}`, settings };
  const sections = [
    ...(await planActions(context)),
    // Before the repository: Dependabot security updates need vulnerability alerts on.
    ...(await planSecurity(context)),
    ...(await planRepository(context)),
    ...(await planEnvironments(context)),
    ...(await planRuleset(context)),
  ];
  const labelled = (key) =>
    sections.flatMap((s) =>
      s[key].map((entry) => ({ ...entry, path: `${s.title} › ${entry.path}` })),
    );
  return {
    diffs: labelled('diffs'),
    unmanaged: labelled('unmanaged'),
    writes: sections.flatMap((s) => s.writes),
  };
}

// ------------------------------------------------------------------- report

const UNMANAGED_MAX = 100;
const clip = (text) => (text.length > UNMANAGED_MAX ? `${text.slice(0, UNMANAGED_MAX)}…` : text);
const show = (value, absent) => (value === undefined ? absent : JSON.stringify(value));
const plural = (n, noun) => `${n} ${noun}${n === 1 ? '' : 's'}`;

export function renderPlan({ repo, plan }) {
  const lines = [`GitHub settings of ${repo}`, ''];
  if (plan.unmanaged.length > 0) {
    lines.push('Unmanaged (live, not named in the files, left alone):');
    for (const { path, value } of plan.unmanaged)
      lines.push(`  ${path} = ${clip(JSON.stringify(value))}`);
    lines.push('');
  }
  if (plan.diffs.length === 0) {
    lines.push('✓ GitHub matches the files.');
    return lines.join('\n');
  }
  lines.push(`${plural(plan.diffs.length, 'difference')}:`);
  for (const { path, live, wanted } of plan.diffs) {
    lines.push(
      `  ${path}`,
      `    live:   ${show(live, '(none)')}`,
      `    wanted: ${show(wanted, '(not in the file; apply removes it)')}`,
    );
  }
  lines.push('', 'Requests apply would send:');
  for (const { method, path } of plan.writes) lines.push(`  ${method} ${path}`);
  if (plan.writes.length === 0) lines.push('  none');
  if (plan.diffs.some((d) => d.path.endsWith('› has_pages')))
    lines.push('  has_pages is not applied: change it in Settings › Pages');
  return lines.join('\n');
}

// ----------------------------------------------------------------- commands

async function write(client, writes, log) {
  let done = 0;
  for (const { method, path, body } of writes) {
    const res = await client(method, path, body);
    if (res.status < 200 || res.status > 299) {
      const reason = body && res.body?.errors ? ` ${JSON.stringify(res.body.errors)}` : '';
      throw new Error(
        `${method} ${path} answered ${describe(res)}${reason}; ` +
          `${done} of ${plural(writes.length, 'request')} went through before it`,
      );
    }
    done += 1;
    log(`✓ ${method} ${path}`);
  }
}

/** Unmanaged values that a write moved, which would mean GitHub reset something we echoed. */
function movedUnmanaged(before, after) {
  const now = new Map(after.unmanaged.map((u) => [u.path, canonical(u.value)]));
  return before.unmanaged.filter((u) => now.get(u.path) !== canonical(u.value));
}

async function apply({ client, repo, settings, plan, log }) {
  await write(client, plan.writes, log);
  const after = await buildPlan({ client, repo, settings });
  const moved = movedUnmanaged(plan, after);
  for (const { path, value } of moved)
    log(`! unmanaged ${path} changed while applying; it was ${JSON.stringify(value)}`);
  for (const { path } of after.diffs) log(`! still differs: ${path}`);
  if (after.diffs.length > 0 || moved.length > 0) return EXIT.differs;
  log('✓ GitHub now matches the files.');
  return EXIT.match;
}

function parseArgs(argv) {
  const [command, ...flags] = argv;
  const confirmed = command === 'apply' && flags.length === 1 && flags[0] === CONFIRM_FLAG;
  if (!['check', 'apply'].includes(command) || (flags.length > 0 && !confirmed))
    throw new Error(USAGE);
  return { command, confirmed };
}

/** The whole command. Returns the exit code; any failure to read or write is EXIT.error. */
export async function run({ argv, client, repo, repoRoot, log, logError }) {
  try {
    const { command, confirmed } = parseArgs(argv);
    const settings = loadSettings(repoRoot);
    const problems = validateSettings(settings);
    if (problems.length > 0) throw new Error(problems.join('\n  '));

    const plan = await buildPlan({ client, repo, settings });
    log(renderPlan({ repo, plan }));
    if (plan.diffs.length === 0) return EXIT.match;
    if (command === 'check') return EXIT.differs;
    if (!confirmed) {
      log(`\nNothing was written. To write it: pnpm repo:settings apply ${CONFIRM_FLAG}`);
      return EXIT.differs;
    }
    log('');
    return await apply({ client, repo, settings, plan, log });
  } catch (error) {
    logError(`✗ ${error.message}`);
    return EXIT.error;
  }
}

// ---------------------------------------------------------------- gh output

/** Split what `gh api --include` prints: a status line, headers, a blank line, the body. */
export function parseGhResponse(stdout) {
  const status = /^HTTP\/[\d.]+ (\d{3})/.exec(stdout)?.[1];
  if (!status) return null;
  const blank = /\r?\n\r?\n/.exec(stdout);
  const text = blank ? stdout.slice(blank.index + blank[0].length).trim() : '';
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    /* HTML on some errors; the status carries the meaning */
  }
  return { status: Number(status), body };
}
