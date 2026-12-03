/**
 * Whether Movar holds host access to the tab in front of the user. The popup and
 * the toolbar both read it to tell "Movar can't see this page" apart from "this
 * page needs a reload". A reload never fixes missing access.
 *
 * `missing` is reported only when `permissions.contains` answered `false`. A
 * check that is unavailable or throws is `unknown`, and the callers keep
 * today's reload behaviour for it.
 *
 * Verified on 2026-12-02 with a probe extension
 * (`optional_host_permissions: ['<all_urls>']` plus `<all_urls>` content
 * scripts, like Movar's Chrome and Firefox builds):
 * - Chromium 148: without the optional grant, `contains` is `false` for the
 *   origin and for `<all_urls>`, and `tab.url` is unreadable. The content script
 *   still injects and answers, so the heroes consult access only once the
 *   content script has stayed silent. The popup also reads it on a page that
 *   answered, to offer the grant there (`SiteAccessPrompt`): without it the
 *   language rules that act before a page loads don't apply.
 * - Firefox 160: after `<all_urls>` is revoked, `contains` is `false`, `tab.url`
 *   is unreadable and the content script stops answering.
 * - Safari: not run. WebKit's `permissions.contains` reads only the granted
 *   patterns (`WebExtensionContext::hasPermissions`), so it should return `false`
 *   for a site set to Ask or Deny. If it returns `true` instead, the popup falls
 *   back to the reload hero, as it did before.
 *
 * Without host access the tab URL is unreadable (the extension has no `tabs`
 * permission), so the check falls back to `<all_urls>`: Movar either has access
 * to every site or, for this tab, none it can prove.
 */
import { browser } from 'wxt/browser';

/** `granted`/`missing` come from a real `permissions.contains` answer; `unknown`
 *  means no answer (API absent, or it threw). */
export type SiteAccess = 'granted' | 'missing' | 'unknown';

/** Every site — the scope Movar asks for at onboarding and from the popup. */
const ALL_SITES = '<all_urls>';

/** `browser.permissions` is typed as always present, but the static preview and
 *  Storybook can run without it, and Safari may lack `request`. Narrow to a
 *  possibly-absent shape so those branches are real. */
type MaybePermissions =
  | {
      contains?: (p: { origins: string[] }) => Promise<boolean>;
      request?: (p: { origins: string[] }) => Promise<boolean>;
    }
  | undefined;

function permissionsApi(): MaybePermissions {
  return browser.permissions;
}

/** The match pattern for a tab: its own origin when the URL is a readable http(s)
 *  page, else every site. */
function originPattern(url: string | null): string {
  if (url == null) return ALL_SITES;
  return `${new URL(url).origin}/*`;
}

function contentScriptNeedsGrant(): boolean {
  const target = import.meta.env['BROWSER'] as string | undefined;
  return target === 'firefox' || target === 'safari';
}

/** Read whether Movar holds host access to `url` (the active tab's http(s) URL),
 *  or to every site when the URL is unreadable (`null`). */
export async function readSiteAccess(url: string | null): Promise<SiteAccess> {
  const permissions = permissionsApi();
  const contains = permissions?.contains;
  if (contains == null) return 'unknown';
  // An unreadable URL (new tab, chrome:// page, the store) is a non-web page on
  // Chromium, where the content script runs without the optional grant, so no
  // grant can help there. Only Firefox and Safari tie the script to the grant.
  if (url == null && !contentScriptNeedsGrant()) return 'unknown';
  try {
    const held = await contains.call(permissions, { origins: [originPattern(url)] });
    return held ? 'granted' : 'missing';
  } catch {
    return 'unknown';
  }
}

/** Whether this browser can raise the native host-access prompt. False on Safari,
 *  where access is granted in Safari's own settings, and wherever the API is
 *  absent. */
export function canRequestSiteAccess(): boolean {
  if (import.meta.env['BROWSER'] === 'safari') return false;
  return permissionsApi()?.request != null;
}

/** Ask for host access through the browser's native prompt: to `url`'s origin
 *  when given (the popup's "This site"), else to every site. `<all_urls>` is
 *  declared optional, so any origin inside it can be requested on its own.
 *  Resolves `true` only when the grant landed. Must run inside a user gesture. */
export async function requestSiteAccess(url: string | null = null): Promise<boolean> {
  const permissions = permissionsApi();
  const request = permissions?.request;
  if (request == null) return false;
  try {
    return await request.call(permissions, { origins: [originPattern(url)] });
  } catch {
    return false;
  }
}

/** Hosts where the user pressed "Deny" on the popup's site-access prompt.
 *  `storage.local`, not sync: host access is granted per browser profile, so a
 *  refusal on one device says nothing about another. */
const ACCESS_PROMPT_DECLINED_KEY = 'movar:accessPromptDeclined';

async function declinedHosts(): Promise<string[]> {
  const local = await browser.storage.local.get(ACCESS_PROMPT_DECLINED_KEY);
  const raw: unknown = local[ACCESS_PROMPT_DECLINED_KEY];
  return Array.isArray(raw) ? raw.filter((h): h is string => typeof h === 'string') : [];
}

/** Whether the user turned down the site-access prompt on `host`. */
export async function isAccessPromptDeclined(host: string): Promise<boolean> {
  return (await declinedHosts()).includes(host);
}

/** Stop offering the site-access prompt on `host`. Other sites still ask, the
 *  same scope as "This site". */
export async function declineAccessPrompt(host: string): Promise<void> {
  const hosts = await declinedHosts();
  if (hosts.includes(host)) return;
  await browser.storage.local.set({ [ACCESS_PROMPT_DECLINED_KEY]: [...hosts, host] });
}
