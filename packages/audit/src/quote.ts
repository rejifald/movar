/**
 * How a finding quotes the audited site. Every value a page supplies — a tag, an
 * href, a label — reaches a summary through here, so the length of a report does
 * not follow the length of what a page wrote.
 */

/** Long enough for any real tag or label. */
export const MAX_QUOTED_CHARS = 200;

/**
 * URLs get more: percent-encoded Cyrillic takes six characters a letter, and a
 * cut inside an escape leaves an address nobody can open.
 */
export const MAX_QUOTED_URL_CHARS = 2000;

/** How many values a list in one summary names before it counts the rest. */
export const MAX_QUOTED_VALUES = 10;

/** A UTF-16 high surrogate: the first half of a pair a cut must not split. */
const TRAILING_HIGH_SURROGATE = /[\uD800-\uDBFF]$/u;

/** The value, cut at `max` characters and marked with `…` when it was longer. */
export function quoted(value: string, max: number = MAX_QUOTED_CHARS): string {
  if (value.length <= max) return value;
  // `u` mode reads a whole pair as one code point, so this matches a lone half only.
  return `${value.slice(0, max).replace(TRAILING_HIGH_SURROGATE, '')}…`;
}

/** {@link quoted}, at the length an address is allowed. */
export function quotedUrl(value: string): string {
  return quoted(value, MAX_QUOTED_URL_CHARS);
}

/** The first values, each {@link quoted}, and a count of those left out. */
export function quotedList(values: Iterable<string>, max: number = MAX_QUOTED_CHARS): string {
  const all = [...values];
  const named = all.slice(0, MAX_QUOTED_VALUES).map((value) => quoted(value, max));
  const rest = all.length - named.length;
  return rest > 0 ? `${named.join(', ')} and ${rest} more` : named.join(', ');
}

/** {@link quotedList} of addresses. */
export function quotedUrlList(values: Iterable<string>): string {
  return quotedList(values, MAX_QUOTED_URL_CHARS);
}
