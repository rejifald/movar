/*
 * Shared install-target resolution for the two places that send a visitor to
 * get Movar: the hero CTA (DownloadButtons) and the header's "Download" nav
 * link. Both detect the visitor's browser client-side and point at the same
 * marketplace, so the store config and detection live here once instead of
 * drifting between components.
 */

type StoreId = 'chrome' | 'firefox' | 'safari' | 'safari-ios';
export type BrowserId = 'chrome' | 'edge' | 'firefox' | 'opera' | 'brave' | 'safari' | 'safari-ios';

export interface Store {
  href: string;
  /** ISO date the listing went live, or null while it's still pending. */
  liveAt: string | null;
}

// Universal fallback for visitors on a browser we don't recognise (Tor,
// mobile in-app browsers, niche/private builds). Also the SSR href so both
// surfaces have a working destination before the script runs.
export const FALLBACK_HREF = 'https://github.com/rejifald/movar/releases';

const stores: Record<StoreId, Store> = {
  chrome: {
    href: 'https://chromewebstore.google.com/detail/movar/bagafijhbhalglmeecicebmgaebipdgi',
    liveAt: '2026-06-03',
  },
  // AMO redirects no-locale URLs to the visitor's preferred locale, so
  // both the en and uk pages share one link.
  firefox: { href: 'https://addons.mozilla.org/firefox/addon/movar/', liveAt: '2026-06-01' },
  // Locale-neutral App Store link: the bare app-id URL lets Apple geolocate the
  // storefront/language, so the en and uk pages share one link (no /ua/ or ?l=uk).
  // macOS shipped first; the iOS/iPadOS build sits on the SAME listing (shared
  // bundle id fyi.movar.safari), so 'safari-ios' below reuses this URL — there is
  // no separate iOS App Store link.
  safari: { href: 'https://apps.apple.com/app/id6779282071', liveAt: '2026-06-30' },
  // iOS/iPadOS: cleared Apple review and went live on the shared listing with the
  // v1.3.0 submission, so it now points at the same id6779282071 URL as macOS.
  'safari-ios': { href: 'https://apps.apple.com/app/id6779282071', liveAt: '2026-07-12' },
};

// Edge, Opera and Brave install Chromium extensions from the Chrome Web Store,
// so they reuse the chrome listing as the marketplace truth while each keeps
// its own user-facing label. Edge is an INTERIM bridge: its native Edge Add-ons
// listing is still pending (the release pipeline already submits there), so
// until that goes live we route Edge users to the CWS listing — Edge installs
// it behind a one-time "Allow extensions from other stores" prompt, which the
// /install guide's Edge note explains. When the native listing is live, add an
// `edge` entry back to `stores` (liveAt: null until it clears review, which
// re-lights the "Soon" chip) and point this back at 'edge'.
const browserStore: Record<BrowserId, StoreId> = {
  chrome: 'chrome',
  edge: 'chrome',
  firefox: 'firefox',
  opera: 'chrome',
  brave: 'chrome',
  safari: 'safari',
  'safari-ios': 'safari-ios',
};

export const perBrowser: Record<BrowserId, Store> = {
  chrome: stores[browserStore.chrome],
  edge: stores[browserStore.edge],
  firefox: stores[browserStore.firefox],
  opera: stores[browserStore.opera],
  brave: stores[browserStore.brave],
  safari: stores[browserStore.safari],
  'safari-ios': stores[browserStore['safari-ios']],
};

/*
 * Browsers where the marketplace page ALONE leaves the visitor stranded, so the
 * install CTA also hands its own tab off to the /install guide (see
 * ./install-handoff for the mechanics).
 *
 * The dividing line is whether anything else ever teaches the post-install
 * steps:
 * - chrome / brave / opera / firefox — installing pops the extension's own
 *   first-run onboarding (apps/extension/src/entrypoints/background.ts), which
 *   covers pinning + the host-access grant. A marketing guide tab would only
 *   duplicate it, and would go stale the moment the install completes.
 * - edge — installs from the Chrome Web Store behind a one-time "Allow
 *   extensions from other stores" prompt that the CWS listing never mentions.
 *   Without the guide's `edgeNote` the visitor is staring at a store page that
 *   appears to refuse to install.
 * - safari / safari-ios — an App Store install does NOT enable the extension;
 *   it has to be turned on in Safari Settings (or the iOS Settings app). The
 *   background script deliberately skips the onboarding tab on Safari (the
 *   container host app owns first run there), so until the extension is enabled
 *   and running, nothing at all explains the remaining steps.
 */
export function needsInstallGuide(id: BrowserId): boolean {
  return id === 'edge' || id === 'safari' || id === 'safari-ios';
}

// UA tokens that identify each browser, in match order. Edge ("edg/") and
// Opera ("opr/") UAs also contain "Chrome", and Chromium UAs also contain
// "Safari", so the distinguishing token has to come first.
const UA_TOKENS: [string, BrowserId][] = [
  ['edg/', 'edge'],
  ['firefox', 'firefox'],
  ['opr/', 'opera'],
  ['chrome', 'chrome'],
  ['safari', 'safari'],
];

/**
 * The browser facts detection reads, gathered once from `navigator` so that
 * every rule below is a pure function of them. Pure so `downloads.test.ts` can
 * drive the real UA table (Chrome on Android, the Threads webview, iPadOS's
 * desktop UA) without a browser, which is where the Android CTA bug hid: no
 * test had ever handed this module an Android UA.
 */
export interface BrowserEnv {
  userAgent: string;
  /** `navigator.maxTouchPoints`: the iPadOS tell, see `isAppleMobile`. */
  maxTouchPoints: number;
  /** Brave hides itself in the UA but exposes `navigator.brave`. */
  isBrave: boolean;
}

/** Read the visitor's {@link BrowserEnv}. Client-only: never call during SSR. */
export function readBrowserEnv(): BrowserEnv {
  return {
    userAgent: navigator.userAgent,
    maxTouchPoints: navigator.maxTouchPoints,
    isBrave: 'brave' in navigator,
  };
}

/**
 * iOS/iPadOS device check (lowercased UA). iPhone/iPod name themselves in the
 * UA; iPadOS Safari masquerades as desktop macOS, so a touch-capable
 * "Macintosh" is the iPad tell — no Mac ships a touchscreen.
 */
function isAppleMobile(ua: string, maxTouchPoints: number): boolean {
  if (/iphone|ipod|ipad/.test(ua)) return true;
  return ua.includes('macintosh') && maxTouchPoints > 1;
}

/** First UA token (in priority order) that the lowercased UA contains. */
function tokenBrowser(ua: string): BrowserId | null {
  return UA_TOKENS.find(([token]) => ua.includes(token))?.[1] ?? null;
}

/**
 * Which browser the visitor is in: an IDENTITY, not a promise that it can
 * install anything (see {@link resolveInstallTarget} for that). Brave is matched
 * on its own before the UA tokens. iOS/iPadOS is matched before the tokens too:
 * there the install target is the App Store app, not a Chromium marketplace,
 * and every browser is a WebKit shell whose UA still says "safari".
 */
export function browserFromEnv(env: BrowserEnv): BrowserId | null {
  if (env.isBrave) return 'brave';
  const ua = env.userAgent.toLowerCase();
  if (isAppleMobile(ua, env.maxTouchPoints)) return 'safari-ios';
  return tokenBrowser(ua);
}

/** {@link browserFromEnv} for the live page. Client-only. */
export function detectBrowser(): BrowserId | null {
  return browserFromEnv(readBrowserEnv());
}

/**
 * A mobile browser with no WebExtension runtime: every Android browser except
 * Firefox — Chrome, Samsung Internet, Opera, Brave, Edge — and every in-app
 * webview (Threads, Instagram, Facebook, Telegram, …), plus any other non-Apple
 * mobile UA.
 *
 * This is a CAPABILITY question, deliberately separate from `browserFromEnv`:
 * identity and installability are different facts, and on mobile they
 * disagree. Chrome on Android really is Chrome, so identity rightly says
 * `'chrome'`, but the Chrome Web Store link that identity earns is a button
 * that cannot work there.
 *
 * - **Firefox is the one exclusion.** Firefox for Android installs from AMO,
 *   and Movar ships a build for it (`gecko_android`, min 142, see
 *   apps/extension/wxt.config.ts). Absent Gecko, an Android UA is a
 *   Chromium/WebView shell, so "not Firefox" is a sound discriminator without
 *   enumerating engines.
 * - **Edge for Android** runs extensions only from a small curated allowlist
 *   that Movar isn't on, so it stays unable to install. See
 *   docs/android-extension-reach.md before widening this.
 * - **"mobi", not just "android"**, because a mobile UA from outside Android
 *   and iOS (HarmonyOS, KaiOS) has no extension runtime either, and used to
 *   fall through to the desktop tokens and get a Chrome Web Store link.
 * - **Apple mobile is checked first** and never counts: an App Store install is
 *   the real install path on iOS, in-app browsers included (the app installs;
 *   the extension then runs in Safari).
 */
function lacksExtensionRuntime(env: BrowserEnv): boolean {
  const ua = env.userAgent.toLowerCase();
  if (isAppleMobile(ua, env.maxTouchPoints)) return false;
  if (ua.includes('firefox')) return false;
  return ua.includes('android') || ua.includes('mobi');
}

/**
 * What an install CTA can offer this visitor:
 * - `store`: a marketplace their browser installs from (`perBrowser[browser]`).
 * - `unsupported`: a browser that cannot run extensions at all. No store link
 *   can work here, so a surface lists where Movar DOES run instead of pointing
 *   at a store, or at another browser as if it were the only one.
 * - `unknown`: a browser we don't recognise. The GitHub releases fallback.
 *
 * Every install surface asks this, and only `store` resolves a link.
 */
export type InstallTarget =
  | { kind: 'store'; browser: BrowserId }
  | { kind: 'unsupported' }
  | { kind: 'unknown' };

export function resolveInstallTarget(env: BrowserEnv): InstallTarget {
  if (lacksExtensionRuntime(env)) return { kind: 'unsupported' };
  const browser = browserFromEnv(env);
  return browser === null ? { kind: 'unknown' } : { kind: 'store', browser };
}

/** {@link resolveInstallTarget} for the live page. Client-only. */
export function detectInstallTarget(): InstallTarget {
  return resolveInstallTarget(readBrowserEnv());
}
