/**
 * What a built extension package may contain, as pure checks. `wxt.config.ts` runs
 * them on every build's emitted files and before every zip; they live here so
 * `package-guards.test.ts` can show each one a package it must refuse.
 */

/**
 * The names of the browser APIs that open a connection. Names, not calls:
 * `const f = fetch`, `globalThis['fetch']` and `self.WebSocket` reach the network
 * as well as `fetch(` does. `scanForEgress` (`scripts/lib/promises.mts`) holds the
 * source to the same names.
 *
 * A list of names is evidence, not proof. It does not see a name assembled at
 * run time, or a request the browser makes for an element or a navigation.
 */
const EGRESS_NAME =
  /(?<![\w$])fetch(?:Later)?(?![\w$])|XMLHttpRequest|sendBeacon|WebSocket|EventSource|WebTransport|RTCPeerConnection|importScripts|\bnew\s+Image\b/;

/** Every match of `pattern`, as `offset: …context…`. Minified output is one long
 *  line, so the offset and the code around it are what identify a hit. */
function hitsOf(source: string, pattern: RegExp): string[] {
  return [...source.matchAll(new RegExp(pattern.source, 'g'))].map(({ index }) => {
    const context = source.slice(Math.max(0, index - 90), index + 90).replaceAll(/\s+/g, ' ');
    return `${index}: …${context}…`;
  });
}

/** Every network API named in one emitted file. */
export const findEgress = (source: string): string[] => hitsOf(source, EGRESS_NAME);

/** Every use of `setUninstallURL` in one emitted file, except a `typeof … ===`
 *  check that the browser has it. */
export const findUninstallHooks = (source: string): string[] =>
  hitsOf(source, /setUninstallURL(?!\s*[!=]==?)/);

/** The access a manifest asks for. */
export interface ManifestAccess {
  permissions?: string[];
  optional_permissions?: string[];
  host_permissions?: string[];
  optional_host_permissions?: string[];
}

/** The permissions of every build, each justified in `deployment-checklist.md`. */
const PERMISSIONS = ['storage', 'declarativeNetRequest', 'alarms'];
const ALL_SITES = ['<all_urls>'];

/**
 * Where the emitted manifest asks for other access than Movar documents. It reads
 * the manifest the browser will read, so a permission added for one browser, as an
 * optional one or by a build hook counts like one in the manifest literal. Asking
 * for every site at install, where it should be optional, is a difference too.
 */
export function manifestAccessProblems(
  manifest: ManifestAccess,
  build: { requiresHostAccess: boolean; nativeMessaging: boolean },
): string[] {
  const expected: Required<ManifestAccess> = {
    permissions: build.nativeMessaging ? [...PERMISSIONS, 'nativeMessaging'] : PERMISSIONS,
    optional_permissions: [],
    host_permissions: build.requiresHostAccess ? ALL_SITES : [],
    optional_host_permissions: build.requiresHostAccess ? [] : ALL_SITES,
  };
  return (Object.keys(expected) as (keyof ManifestAccess)[]).flatMap((field) => {
    const want = expected[field].toSorted().join(', ');
    const got = (manifest[field] ?? []).toSorted().join(', ');
    return got === want ? [] : [`${field} is [${got}], expected [${want}]`];
  });
}

/** Why a build made under `env` must not become a store package, if it must not. */
export function unpublishableBuild(env: Record<string, string | undefined>): string | undefined {
  if (env['MOVAR_PREVIEW'] === '1') {
    return 'MOVAR_PREVIEW=1 inlines the preview shim into the popup and options pages. Unset it first.';
  }
  if (env['MOVAR_E2E'] === '1') {
    return 'MOVAR_E2E=1 requires access to every site at install and adds a test-only crash probe. Unset it first.';
  }
  return undefined;
}
