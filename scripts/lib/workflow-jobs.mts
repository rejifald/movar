/**
 * Reads jobs out of a GitHub workflow's source, for the guards. String work on
 * purpose: the repo has no YAML parser dependency. Self-test:
 * `pnpm test:workflow-jobs`.
 */

/** Source without comments, so prose about a key or a command is not one. */
export const withoutComments = (source: string): string => source.replaceAll(/(?:^|\s)#.*$/gm, '');

/** The job a line is the header of: `  build:`, a trailing comment allowed. */
function jobHeader(line: string): string | undefined {
  return /^ {2}([A-Za-z0-9_-]+):\s*(?:#.*)?$/.exec(line)?.[1];
}

/** Every job name in a workflow, in file order. `jobs:` is the last top-level
 *  key, so two-space-indented keys after it are job headers. */
export function jobNames(source: string): string[] {
  const lines = source.split('\n');
  const start = lines.indexOf('jobs:');
  if (start === -1) return [];
  return lines.slice(start + 1).flatMap((line) => jobHeader(line) ?? []);
}

/** Extract the YAML block (job body) for `jobName` from the `jobs:` map: every
 *  line after `  <jobName>:` up to (but not including) the next two-space-indented
 *  `  <key>:` sibling. */
export function jobBody(source: string, jobName: string): string | null {
  const lines = source.split('\n');
  const headerIndex = lines.findIndex((line) => jobHeader(line) === jobName);
  if (headerIndex === -1) return null;
  const rest = lines.slice(headerIndex + 1);
  // A sibling job header is a non-comment line indented exactly two spaces.
  const end = rest.findIndex((line) => /^ {2}\S/.test(line) && !line.trimStart().startsWith('#'));
  return (end === -1 ? rest : rest.slice(0, end)).join('\n');
}

const unquoted = (value: string): string => value.trim().replaceAll(/^(['"])(.*)\1$/g, '$2');

/** What a job gives `key` at its own level (four spaces), without comments: the
 *  rest of the line and the deeper lines under it. Undefined without the key. */
function jobKey(body: string, key: string): { inline: string; block: string[] } | undefined {
  const lines = withoutComments(body).split('\n');
  const index = lines.findIndex((line) => line.startsWith(`    ${key}:`));
  if (index === -1) return undefined;
  const rest = lines.slice(index + 1);
  const end = rest.findIndex((line) => /^ {0,4}\S/.test(line) && !/^ {4}- /.test(line));
  return {
    inline: (lines[index] ?? '').slice(`    ${key}:`.length).trim(),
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
