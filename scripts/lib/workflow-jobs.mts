/**
 * Reads jobs out of a GitHub workflow's source, for the guards. String work on
 * purpose: the repo has no YAML parser dependency. Self-test:
 * `pnpm test:workflow-jobs`.
 */

/** Source without comments, so prose about a key or a command is not one. A `#`
 *  inside a quoted scalar starts no comment. */
export const withoutComments = (source: string): string =>
  source.replaceAll(
    /(?<=^|[\s{[,:])("(?:\\.|[^"\\\n])*"|'[^'\n]*')|(?:^|\s)#.*$/gm,
    (_match, quoted: string | undefined) => quoted ?? '',
  );

/** A value without the quotes around it. */
export const unquoted = (value: string): string => value.trim().replaceAll(/^(['"])(.*)\1$/g, '$2');

/** The job a line is the header of, in any spelling of the key (`build:`,
 *  `"build":`, `build :`), and what the line gives it inline (`build: { … }`). */
function jobHeader(line: string): { name: string; inline: string } | undefined {
  const found = /^ {2}(['"]?)([A-Za-z0-9_-]+)\1\s*:(?=\s|$)/.exec(line);
  if (found === null) return undefined;
  return { name: found[2] ?? '', inline: withoutComments(line.slice(found[0].length)).trim() };
}

/** Where the top-level `jobs:` key is; -1 without one. */
const jobsLine = (lines: string[]): number =>
  lines.findIndex((line) => /^(['"]?)jobs\1\s*:\s*(?:#.*)?$/.test(line));

/** Everything above `jobs:`: what every job inherits. */
export function workflowHeader(source: string): string {
  const lines = source.split('\n');
  return lines.slice(0, Math.max(jobsLine(lines), 0)).join('\n');
}

/** Every job name in a workflow, in file order. `jobs:` is the last top-level
 *  key, so two-space-indented keys after it are job headers. */
export function jobNames(source: string): string[] {
  const lines = source.split('\n');
  const start = jobsLine(lines);
  if (start === -1) return [];
  return lines.slice(start + 1).flatMap((line) => jobHeader(line)?.name ?? []);
}

/** Extract the YAML block (job body) for `jobName` from the `jobs:` map: what its
 *  header line gives it inline, then every line up to (but not including) the next
 *  two-space-indented `  <key>:` sibling. */
export function jobBody(source: string, jobName: string): string | null {
  const lines = source.split('\n');
  const headerIndex = lines.findIndex((line) => jobHeader(line)?.name === jobName);
  if (headerIndex === -1) return null;
  const rest = lines.slice(headerIndex + 1);
  // A sibling job header is a non-comment line indented exactly two spaces.
  const end = rest.findIndex((line) => /^ {2}\S/.test(line) && !line.trimStart().startsWith('#'));
  const inline = jobHeader(lines[headerIndex] ?? '')?.inline;
  const block = end === -1 ? rest : rest.slice(0, end);
  return (inline ? [inline, ...block] : block).join('\n');
}

/** Every `permissions:` value directly under `indent`, inline or as a block. */
function permissionsAt(source: string, indent: string): string[] {
  const block = new RegExp(
    String.raw`^${indent}(['"]?)permissions\1\s*:.*(?:\n${indent} +.*)*`,
    'gm',
  );
  return source.match(block) ?? [];
}

/** True when the job's token can write: by its own `permissions:`, else by those
 *  of the workflow `header`. None declared means the repository default, `read`
 *  (.github/settings). */
export function jobCanWrite(header: string, body: string): boolean {
  // A job written in braces has no indented keys: all of it is read.
  const inBraces = /^(?:&\S+\s+)?\{/.test(body);
  const inline = /\bpermissions\b/.test(body) ? [body] : [];
  const own = inBraces ? inline : permissionsAt(body, ' '.repeat(4));
  const permissions = own.length > 0 ? own : permissionsAt(header, '');
  return /\bwrite(?:-all)?\b/.test(permissions.join('\n'));
}

/** Where a command or an action starts: after white space, or after the quote that
 *  opens a `run:` or `uses:` value. A quote elsewhere is prose about a command. */
const COMMAND_START = String.raw`(?:^|\s|(?:run|uses)['"]?\s*:\s*['"])`;
const PNPM = new RegExp(String.raw`${COMMAND_START}pnpm(?=\/action-setup@|[\s'"},\]]|$)`, 'm');
const INSTALL = new RegExp(
  String.raw`${COMMAND_START}(?:npm|yarn|bun)\s(?:.*\s)?(?:install|i|ci|add)(?=[\s'"},\]]|$)`,
  'm',
);
const LOCAL_ACTION =
  /(?:^|[\s{[,])(?:(['"])uses\1\s*:\s*|uses\s*:\s+)['"]?\.\/(?!\.github\/workflows\/)/m;

/** Runs npm dependencies: any pnpm use (it installs on its own when it has to), an
 *  npm or yarn install, or a local action, whose steps the guard does not read.
 *  A locked tool from `.github/tools` is the exception. */
export function runsDependencies(body: string): boolean {
  const steps = body.replaceAll(/npm ci --ignore-scripts --prefix \.github\/tools\/\S+/g, '');
  return PNPM.test(steps) || INSTALL.test(steps) || LOCAL_ACTION.test(steps);
}

/** What a job gives `key` at its own level (four spaces), without comments: the
 *  rest of the line and the deeper lines under it. Undefined without the key. */
function jobKey(body: string, key: string): { inline: string; block: string[] } | undefined {
  const lines = withoutComments(body).split('\n');
  const pair = new RegExp(String.raw`^ {4}(['"]?)${key}\1\s*:`);
  const index = lines.findIndex((line) => pair.test(line));
  if (index === -1) return undefined;
  const rest = lines.slice(index + 1);
  const end = rest.findIndex((line) => /^ {0,4}\S/.test(line) && !/^ {4}- /.test(line));
  return {
    inline: (lines[index] ?? '').replace(pair, '').trim(),
    block: (end === -1 ? rest : rest.slice(0, end)).map((line) => line.trim()).filter(Boolean),
  };
}

/** The name of the environment a job runs in, written inline or as `name:`. */
export function jobEnvironment(body: string): string | undefined {
  const found = jobKey(body, 'environment');
  if (found === undefined) return undefined;
  const name = found.block.find((line) => line.startsWith('name:'))?.slice('name:'.length);
  return unquoted(found.inline || (name ?? ''));
}

/** The jobs a job needs, written as one name, a flow list or a block list. */
export function jobNeeds(body: string): string[] {
  const found = jobKey(body, 'needs');
  if (found === undefined) return [];
  const items = found.inline
    ? found.inline.replaceAll(/^\[|\]$/g, '').split(',')
    : found.block.map((line) => line.replace(/^- /, ''));
  return items.map(unquoted).filter(Boolean);
}

/** The conditions that must all hold for a job to run: its `if:` split at each
 *  `&&`, on one line or folded. An `||` anywhere means no condition has to hold,
 *  so the whole expression stays one condition. */
export function jobConditions(body: string): string[] {
  const found = jobKey(body, 'if');
  if (found === undefined) return [];
  const inline = /^[>|][+-]?$/.test(found.inline) ? '' : found.inline;
  const expression = [inline, ...found.block]
    .join(' ')
    .trim()
    .replace(/^\$\{\{\s*(.*?)\s*\}\}$/, '$1');
  return expression.includes('||') ? [expression] : expression.split(/\s*&&\s*/);
}
