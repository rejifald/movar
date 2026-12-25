/**
 * Locale autodetect + host/404 middleware for movar.fyi.
 *
 * Cloudflare Pages Function that intercepts every request and handles three
 * concerns, in order:
 *
 * 1. Host canonicalisation — requests to www.movar.fyi are 301-redirected to
 *    the apex movar.fyi host (same path + query) so www never serves
 *    duplicate content alongside the canonical apex host.
 * 2. Locale autodetect — 302-redirects English canonical paths to their
 *    matching /uk/ page when the visitor's Accept-Language header prefers
 *    Ukrainian, and adds a `Vary: Accept-Language` header to **both** that
 *    redirect and the served EN response. Requests for static assets, the
 *    already-/uk/-prefixed pages, and any path without an EN canonical entry
 *    pass straight through to concern 3.
 * 3. Localized 404 — Cloudflare Pages serves a single custom 404 page (the
 *    English /404.html) for every unmatched route, including under /uk/.
 *    When a /uk/* request 404s, this middleware fetches the built Ukrainian
 *    404 page (/uk/404/, which itself returns 200) and returns its body
 *    with a 404 status instead.
 *
 * Add to the MIRRORED_PAGES set whenever a new EN page gains a UK counterpart
 * in src/pages/. A missing entry means the EN URL still works but never
 * auto-redirects, which is silent breakage rather than a loud failure — so
 * `scripts/check-locale-redirects.mts` (`pnpm check:locale-redirects`, run in
 * CI and `pnpm validate`) enumerates src/pages/ and fails when a mirrored page
 * is missing from the set.
 *
 * Locally: `pnpm --filter @movar/marketing build && cd apps/marketing &&
 * pnpm exec wrangler pages dev dist` then curl with -H 'Accept-Language: uk'.
 */

/** Cloudflare Pages' static-asset binding — used to fetch the built /uk/404. */
interface PagesAssets {
  fetch(input: Request | URL): Promise<Response>;
}

interface PagesContext {
  request: Request;
  next: () => Promise<Response>;
  env: { ASSETS: PagesAssets };
}

// An allowlist, not a lookup table — and the allowlist is the load-bearing
// half. A miss means "leave this request alone", which is what keeps
// `/_astro/*`, `/og/*`, `/screenshots/*`, `/robots.txt`, `/sitemap-index.xml`
// and the favicons out of the redirect entirely.
//
// That matters more than it looks. A built `/uk/` page loads its CSS, its JS
// and its icons from root-absolute paths (`/_astro/…`, `/icon-32.png`) — not
// `/uk/`-prefixed ones — and those subresource requests carry the visitor's
// `Accept-Language: uk` just like the navigation did. Redirecting by prefix
// instead of by membership would 302 every stylesheet and script of the
// Ukrainian site into a 404 and serve it unstyled, to exactly the readers this
// feature exists for.
//
// Paths are canonical EN routes as `onRequest` normalises them: no trailing
// slash, `/` for the home page. Deriving the set is impossible here — this is a
// Pages Function, deployed separately from the Astro build, with no access to
// src/pages/ at runtime — so `scripts/check-locale-redirects.mts` enumerates
// src/pages/ at build time and fails when the two disagree. Exported for that
// guard; Cloudflare Pages only looks for `onRequest*`, so it is inert at the edge.
export const MIRRORED_PAGES: ReadonlySet<string> = new Set([
  '/',
  '/install',
  '/privacy',
  '/transparency',
  '/why-this-happens',
  '/how-movar-works',
  '/why-not-ai',
  '/changelog',
  '/for-ukrainian',
  '/uninstall',
]);

/**
 * The `/uk/` twin of an EN canonical path. Computed, not tabulated: the mapping
 * is mechanical, and a hand-written target is a typo waiting to happen.
 *
 * The trailing slash is part of the contract, not cosmetics — it is the form
 * Cloudflare Pages serves directly for an Astro-built directory route. Sending
 * a visitor to `/uk/privacy` would 308 them on to `/uk/privacy/`, doubling the
 * redirect they see.
 */
export function ukCounterpart(path: string): string {
  return path === '/' ? '/uk/' : `/uk${path}/`;
}

interface ParsedTag {
  primary: string;
  q: number;
}

/**
 * Parse an Accept-Language header into primary subtags in user-preference
 * order. Honours q-values; missing q defaults to 1. Bad q-values fall back
 * to 1 so we degrade to "best effort" rather than dropping the entry.
 *
 *   "uk-UA,uk;q=0.9,en-US;q=0.8,en;q=0.7"  →  ['uk', 'uk', 'en', 'en']
 */
/**
 * One `uk-UA;q=0.9` range, reduced to its primary subtag and weight — or `null`
 * when it names nothing usable (empty entry, or an explicit `q=0`, which is the
 * header's way of saying "not this one").
 */
/**
 * A range's `q=` weight. Missing defaults to 1, and so does a malformed one —
 * we degrade to "best effort" rather than dropping an entry the visitor meant.
 */
function qualityOf(params: readonly string[]): number {
  const qParam = params.find((p) => p.trim().startsWith('q='));
  if (!qParam) return 1;
  const parsed = Number.parseFloat(qParam.trim().slice(2));
  return Number.isFinite(parsed) ? parsed : 1;
}

function parseLanguageRange(part: string): ParsedTag | null {
  const [rawTag, ...params] = part.trim().split(';');
  if (!rawTag) return null;
  const primary = rawTag.toLowerCase().split('-')[0];
  if (!primary) return null;
  const q = qualityOf(params);
  return q > 0 ? { primary, q } : null;
}

function preferredPrimaryTags(header: string | null): string[] {
  if (!header) return [];
  const parsed: ParsedTag[] = [];
  for (const part of header.split(',')) {
    const tag = parseLanguageRange(part);
    if (tag) parsed.push(tag);
  }
  parsed.sort((a, b) => b.q - a.q);
  return parsed.map((entry) => entry.primary);
}

/**
 * Did the visitor ask for Ukrainian above English? We only redirect when uk
 * appears first; if the user explicitly prefers en over uk, we stay on EN.
 * Any visitor without uk in their list keeps the EN default.
 */
function prefersUkrainian(header: string | null): boolean {
  for (const tag of preferredPrimaryTags(header)) {
    if (tag === 'uk') return true;
    if (tag === 'en') return false;
  }
  return false;
}

/** Append Accept-Language to the response's Vary header without duplicating it. */
function markVaryAcceptLanguage(response: Response): Response {
  const merged = new Response(response.body, response);
  const tokens = new Set(
    (merged.headers.get('Vary') ?? '')
      .split(',')
      .map((token) => token.trim())
      .filter(Boolean),
  );
  tokens.add('Accept-Language');
  merged.headers.set('Vary', [...tokens].join(', '));
  return merged;
}

/**
 * Canonicalise www → apex host, preserving path + query, so search engines
 * and browsers converge on one canonical URL instead of indexing the same
 * content on two hosts. Returns null for any non-www host.
 */
function apexRedirect(url: URL): Response | null {
  if (url.hostname !== 'www.movar.fyi') return null;
  // Set the host on a copy of the URL. Resolving the path against the apex would
  // read a path that starts with `//` as another host.
  const apexUrl = new URL(url);
  apexUrl.protocol = 'https:';
  apexUrl.port = '';
  apexUrl.hostname = 'movar.fyi';
  return Response.redirect(apexUrl.toString(), 301);
}

/**
 * Cloudflare Pages ships a single custom 404 (the English /404.html) for every
 * unmatched route. When a /uk/* request 404s, swap in the built Ukrainian
 * /uk/404 page (which itself returns 200, so this can't loop) with a 404
 * status. Any other response passes through untouched.
 */
async function localizeUk404(response: Response, url: URL, assets: PagesAssets): Promise<Response> {
  if (response.status !== 404 || !url.pathname.startsWith('/uk/')) return response;
  const uk404 = await assets.fetch(new URL('/uk/404/', url.origin));
  return new Response(uk404.body, { status: 404, headers: uk404.headers });
}

/**
 * Serve the /uk/ counterpart when the visitor prefers Ukrainian, otherwise
 * serve EN — and mark **both** outcomes Accept-Language-dependent for shared
 * caches, so they never hand one visitor's language to the next.
 *
 * The redirect needs `Vary` at least as much as the EN body does. Without it a
 * shared cache stores `GET /` → `302 /uk/` and replays that redirect to every
 * later visitor behind the same edge, including English speakers — the site
 * honours `Accept-Language` perfectly and still breaks for real users. Found by
 * `core/serving-vary-missing` in `@movar/audit`, which is what that rule is for.
 */
async function localeResponse(
  context: PagesContext,
  url: URL,
  ukTarget: string,
): Promise<Response> {
  if (prefersUkrainian(context.request.headers.get('accept-language'))) {
    const redirect = new URL(ukTarget, url.origin);
    redirect.search = url.search;
    return markVaryAcceptLanguage(Response.redirect(redirect.toString(), 302));
  }
  return markVaryAcceptLanguage(await context.next());
}

export async function onRequest(context: PagesContext): Promise<Response> {
  const url = new URL(context.request.url);

  const toApex = apexRedirect(url);
  if (toApex) return toApex;

  // Normalise trailing slash so /privacy and /privacy/ hit the same entry.
  const path = url.pathname === '/' ? '/' : url.pathname.replace(/\/+$/, '');

  // Outside the EN canonical set (assets, /uk/*, unknown paths): fall through
  // to the static server, localizing the 404 for /uk/* misses.
  if (!MIRRORED_PAGES.has(path)) {
    return localizeUk404(await context.next(), url, context.env.ASSETS);
  }

  return localeResponse(context, url, ukCounterpart(path));
}
