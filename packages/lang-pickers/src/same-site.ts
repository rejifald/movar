import { normalizeLanguageCode } from '@movar/lang-detect';

/** Leading host labels that name a *variant* of a site rather than a site. */
const VARIANT_LABELS = new Set(['www', 'm', 'mobile']);

/** `uk`, or a language with its region: `uk-ua`. */
function isLanguageLabel(label: string): boolean {
  return normalizeLanguageCode(label.replace(/-[a-z]{2}$/, '')) !== null;
}

/** Shared suffixes that hold unrelated registrants (`com.ua`, `co.uk`). Peeling
 *  a label down to one of these would leave a suffix, not a site. */
const SHARED_SUFFIX = /^(?:com?|org|net|gov|edu|ac|in)\.[a-z]{2}$/;

/** A site name is at least `name.tld`. */
const MIN_SITE_LABELS = 2;

/** `ru.shop.example.com`, `www.shop.example.com` → `shop.example.com`. */
function siteName(hostname: string): string {
  let labels = hostname.toLowerCase().replace(/\.$/, '').split('.');
  while (labels.length > MIN_SITE_LABELS) {
    const [first = '', ...rest] = labels;
    if (!VARIANT_LABELS.has(first) && !isLanguageLabel(first)) break;
    if (SHARED_SUFFIX.test(rest.join('.'))) break;
    labels = rest;
  }
  return labels.join('.');
}

function parse(href: string): URL | null {
  try {
    return new URL(href);
  } catch {
    return null;
  }
}

/**
 * True when both URLs belong to one site: the same host once leading language
 * and `www`/`m` labels are set aside, so `ru.example.com` → `ua.example.com` and
 * `www.example.com` → `uk.example.com` both hold.
 *
 * Deliberately narrower than "same registrable domain". Two arbitrary siblings
 * (`alice.example.com`, `bob.example.com`) can belong to different people on any
 * host that gives out subdomains, and telling those hosts apart needs the Public
 * Suffix List. A language switch only ever swaps a language label, so comparing
 * everything else exactly needs no list. Fails closed on an unparseable URL.
 */
export function isSameSiteUrl(a: string, b: string): boolean {
  const [left, right] = [parse(a), parse(b)];
  if (left === null || right === null || left.hostname === '') return false;
  return siteName(left.hostname) === siteName(right.hostname);
}
