/** Second-level names that many owners share, as in `com.ua` or `co.uk`. */
const SHARED_SUFFIX = /^(?:ac|co|com|edu|gov|in|net|org)\.[a-z]{2}$/;
const DIGITS_ONLY = /^\d+$/;
/** `name.tld`. */
const SITE_LABELS = 2;
/** `name.com.ua`. */
const SHARED_SUFFIX_SITE_LABELS = 3;

/**
 * The site a hostname belongs to: its last two labels, or three under a shared
 * suffix. IP addresses and single-label hosts are their own site. A guess
 * without the public suffix list, good enough for sharing out the correction log.
 */
export function siteKey(hostname: string): string {
  const labels = hostname.split('.').filter((label) => label !== '');
  if (DIGITS_ONLY.test(labels.at(-1) ?? '')) return hostname;
  const suffix = labels.slice(-SITE_LABELS).join('.');
  const kept = SHARED_SUFFIX.test(suffix) ? SHARED_SUFFIX_SITE_LABELS : SITE_LABELS;
  return labels.slice(-kept).join('.');
}
