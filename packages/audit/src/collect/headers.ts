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
 * The name one `Set-Cookie` value sets, without what it sets it to. Never split
 * at a comma, which a cookie's own value may hold.
 */
export function cookieName(cookie: string): string {
  const pair = cookie.split(';', 1)[0] ?? '';
  const equals = pair.indexOf('=');
  return equals === -1 ? WITHHELD : `${pair.slice(0, equals).trim()}=${WITHHELD}`;
}

/**
 * The names in several `Set-Cookie` values already joined by commas, as a
 * WebView hands them over. A comma starts a new cookie only once the one before
 * it has reached its attributes: until then it may belong to the value, so a
 * cookie without attributes takes the next one with it.
 */
function cookieNames(joined: string): string {
  const cookies: string[] = [];
  let current: string | null = null;
  for (const piece of joined.split(/,(?=\s*[^\s,;=]+=)/u)) {
    if (current === null) current = piece;
    else if (current.includes(';')) {
      cookies.push(current);
      current = piece;
    } else current = `${current},${piece}`;
  }
  if (current !== null) cookies.push(current);
  return cookies.map((cookie) => cookieName(cookie)).join(', ');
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
