/**
 * The response headers as a bundle keeps them.
 *
 * A report is made to be published, and a response can describe whoever asked:
 * a session cookie, an address, a location. So every header keeps its name, and
 * only the values below, which describe the resource, are kept.
 *
 * Browser-safe: the Node and WebView collectors both go through here.
 */

/** Headers whose values describe the resource rather than the visitor. */
const KEPT_VALUES: ReadonlySet<string> = new Set([
  'age',
  'cache-control',
  'cf-mitigated',
  'content-encoding',
  'content-language',
  'content-length',
  'content-location',
  'content-type',
  'date',
  'expires',
  'last-modified',
  'link',
  'location',
  'server',
  'strict-transport-security',
  'vary',
  'x-robots-tag',
]);

/** Stands where a value was. */
const WITHHELD = '(withheld)';

/**
 * The names a `Set-Cookie` value sets, without what it sets them to. Several
 * cookies arrive joined by commas; the comma inside an `Expires` date is not
 * followed by a `name=`.
 */
function cookieNames(value: string): string {
  return value
    .split(/,(?=\s*[^\s,;=]+=)/u)
    .map((cookie) => {
      const [name = '', ...rest] = cookie.split(';', 1)[0]?.split('=') ?? [];
      return rest.length === 0 ? WITHHELD : `${name.trim()}=${WITHHELD}`;
    })
    .join(', ');
}

function publishedValue(name: string, value: string): string {
  if (name === 'set-cookie') return cookieNames(value);
  return KEPT_VALUES.has(name) ? value : WITHHELD;
}

/** A header map, lower-cased by name, fit to be stored in `Evidence`. */
export function publishableHeaders(
  headers: Readonly<Record<string, string>>,
): Readonly<Record<string, string>> {
  return Object.fromEntries(
    Object.entries(headers).map(([name, value]) => [name, publishedValue(name, value)]),
  );
}
