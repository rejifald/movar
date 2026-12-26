/**
 * Is this document Cloudflare's "checking your browser" challenge? It is the
 * site's bot gate, served on the site's own URL (so no `excludeMatches` pattern
 * can name it), and a visitor who can't use it can't reach the site. Movar
 * leaves it alone.
 *
 * The page says so in `window._cf_chl_opt`, which a content script's isolated
 * world can't read, and in a `cf-mitigated` response header, which it can't
 * read either. So the signature is what the DOM holds. Ordinary pages behind
 * Cloudflare also load scripts from `/cdn-cgi/challenge-platform/` (JavaScript
 * Detections, Turnstile), so only what the challenge alone has counts:
 *
 *  - the inline script that sets the challenge up, which is in the served HTML.
 *    Matched from its first character, so a page that quotes it doesn't;
 *  - the `chl_page` orchestrator that script adds, in case the page's own code
 *    removes the inline script.
 *
 * Asked on every apply pass of every page, hence no scan of script bodies: two
 * narrow queries, and a test anchored to the start of each match.
 */
const ORCHESTRATOR_SELECTOR =
  'script[src^="/cdn-cgi/challenge-platform/"][src*="/orchestrate/chl_page/"]';

const SETUP_SCRIPT_START = /^\s*\(function\(\)\s*\{\s*window\._cf_chl_opt\s*=/;

export function isCloudflareChallenge(doc: Document): boolean {
  if (doc.querySelector(ORCHESTRATOR_SELECTOR) !== null) return true;
  return [...doc.querySelectorAll<HTMLScriptElement>('body > script:not([src])')].some((script) =>
    SETUP_SCRIPT_START.test(script.text),
  );
}
