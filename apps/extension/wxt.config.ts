import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { defineConfig } from 'wxt';
import { buildSync } from 'esbuild';
import tailwindcss from '@tailwindcss/vite';

// Opt-in via the `dev:firefox:installed` / `dev:chrome:installed` scripts:
// launches the browser against a persistent profile under `.firefox-profile/`
// or `.chromium-profile/` so storage, toolbar pin, and about:addons /
// chrome://extensions state survive between dev runs (mimics a real install).
// For Chrome, we also pre-seed `extensions.pinned_extensions` so the toolbar
// pin is present on first launch (no manual jigsaw-menu step).
const persistFirefoxProfile = process.env['MOVAR_FIREFOX_PERSIST'] === '1';
const persistChromiumProfile = process.env['MOVAR_CHROMIUM_PERSIST'] === '1';
const firefoxProfileDir = path.resolve(import.meta.dirname, '.firefox-profile');
const chromiumProfileDir = path.resolve(import.meta.dirname, '.chromium-profile');
const chromiumOutputDir = path.resolve(import.meta.dirname, '.output/chrome-mv3');
/** Files that replace their `src/public/` namesakes in the Safari build (the
 *  `build:publicAssets` hook below). */
const safariPublicDir = path.resolve(import.meta.dirname, 'src/public-safari');

/** Point a copied public file at its Safari replacement, when there is one. A
 *  file the build generates has no source to replace and is left alone. */
function useSafariCut(file: { relativeDest: string; absoluteSrc?: string }): void {
  if (file.absoluteSrc === undefined) return;
  const replacement = path.resolve(safariPublicDir, file.relativeDest);
  if (existsSync(replacement)) file.absoluteSrc = replacement;
}
if (persistFirefoxProfile) {
  // web-ext requires the path to exist as a directory; otherwise it falls back
  // to treating it as a named profile and errors with "cannot be resolved to a
  // profile path". An empty dir is enough — FirefoxProfile populates it.
  mkdirSync(firefoxProfileDir, { recursive: true });
}
if (persistChromiumProfile) {
  // Chrome creates --user-data-dir on demand, but pre-creating it keeps the
  // first run symmetric with subsequent ones.
  mkdirSync(chromiumProfileDir, { recursive: true });
  // Log the expected extension ID so it can be compared against the ID Chrome
  // assigns at chrome://extensions — they must match for the pre-pin to apply.
  // Cheap diagnostic; only emitted under the opt-in env var.
  // eslint-disable-next-line no-console -- build-time diagnostic in a dev-only opt-in branch (MOVAR_CHROMIUM_PERSIST); console is the only output channel in a wxt config
  console.log(
    `[movar:chrome-persist] expected extension ID: ${chromeUnpackedExtensionId(chromiumOutputDir)} (from ${chromiumOutputDir})`,
  );
}

/**
 * Compute the extension ID Chrome assigns to an unpacked extension loaded from
 * `absExtensionDir`. Chrome derives it as SHA-256(path-bytes)[0:16] mapped
 * from hex (0-f) to letters (a-p); it normalises the input path via realpath
 * when the directory exists. We mirror that so the ID we pre-pin matches the
 * one Chrome computes at load time. Used only when `MOVAR_CHROMIUM_PERSIST=1`
 * — production builds never call this.
 */
function chromeUnpackedExtensionId(absExtensionDir: string): string {
  let canonical: string;
  try {
    canonical = realpathSync(absExtensionDir);
  } catch {
    canonical = absExtensionDir;
  }
  const hash = createHash('sha256').update(canonical, 'utf8').digest('hex');
  const A = 'a'.codePointAt(0) ?? 0;
  return Array.from(hash.slice(0, 32), (c) =>
    String.fromCodePoint(A + Number.parseInt(c, 16)),
  ).join('');
}

// Opt-in via the `preview:popup` / `preview:options` scripts: inlines the
// WebExtension API shim from `preview/preview-shim-entry.ts` (bundled to
// JS via esbuild at build time) into the built popup.html and options.html so
// they render under a static file server (no chrome.runtime). The shim is
// loaded *only* when this env is set — production builds for the store are
// untouched. See `preview/README.md`.
const previewShimEnabled = process.env['MOVAR_PREVIEW'] === '1';

// Opt-in via the e2e build step: keeps `<all_urls>` a REQUIRED host permission
// (instead of the optional-at-runtime shape below) so the e2e fixture
// (apps/e2e/src/fixtures/extension.ts) can keep loading the extension with
// `--load-extension` and no grant step. Testing the real
// `permissions.request()` native-prompt flow isn't something Playwright can
// drive reliably — the pipeline behavior once permission IS held is what e2e
// actually needs to cover, so the e2e build sidesteps the grant UI entirely
// rather than trying to automate it.
const e2eForceHostPermission = process.env['MOVAR_E2E'] === '1';
const PREVIEW_HTML_TARGETS = ['popup.html', 'options.html', 'onboarding.html'] as const;
const PREVIEW_SHIM_MARKER = '<!-- movar:preview-shim -->';
const PREVIEW_SHIM_ENTRY = path.resolve(import.meta.dirname, 'preview/preview-shim-entry.ts');

/**
 * Bundle the preview-shim entry into a self-contained IIFE string and
 * return its source. Synchronous esbuild call — the `build:done` hook
 * runs once per wxt build and the entry is tiny (≈2 KB minified). Format
 * is IIFE so the result can sit inside a classic `<script>` tag without
 * polluting globals beyond what the mock intentionally installs
 * (`globalThis.browser` / `globalThis.chrome`). `logLevel: 'warning'`
 * keeps wxt's build output readable when nothing went wrong.
 */
function bundlePreviewShim(): string {
  const bundled = buildSync({
    entryPoints: [PREVIEW_SHIM_ENTRY],
    bundle: true,
    format: 'iife',
    target: 'es2022',
    platform: 'browser',
    write: false,
    minify: true,
    logLevel: 'warning',
  });
  const source = bundled.outputFiles[0]?.text;
  if (!source) {
    throw new Error('[movar:preview] esbuild produced no output for preview-shim-entry.ts');
  }
  return source;
}

/**
 * Inline a `<script>` block (the bundled preview shim) into an HTML file
 * just before `</head>`. Idempotent — the marker on the block prevents
 * a double-inline if the hook runs twice in a single build.
 *
 * Classic `<script>` (no `type=module`) so it runs synchronously before
 * the deferred entry module — modules evaluate after parsing completes,
 * so ordering is guaranteed even when this tag sits inside `<head>`.
 * Inline (not `<script src>`) so there's no second HTTP fetch and no
 * file in `.output/` that could be loaded by accident.
 */
function inlineShimIntoHtml(filePath: string, block: string): void {
  const html = readFileSync(filePath, 'utf8');
  if (html.includes(PREVIEW_SHIM_MARKER)) return;
  writeFileSync(filePath, html.replace('</head>', `${block}</head>`));
}

/**
 * Refuse to finish a build whose emitted manifest is missing
 * `background.type === 'module'`. Chrome stable from late 2025 onward
 * rejects an ESM service worker without it ("Missing field moduleType"),
 * and the popup never initialises if the SW never registers. The fix
 * lives in `src/entrypoints/background.ts` (object-form `defineBackground`
 * with `type: 'module'`); a function-form refactor or a WXT default
 * change would silently drop it. This guard validates the emitted artifact
 * — the actual thing the browser reads — so neither path can ship.
 *
 * Scope: MV3 builds with a `background` block. We don't currently target
 * MV2, and the validator skips the block-less case so unrelated config
 * shifts don't trip it.
 */
function assertBackgroundModuleType(outDir: string): void {
  const manifestPath = path.join(outDir, 'manifest.json');
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
    manifest_version?: number;
    background?: { type?: string };
  };
  if (manifest.manifest_version !== 3 || !manifest.background) return;
  if (manifest.background.type !== 'module') {
    throw new Error(
      `[movar:manifest-guard] ${manifestPath}: background.type must be "module" ` +
        `(got ${JSON.stringify(manifest.background.type)}). ` +
        `Check src/entrypoints/background.ts uses the object-form defineBackground ` +
        `with type: 'module'. See https://github.com/wxt-dev/wxt and PR #30.`,
    );
  }
}

/**
 * Refuse to finish a production build whose content script bloated past budget. franc
 * (~170 KB of trigram tables) was deliberately relocated to the background
 * worker — reached by message, see src/lib/lang-detect-bridge.ts — to keep the
 * per-page content bundle slim. A static import dragging franc (or anything
 * comparably heavy) back onto every page would blow this budget. Measured on the
 * real emitted content.js, the file injected into every page; also logs the size
 * each build as a measurement readout. The dynamic capability registry/loader is
 * intentionally tiny; keep heavy deps in feature/model chunks or the background
 * worker.
 *
 * This is the authoritative SHIP gate on the real artifact. The source-graph
 * counterpart in apps/extension/scripts/check-content-bundle.mts measures the
 * esbuild-metafile import graph (80 KB budget) and prints the per-package
 * contributor breakdown + does the precise franc-in-graph check; this guard runs
 * on every `wxt build` and is the one that gates CI. The 56 KB artifact budget
 * sits ~8 KB over the real ~48.5 KB content.js — enough headroom for normal
 * growth, tight enough that a moderately heavy dep (let alone franc) trips it.
 *
 * This budget is a tripwire for an accidental heavy dep, NOT a device-derived
 * performance limit — hence the franc-shaped error message below. Bump it
 * deliberately when the always-on path legitimately grows, and only after a
 * per-file audit says the growth is real. Twice now it has been:
 *
 *   40 KB, set over a ~31 KB artifact, grew to 26 bytes below the ceiling
 *     through deliberate feature work (the language-switch ladder, session
 *     picker choice, empty-SERP retry, live region, content i18n). A 2026-07
 *     per-file audit found no dead weight to cut instead → raised to 48 KB.
 *   48 KB, set over that ~40 KB artifact, grew to 27 bytes below the ceiling
 *     (#588, after #584). A 2026-09 per-file audit reproduced the 2026-07
 *     verdict: the three suspicious entries are all deliberate —
 *     `settings/migrate.ts` because `storage.sync` roams across builds so every
 *     read normalizes, `content-strings-en.ts` because it is the fallback shown
 *     when the worker cannot be reached, and the rest is detection and picker
 *     extraction that runs every tick → raised to 56 KB.
 *
 * The one candidate the 2026-09 audit did find is `strategy.ts` +
 * `language-switch.ts` (~6.5 KB), which a page already in an acceptable
 * language never reaches. Moving it behind a capability chunk is tracked in
 * #593 — it trades an async hop on the redirect path, so it wants its own
 * decision rather than being done under budget pressure.
 */
function assertContentBundleSlim(outDir: string): void {
  const contentPath = path.join(outDir, 'content-scripts', 'content.js');
  let bytes: number;
  try {
    bytes = statSync(contentPath).size;
  } catch {
    return; // this target emitted no content script — nothing to measure
  }
  const kb = Math.round(bytes / 1024);
  const BUDGET_KB = 56;
  // Bytes + exact headroom, not just rounded KB: when this guard eventually
  // trips, the first question is "by how much" — a 30-byte overshoot and a
  // franc-sized one need opposite responses.
  const headroom = Math.round((BUDGET_KB + 0.5) * 1024) - 1 - bytes;
  // eslint-disable-next-line no-console -- build-time measurement readout
  console.log(
    `[movar:bundle-guard] content.js = ${bytes} B ≈ ${kb} KB (budget ${BUDGET_KB} KB, ${headroom} B headroom)`,
  );
  if (kb > BUDGET_KB) {
    throw new Error(
      `[movar:bundle-guard] ${contentPath} is ${kb} KB, over the ${BUDGET_KB} KB budget. The ` +
        `content script injects into every page — keep heavy deps like franc in the background ` +
        `worker (src/lib/lang-detect-bridge.ts), not the content bundle.`,
    );
  }
}

// Distinctive ASCII substring from franc's trigram data tables (the leading
// Spanish `data.Latin.spa` entry in node_modules/franc/data.js). These
// pipe-delimited trigram strings are plain string literals, so they survive
// minification verbatim if franc is ever bundled into the content script — and
// they don't occur in any of our own code. Verified present in the emitted
// background.js (chrome + firefox), absent from content.js. Kept ASCII-only on
// purpose: esbuild escapes non-ASCII franc trigrams (`ó` -> `\xF3`), so a
// marker with accented chars wouldn't match the minified artifact. A coarse
// string-scan, intentionally: it catches franc reaching the emitted artifact via
// ANY path (static OR a lazy `await import('franc')`, which the source-graph
// esbuild check in check-content-bundle.mts also catches via the metafile).
const FRANC_ARTIFACT_MARKER = 'de |os | la| a |la | y |';

/**
 * Refuse to finish a build whose emitted content.js contains franc. franc lives
 * in the background worker only (src/lib/lang-detect-bridge.ts bridges to it by
 * message); the content script must stay franc-free so ~170 KB of trigram tables
 * never load on every page. assertContentBundleSlim catches the SIZE blowup a
 * franc re-import would cause, but a future franc slimming or a partial import
 * could sneak under the byte budget — this asserts franc-ABSENCE directly by
 * scanning the real artifact for franc's trigram-table signature. The precise
 * source-graph version (esbuild metafile) lives in check-content-bundle.mts; this
 * runs on every `wxt build` so the chrome/firefox/safari matrix builds and
 * verify:release all gate on it.
 */
function assertContentFrancFree(outDir: string): void {
  const contentPath = path.join(outDir, 'content-scripts', 'content.js');
  let source: string;
  try {
    source = readFileSync(contentPath, 'utf8');
  } catch {
    return; // this target emitted no content script — nothing to scan
  }
  if (source.includes(FRANC_ARTIFACT_MARKER)) {
    throw new Error(
      `[movar:bundle-guard] ${contentPath} contains franc trigram tables — franc must stay in ` +
        `the background worker (reached via src/lib/lang-detect-bridge.ts), never imported (even ` +
        `lazily) into the content script. See apps/extension/scripts/check-content-bundle.mts for ` +
        `the precise source-graph check.`,
    );
  }
}

/**
 * Network-egress primitives, matched against the EMITTED artifact. Same set the
 * source-side scan in scripts/lib/promises.mts uses, so the two halves of the
 * "nothing leaves your browser" promise can't drift on what counts as egress.
 */
const EGRESS_PATTERN =
  /\bfetch\s*\(|new\s+XMLHttpRequest|\bsendBeacon\s*\(|new\s+WebSocket|new\s+EventSource/g;

/** Artifact files worth scanning: emitted JS plus the extension's own HTML
 *  (which can carry inline script). CSS has no egress primitive to hide. */
const EGRESS_SCAN_EXTENSIONS = new Set(['.js', '.mjs', '.html']);

/** Every scannable file under `dir`, recursively. */
function* scannableFiles(dir: string): Generator<string> {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* scannableFiles(full);
    else if (EGRESS_SCAN_EXTENSIONS.has(path.extname(entry.name))) yield full;
  }
}

/** Every egress hit in one emitted file, each as `path@offset: …context…`.
 *  Minified output is one enormous line, so a line number would read "1" and
 *  tell nobody anything — the byte offset plus a window of surrounding code is
 *  what makes a hit recognisable (usually: which dependency it came from). */
function egressHitsIn(file: string, outDir: string): string[] {
  const source = readFileSync(file, 'utf8');
  return [...source.matchAll(EGRESS_PATTERN)].map(({ index }) => {
    const context = source.slice(Math.max(0, index - 90), index + 90).replaceAll(/\s+/g, ' ');
    return `${path.relative(outDir, file)}@${index}: …${context}…`;
  });
}

/**
 * Refuse to finish a build whose emitted artifact can talk to a server.
 *
 * The source-side companion (`scanForEgress` in scripts/lib/promises.mts, wired
 * into `pnpm check:readme` → lefthook + CI) reads `apps/extension/src` and so
 * sees only code we wrote. That leaves the honest gap the /transparency caveat
 * used to have to admit: a DEPENDENCY could bundle a `fetch` into the shipped
 * package without a line of our own source changing. This closes it by scanning
 * what actually ships — every emitted .js/.html, dependencies and framework
 * runtime included.
 *
 * The bundle is expected to be at exactly zero hits (see the modulePreload
 * comment in the vite config for the one thing that used to be in the way), so
 * this asserts absence rather than maintaining an allowlist. A legitimate new
 * hit is a design decision, not a lint tweak: it means Movar would ship the
 * ability to make a request, and the marketing promise, the store data-collection
 * declaration, and both privacy pages would all need to change with it.
 */
function assertNoNetworkEgress(outDir: string): void {
  const hits = [...scannableFiles(outDir)].flatMap((file) => egressHitsIn(file, outDir));

  if (hits.length > 0) {
    throw new Error(
      `[movar:egress-guard] ${hits.length} network-egress call(s) in the emitted bundle — Movar ` +
        `must not be able to reach a server:\n${hits.map((h) => `      ${h}`).join('\n')}\n` +
        `    If a dependency introduced this, replace or patch the dependency. If it is ` +
        `deliberate, the "nothing leaves your browser" promise (scripts/lib/promises.mts), the ` +
        `manifest's data-collection declaration, and both privacy pages have to change too.`,
    );
  }
  // eslint-disable-next-line no-console -- build-time measurement readout, matching the bundle guards above
  console.log('[movar:egress-guard] emitted bundle contains no network-egress primitives');
}

const CAPABILITY_ENTRY_POINTS = {
  'features/conceal': path.resolve(import.meta.dirname, 'src/dynamic/features/conceal.ts'),
  'features/curtain-ui': path.resolve(import.meta.dirname, 'src/dynamic/features/curtain-ui.ts'),
  'models/google': path.resolve(import.meta.dirname, 'src/sites/google/model.ts'),
  'models/youtube': path.resolve(import.meta.dirname, 'src/sites/youtube/model.ts'),
} as const;

const CAPABILITY_BUDGETS_KB = {
  'features/conceal.js': 35,
  'features/curtain-ui.js': 35,
  'models/google.js': 18,
  'models/youtube.js': 18,
} as const;

/**
 * Build dynamic content-script capabilities as packaged, web-accessible ESM
 * chunks. WXT bundles declared content scripts as an IIFE, so this esbuild
 * side-bundle is the code-splitting surface: the always-on orchestrator imports
 * `features/*` and `models/*` via runtime.getURL after resolveNeeds() decides
 * what a host/settings pair actually needs.
 */
function bundleCapabilityChunks(outDir: string): void {
  buildSync({
    entryPoints: CAPABILITY_ENTRY_POINTS,
    bundle: true,
    format: 'esm',
    splitting: true,
    target: 'es2022',
    platform: 'browser',
    minify: true,
    write: true,
    outdir: outDir,
    chunkNames: 'chunks/[name]-[hash]',
    logLevel: 'warning',
  });
}

/**
 * Refuse to finish a production build whose dynamic capability entries bloated
 * past budget. Shared chunks emitted by esbuild are intentionally excluded from
 * per-entry caps; a regression that collapses all models/presentation back into
 * one entry shows up in these entry files immediately.
 */
function assertCapabilityBundlesSlim(outDir: string): void {
  for (const [relativePath, budgetKb] of Object.entries(CAPABILITY_BUDGETS_KB)) {
    const filePath = path.join(outDir, relativePath);
    let bytes: number;
    try {
      bytes = statSync(filePath).size;
    } catch {
      continue; // target emitted no dynamic capability chunks
    }
    const kb = Math.round(bytes / 1024);
    // eslint-disable-next-line no-console -- build-time measurement readout
    console.log(`[movar:bundle-guard] ${relativePath} = ${kb} KB (budget ${budgetKb} KB)`);
    if (kb > budgetKb) {
      throw new Error(
        `[movar:bundle-guard] ${filePath} is ${kb} KB, over the ${budgetKb} KB budget. ` +
          `Dynamic capability chunks should stay narrow: structural concealment, presenter UI, ` +
          `or one page-content model per entry.`,
      );
    }
  }
}

// https://wxt.dev/api/config.html
export default defineConfig({
  srcDir: 'src',
  publicDir: 'src/public',
  modules: ['@wxt-dev/module-react'],
  ...((persistFirefoxProfile || persistChromiumProfile) && {
    webExt: {
      ...(persistFirefoxProfile && { firefoxProfile: firefoxProfileDir }),
      ...(persistChromiumProfile && {
        chromiumProfile: chromiumProfileDir,
        // Pre-pin the dev extension to the Chrome toolbar by seeding
        // `extensions.pinned_extensions` in the profile's Preferences before
        // launch. chrome-launcher writes prefs into
        // `<userDataDir>/Default/Preferences` every run, so the pin survives
        // user unpins (re-pinned on next launch) — exactly what "installed
        // mode" wants. The ID is computed from the unpacked output dir; if you
        // move `.output/chrome-mv3` the ID changes and the pre-pin no longer
        // matches.
        chromiumPref: {
          'extensions.pinned_extensions': [chromeUnpackedExtensionId(chromiumOutputDir)],
        },
      }),
      keepProfileChanges: true,
    },
  }),
  // Force MV3 on every target (WXT defaults Firefox to MV2 otherwise).
  // The Firefox floor is set below in `browser_specific_settings` — 140 on
  // desktop / 142 on Android — to match where `data_collection_permissions`
  // was introduced. That's well above the older `declarativeNetRequest` MV3
  // floor of 113 (May 2023), which is now moot. Without these floors AMO
  // warns that the data-collection declaration is silently ignored on the
  // older versions covered by `strict_min_version`.
  manifestVersion: 3,
  manifest: ({ browser }) => ({
    name: '__MSG_extName__',
    description: '__MSG_extDescription__',
    default_locale: 'en',
    // `alarms` is load-bearing, not convenience. The Accept-Language correction
    // is a declarative `declarativeNetRequest` rule (browser-enforced, no
    // per-request JS), so a timed pause works by switching that rule off — and
    // nothing runs while paused to watch the clock. `chrome.alarms` is the only
    // MV3-reliable way to wake the worker at expiry and switch the rule back on:
    // `setTimeout` dies with the torn-down service worker, and a lazy "resync on
    // next popup/navigation" would leave Russian content un-blocked past the hour
    // the user was promised. Sole use — see src/lib/pause.ts (RESUME_ALARM) and
    // deployment-checklist.md §Permission justifications.
    permissions: ['storage', 'declarativeNetRequest', 'alarms'],
    // Safari additionally needs `nativeMessaging` for the host-app App Group
    // bridge (src/lib/native-settings.ts), added to the Safari manifest only by
    // the `build:manifestGenerated` hook below — Chrome / Firefox have no host
    // app, so their published install-permission surface stays the base three.
    //
    // `<all_urls>` itself: REQUIRED on Safari (its onboarding step is already
    // Safari-Settings-native regardless of manifest shape, and Safari's runtime
    // optional-permissions support is inconsistent — no upside to touching it)
    // and for the e2e build (MOVAR_E2E=1, see above — the e2e fixture has no
    // grant step). Everywhere else it's OPTIONAL, requested at runtime via
    // `browser.permissions.request()` from the onboarding "access" step
    // (src/entrypoints/onboarding/App.tsx) — one click on a native prompt
    // instead of a hunt through chrome://extensions' Site access dropdown.
    ...(browser === 'safari' || e2eForceHostPermission
      ? { host_permissions: ['<all_urls>'] }
      : { optional_host_permissions: ['<all_urls>'] }),
    // Dynamic capability chunks are built by bundleCapabilityChunks below and
    // imported by the content script via runtime.getURL after resolveNeeds()
    // decides what this host/settings pair needs. web_accessible_resources is
    // not a new permission and shows no install warning; it only exposes bundled
    // extension files to the already-declared content-script match surface.
    web_accessible_resources: [
      { resources: ['features/*.js', 'models/*.js', 'chunks/*.js'], matches: ['<all_urls>'] },
    ],
    icons: {
      16: 'icon/16.png',
      32: 'icon/32.png',
      48: 'icon/48.png',
      128: 'icon/128.png',
    },
    action: {
      // The kestrel's head as it rests: the toolbar picture for any tab Movar
      // hasn't resolved a state onto (a background tab at pause time, a
      // still-loading or non-web tab, or any tab after the MV3 worker was
      // evicted). Distinct from the manifest `icons` set above (the free head
      // at 16/32, the round head at 48/128). Generated by scripts/generate-icons.mts.
      default_icon: {
        16: 'icon/default-16.png',
        32: 'icon/default-32.png',
        48: 'icon/default-48.png',
      },
    },
    // Keyboard shortcuts for the two actions users reach for most: pause/resume
    // and "show everything on this page". `commands` is NOT a permission — it
    // shows no install warning and doesn't change the permissions badge. The
    // background `commands.onCommand` listener (background.ts) dispatches each to
    // the existing pause/reveal codepaths. Suggested keys are defaults the user
    // can rebind in chrome://extensions/shortcuts (Chrome/Edge) or about:addons
    // (Firefox); Safari (#56) lets the user assign them in its own preferences
    // and may ignore `suggested_key` — documented, not gated, since the key is
    // valid MV3 everywhere and degrades to "no default binding" at worst.
    commands: {
      'toggle-pause': {
        suggested_key: { default: 'Alt+Shift+P' },
        description: 'Pause or resume Movar',
      },
      'reveal-all': {
        suggested_key: { default: 'Alt+Shift+R' },
        description: 'Show everything Movar hid on this page',
      },
    },
    // Firefox-only: stable add-on identity for AMO + self-hosted updates,
    // and the data-collection declaration AMO now requires on all new
    // uploads (see https://extensionworkshop.com/documentation/develop/firefox-builtin-data-consent/).
    // `required: ['none']` is the explicit "this extension transmits no data
    // off-device" sentinel — matches deployment-checklist.md §Permission
    // justifications ("nothing is synced or sent off-device").
    //
    // Floors are pinned to where `data_collection_permissions` shipped:
    // Firefox 140 (desktop) and Firefox for Android 142. Going lower makes
    // the declaration silently ignored on older versions, which AMO flags
    // with `KEY_FIREFOX_*_UNSUPPORTED_BY_MIN_VERSION` warnings on submission.
    ...(browser === 'firefox' && {
      browser_specific_settings: {
        gecko: {
          id: 'movar@movar.fyi',
          strict_min_version: '140.0',
          data_collection_permissions: {
            required: ['none'],
          },
        },
        gecko_android: {
          strict_min_version: '142.0',
        },
      },
    }),
  }),
  vite: () => ({
    // `@tailwindcss/vite`'s own types are pinned to whatever copy of
    // `vite` got hoisted at install time. With Storybook installed in
    // this package, two `vite` versions co-exist in the workspace —
    // 7.x for wxt itself and 8.x for `@storybook/builder-vite`. The
    // plugin's plugins[] satisfies the runtime contract of both but
    // declares against the newer; cast to wxt's expected shape so
    // strict typecheck is happy. The runtime call is identical.
    plugins: [tailwindcss() as unknown as never],
    build: {
      // Drop Vite's modulepreload polyfill. It is the ONLY thing that put a
      // `fetch(` into the shipped artifact — the polyfill re-requests every
      // `<link rel=modulepreload>` href through fetch() to warm the cache on
      // engines without native support. Every browser Movar ships to has that
      // support natively (Chrome 66+, Firefox 115+, Safari 17+; the MV3 floors
      // are all above those), and on an engine that somehow lacks it the link
      // is simply ignored — the module still loads through the native `import`,
      // so this costs a preload hint at worst, never correctness.
      //
      // Load-bearing for `assertNoNetworkEgress` below: with the polyfill gone
      // the emitted bundle contains ZERO network-egress primitives, so that
      // guard can assert absence outright instead of carrying an exemption
      // whose surrounding minified code would have to be pattern-matched (and
      // would silently widen the day Vite reshaped the polyfill).
      modulePreload: { polyfill: false },
    },
    // e2e-only: `__MOVAR_E2E__` gates the popup's crash-injection probe
    // (src/entrypoints/popup/main.tsx + CrashFallback) so it exists only in the
    // MOVAR_E2E build the visual suite loads, and tree-shakes out of every
    // shipped build. See apps/e2e/src/offline/popup-crash.visual.spec.ts.
    define: {
      __MOVAR_E2E__: JSON.stringify(process.env['MOVAR_E2E'] === '1'),
    },
  }),
  hooks: {
    // Safari-only: a file under `src/public-safari/` replaces its `src/public/`
    // namesake in the Safari build, and ships nowhere else. Today that is the
    // idle toolbar head: Safari repaints a pure-grey toolbar icon in its accent
    // colour, so its build gets a cut with a little colour in it under the same
    // `icon/state/<state>-<size>.png` names the worker already asks for
    // (scripts/generate-icons.mts writes both sets).
    'build:publicAssets': (wxt, files) => {
      if (wxt.config.browser !== 'safari') return;
      for (const file of files) useSafariCut(file);
    },
    // Safari-only: the host app's settings panel shares MovarSettings with the
    // extension through an App Group, reached via browser.runtime.sendNativeMessage
    // → SafariWebExtensionHandler (src/lib/native-settings.ts), which needs the
    // `nativeMessaging` permission. Injected here rather than in the manifest
    // literal so the published Chrome / Firefox install surface — and the README
    // permissions badge, which parses that literal — stays the base three.
    'build:manifestGenerated': (wxt, manifest) => {
      if (wxt.config.browser === 'safari' && !manifest.permissions?.includes('nativeMessaging')) {
        manifest.permissions = [...(manifest.permissions ?? []), 'nativeMessaging'];
      }
    },
    // Bundle `preview/preview-shim-entry.ts` (which imports the shared
    // `src/test/browser-mock.ts` and calls `installBrowserMock`) into a
    // self-contained IIFE and inline it into the built popup/options HTML.
    // The bundle path is the single source of "static-serve preview shares
    // the same WebExtension mock as Storybook stories" — `installBrowserMock`
    // lives in exactly one place and is exercised through both surfaces.
    //
    // Runs after wxt finishes its own HTML output, so we patch the on-disk
    // files directly rather than fighting Vite's transformIndexHtml lifecycle.
    'build:done': (wxt) => {
      assertBackgroundModuleType(wxt.config.outDir);
      // Emit dynamic capability chunks in every mode — the content script imports
      // them at runtime (dev included), so they must exist in dev output too.
      bundleCapabilityChunks(wxt.config.outDir);
      // Byte-budget guards apply to the SHIPPED artifact only. `wxt dev` (serve)
      // emits a ~350 KB unminified + HMR content bundle that is never shipped, so
      // enforcing the slim budget there would just break the dev server. Both
      // one-shot `wxt build` modes still get measured.
      if (wxt.config.command !== 'serve') {
        assertContentBundleSlim(wxt.config.outDir);
        assertContentFrancFree(wxt.config.outDir);
        assertCapabilityBundlesSlim(wxt.config.outDir);
        // Runs BEFORE the preview shim is inlined below, so a static-serve
        // preview build (MOVAR_PREVIEW=1, never published) is still measured
        // against the same artifact every store build is.
        assertNoNetworkEgress(wxt.config.outDir);
      }
      if (!previewShimEnabled) return;
      const shimSource = bundlePreviewShim();
      const block = `${PREVIEW_SHIM_MARKER}\n    <script>${shimSource}</script>\n  `;
      for (const htmlFile of PREVIEW_HTML_TARGETS) {
        inlineShimIntoHtml(path.resolve(wxt.config.outDir, htmlFile), block);
      }
      wxt.logger.warn(
        `[movar:preview] inlined preview-shim into ${PREVIEW_HTML_TARGETS.join(' + ')} — do NOT publish this build`,
      );
      // serve's default cleanUrls redirects `/popup.html?locale=uk` to
      // `/popup` and drops the query in the process. We chose not to fight
      // that — see preview/README.md for the canonical URLs.
    },
    // Belt-and-braces guard: refuse to zip a build that has the shim baked
    // in. Stops a forgetful `MOVAR_PREVIEW=1 pnpm zip` from publishing a
    // store-ready artifact with the dev shim still inlined.
    'zip:start': () => {
      if (!previewShimEnabled) return;
      throw new Error(
        '[movar:preview] refusing to zip with MOVAR_PREVIEW=1 — preview shim is inlined into popup.html/options.html. Rebuild without the env var first.',
      );
    },
  },
});
