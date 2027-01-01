# Movar Extension — `@movar/extension`

> The published MV3 browser extension (Chrome, Firefox, Safari) that enforces
> the user's language preference — asking sites to serve Ukrainian/English AND
> atomically concealing Russian content cards and Russian entries in on-site
> language pickers.

## What it does

The extension runs a **two-layer pipeline** on every page:

1. **Redirect layer** (`applyStrategy` in `src/lib/strategy.ts`) — attempts to
   switch the site to the user's priority language using one or more strategies
   sourced from `src/sites/` (via `getRuleForHost` in `src/sites/registry.ts`):
   `Accept-Language` header rewrite (via `declarativeNetRequest`), cookie
   mutation, `localStorage` write, search-param swap, or hreflang redirect. If
   any strategy causes a navigation the pipeline stops — layer 2 does not run
   after a redirect.

2. **Content-filter layer** — runs atomically only when layer 1 does not
   navigate. It has two sub-passes that execute back-to-back:
   - `applyContentFilter` (`src/lib/content-conceal.ts`) — scans the page
     through a host-specific `PageContentModel` (from `@movar/page-content`)
     and conceals Russian-language content cards with a blur curtain or
     `display:none` replacement.
   - `filterPickers` (`src/lib/picker-filter.ts`) — finds on-site language
     pickers (via `@movar/lang-pickers`) and hides their Russian/blocked-
     language entries. Whatever survives is then cleaned up in place by four
     passes, one per way a site can draw a divider: a separator ELEMENT
     (`hideUselessDividers`), a CSS BORDER on the survivor's edge
     (`hideOrphanEdgeBorders`), separator characters inside a label
     (`trimOrphanSeparators`), and a separator TEXT NODE
     (`trimContainerTextSeparators`). The container itself always stays; what
     Movar adds is one surface, picked by the picker's `layout`:
     - `'list'` (an ARIA listbox/menu — a dropdown of `role="option"` rows):
       a chip curtain standing in the hidden row's own slot, sized to it
       (`markHiddenEntries`). A hover tooltip is wrong here — the rows are
       what the visitor sweeps the pointer across to read the options.
     - `'inline'` (the header strip, and everything else): the survivor
       tooltip (`annotateSurvivingLinks`). The cleanup passes close the gap
       completely, so there is no row left to mark.
       Its action is never in the page's own tab order: Tab goes to it from the
       last of neighbouring survivors, and on into the page from there
       (`routeTab` in `tooltip.ts`).
     - `'native'` (a native `<select>`): the option itself, disabled and
       relabelled in place (`concealOption`). The browser draws the popup
       outside the document — an `<option>` may not contain an element and
       reports a 0x0 box, so it can take neither a chip nor a hover, but it
       does hold text. Nothing is drawn on the page, and the option stays in
       the list so the site's own indexes into it still hold. The way back is
       the popup's "Show everything on this page".

   Re-annotation on every one of these paths is **idempotent** — a
   MutationObserver re-fire that would rebuild an identical surface is skipped.
   Rebuilding a tooltip is destructive: the replacement starts closed and the
   pointer is already inside the anchor, so an open explanation silently
   disappears mid-read.

The background service worker (`src/entrypoints/background.ts`) owns the
persistent `declarativeNetRequest` rule lifecycle, pause/resume (via
`browser.alarms`), settings initialisation, and the **per-tab toolbar icon**
(`src/lib/toolbar-icon.ts` → `browser.action.setIcon`, resolved through the
shared `src/lib/status-resolver.ts`). It never runs page-side logic.

## Boundaries & invariants

- All `@movar/*` **model packages** stay pure (no DOM writes, no overlays, no
  i18n). Everything that touches the DOM or injects UI lives in this package:
  `curtain.ts`, `tooltip.ts`, `concealment.ts`, `content-conceal.ts`,
  `picker-filter.ts`, and the `i18n/` catalogue.
- **A change to an element the site owns goes through `src/lib/concealment.ts`**
  — an inline `display` or border width, an `<option>`'s state and label, a
  trimmed separator. Each call records what it replaced, and undo
  (`restoreElement` / `restorePicker` / `restorePage`) reads that record, so a
  caller never writes the inverse. Nothing else sets or clears
  `data-movar-hidden`. A new way to conceal needs a row in the table in
  `concealment.test.ts`: hide, undo, and the DOM serialises as before. Curtains
  and tooltips undo their own side effects and must be down first.
- **Movar's own mutations are told from the site's by what Movar INSERTED, not
  by what it stamped** (`MOVAR_OWNED_SELECTOR` in `src/lib/movar-markers.ts`). A
  new kind of node Movar adds to the page belongs in that selector, or every
  pass schedules the next; a new mark on a site element never does, or what the
  site streams into that element goes unread.
- **Zero network egress in the shipped artifact.** `assertNoNetworkEgress`
  (`wxt.config.ts`, `build:done`) scans every emitted `.js`/`.html` for the
  names of the network APIs (`EGRESS_NAME` in `package-guards.ts`), called or
  only passed on, and fails the build on a single hit — dependencies and
  framework runtime included, so it also catches egress nobody here wrote. It asserts absence
  with no allowlist, which is why `vite.build.modulePreload.polyfill` is
  `false` (that polyfill was the one benign `fetch` in the bundle). Its
  source-side companion is `scanForEgress` in `scripts/lib/promises.mts`,
  wired into `pnpm check:readme`. A new hit is a product decision, not a lint
  fix: it would also invalidate the marketing promise, the manifest's
  data-collection declaration, and both privacy pages.
- **The emitted manifest asks for the documented access and no more.**
  `manifestAccessProblems` (`package-guards.ts`, run at `build:done`) compares
  every permission field of each target's manifest with a fixed list. A new
  permission goes there and into `deployment-checklist.md`, which
  `verify:release` compares with the manifests inside the zips.
- The content-filter verdict is **never** fed back into the redirect layer.
  Layer 1 (`applyStrategy`) reads only `src/sites/registry` and current URL
  state (`LangStrategy` / `SiteRule` from `src/sites/types`); it must not
  observe what layer 2 hid. See the memory note _Two-layer language selection_.
- The package depends on every `@movar/*` workspace package. Their own
  `AGENTS.md` files are the canonical reference for each package's public API:
  - `packages/lang-detect/AGENTS.md`
  - `packages/lang-pickers/AGENTS.md`
  - `packages/page-content/AGENTS.md`
  - `packages/page-language/AGENTS.md`
  - `packages/page-mode/AGENTS.md`
  - `packages/host-match/AGENTS.md`
  - `packages/brand/AGENTS.md`
  - `packages/settings/AGENTS.md`
  - `packages/events/AGENTS.md`
  - `packages/ui/AGENTS.md`

## Public API / entry points

All entry points live under `src/entrypoints/`:

| Entry           | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `content.ts`    | Thin WXT content-script entrypoint. Delegates the runtime pipeline to `src/lib/content-runtime.ts`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `background.ts` | MV3 service worker. Manages the single DNR `Accept-Language` rule (`src/lib/dnr.ts`) and which hosts it leaves out (`src/lib/stand-down.ts`), timed-pause alarms (`src/lib/pause.ts`), the per-tab toolbar icon + `!` badge (`src/lib/toolbar-icon.ts`, resolved via `src/lib/status-resolver.ts`; reacts to `tabs.on*`, `onStandDownChange`, and the content-script `movar:hiddenChanged` push), and runs first-run settings init plus the Safari App Group bridge through one queue (`src/lib/settings-bootstrap.ts`) so they never interleave. Must use `type: 'module'` (Chrome ≥ late 2025 rejects SW without it). |
| `popup/`        | React 19 popup panel (`App.tsx`, `StatusHeader.tsx`, `PauseControls.tsx`, `ContentToggle.tsx`, `HiddenPanel.tsx`). Mounted via `src/lib/mount-app.tsx`. Reports the page's hidden-content summary and exposes pause/resume controls.                                                                                                                                                                                                                                                                                                                                                                                    |
| `options/`      | React 19 options page (`App.tsx`, `AllowlistSection.tsx`, `PageContentSection.tsx`, `PrioritySection.tsx`). Mounted via `src/lib/mount-app.tsx`. Exposes full settings editing including per-host allowlist and content-modification toggle. Also contains `report-mailto.ts` — the "report an issue" mailto builder (page URL + version; no backend).                                                                                                                                                                                                                                                                  |

## Layout

```
src/
  entrypoints/
    background.ts         — service worker
    content.ts            — thin WXT wrapper around lib/content-runtime.ts
    popup/                — React popup (App, StatusHeader, PauseControls, …)
    options/              — React options page (App, AllowlistSection, …)
  lib/
    content-runtime.ts      — content-script orchestrator and two-layer pipeline
    apply-pass.ts           — createApplyPass: one pass at a time; when a pass is out of date and what follows it (run / supersede / standDown / resume)
    content-modification.ts — settings-free facade for the hiding feature; imported by the features/conceal dynamic capability chunk
    capabilities.ts         — resolveNeeds(host, settings): which dynamic chunks this page needs
    capability-loader.ts    — provisionCapabilities(needs): loads the chunks via runtime.getURL
    concealment.ts        — takes site elements out of sight and puts them back; owns the record undo reads
    content-conceal.ts    — applyContentFilter: card concealment
    revealed-keys.ts      — posts shown or already counted, by `revealKey`, for feeds that rebuild elements (memory only)
    picker-filter.ts      — filterPickers: picker-entry concealment
    inline-style.ts       — reads and puts back one inline property exactly; shared by concealment + curtain
    movar-markers.ts      — `data-movar-*` names, split into inserted nodes and stamps
    curtain.ts            — DOM overlay primitive (cover/replace, pill/chip skins)
    tooltip.ts            — inline tooltip overlay for hidden picker entries
    is-touch.ts           — touch-device detection for curtain behaviour
    dom.test-utils.ts   — test-only DOM utilities
    strategy.ts           — applyStrategy: consumes @movar/host-match strategies
    dnr.ts                — declarativeNetRequest Accept-Language rule sync
    messaging.ts          — message types across the contexts + requestWorkerWrite (ask the worker to store, false if it doesn't confirm)
    settings.ts           — getSettings/setSettings (browser.storage.sync); createSettingsWriter: how a page changes one setting (`movar:updateSettings`)
    use-settings.ts       — useSettings: live settings + change() for the popup and options page
    serial-queue.ts       — createSerialQueue: one read-then-write at a time within a context
    native-settings.ts    — Safari App Group bridge: reconcile (adopt by rev) / push
    settings-bootstrap.ts — background queue: first-run init, App Group sync + page changes (`movar:updateSettings`), one task at a time
    stand-down.ts         — why Movar does nothing on a host (paused, off, until-update, exempt, snoozed), for every context: one read, one verdict, the hosts DNR excludes, one change notice, "turn this site back on"
    pause.ts              — storage, expiry and alarms behind it: pause/resume + RESUME_ALARM; per-site snooze, stored by the worker (`movar:setSnooze`); the crash screen's until-update list. Read it through stand-down.ts
    heard-summary.ts      — what each tab's page last reported (`storage.session`); read when a pull to that page gets no answer
    language-gate.ts      — trySatisfyLanguageGate: clear a blocking language interstitial
    gate-latch.ts         — per-host once-per-session gate latch (sessionStorage)
    session-map.ts        — shared sessionStorage host-map read/write plumbing
    session-choice.ts     — per-host per-tab picker choice (sessionStorage)
    loop-guard.ts         — URL-scoped redirect loop prevention (sessionStorage)
    accept-language.ts    — Accept-Language header string builder
    events.ts             — logCorrection: structured correction-event emitter
    host-match.ts         — hostMatchesDomain/hostMatchesAllowlist: a stored host covers itself and its subdomains
    page-text.ts          — sampleVisibleText
    version-link.tsx      — the popup/options footer version stamp, linked to the changelog (URL from @movar/brand's changelogUrl)
    mount-app.tsx         — shared React root mount helper
    error-boundary.tsx    — top-level React error boundary
    test-setup.ts         — global jsdom reset + curtain/tooltip teardown
    i18n/
      content.ts          — setContentLocale / getContentMessages (content script)
      resolve.ts          — resolveLocale (BCP-47 → catalogue key)
      messages-en.ts      — English i18n catalogue
      messages-uk.ts      — Ukrainian i18n catalogue
      index.tsx           — React i18n context + useMessages hook (popup/options)
      display-names.ts    — Language display-name helpers
  components/
    LanguageSelector.tsx  — shared React language-selector primitive
  test/
    browser-mock.ts       — WebExtension API mock (shared by Storybook + preview shim)
  styles/
    globals.css           — Tailwind v4 global styles
preview/
  preview-shim-entry.ts   — thin entry that calls installBrowserMock for static preview
  README.md
.storybook/
  main.ts
  preview.tsx / preview.css
  decorators/             — with-browser-mock.tsx and others
scripts/
  generate-icons.mts
  capture-storybook-assets.mts
  build-safari-app.mts
  sync-safari-resources.mts
  watch-safari-build.mts
store-assets/             — browser store screenshots, copy, storyboards
```

## Dependencies

| Dep                               | Role                                                                                            |
| --------------------------------- | ----------------------------------------------------------------------------------------------- |
| `@movar/lang-detect`              | Language detection + BCP-47 normalization + `LanguageCode`, used in content filter and strategy |
| `@movar/host-match`               | Host predicates (`isGoogleHost`/`isYouTubeHost`/`isXHost`) consumed by `src/sites/` adapters    |
| `@movar/lang-pickers`             | Classify, extract, redirect, and build models for on-site language pickers                      |
| `@movar/page-content`             | Host-specific content-node models (registry + Google + YouTube + X plug-ins)                    |
| `@movar/page-language`            | Detects the language the page is actually serving                                               |
| `@movar/page-mode`                | Detects page mode (light/dark, page type) and drives `watchPageMode`                            |
| `@movar/settings`                 | `MovarSettings`, `defaultSettings`, locked-language policy                                      |
| `@movar/events`                   | `CorrectionEvent` (+ `CorrectionMechanism`)                                                     |
| `@movar/brand`                    | `FEEDBACK_URL`, `SUPPORT_EMAIL` (+ `SOURCE_URL`) constants                                      |
| `@movar/ui`                       | React UI primitives shared with popup/options                                                   |
| `wxt` `@wxt-dev/module-react`     | Build system; auto-generates manifest, bundles entrypoints, drives `web-ext`                    |
| `react` `react-dom`               | Popup and options UIs (v19)                                                                     |
| `lucide-react` `lucide`           | Icons in React components (popup/options) and content-script overlays respectively              |
| `tailwindcss` `@tailwindcss/vite` | Utility CSS (v4, Vite plugin) for popup, options, Storybook                                     |

## Working on it

### Dev commands (run from `apps/extension/` or via `nx run extension:<target>`)

```bash
pnpm dev                      # Chrome dev mode (hot reload, ephemeral profile)
pnpm dev:chrome:installed     # Chrome with persistent profile (MOVAR_CHROMIUM_PERSIST=1)
pnpm dev:firefox              # Firefox dev mode
pnpm dev:firefox:installed    # Firefox with persistent .firefox-profile/
pnpm dev:safari               # Safari — watches and rebuilds via scripts/watch-safari-build.mts
```

### Build

```bash
pnpm build                    # all three browsers + Safari sync
pnpm build:chrome             # wxt build (Chromium MV3)
pnpm build:firefox            # wxt build -b firefox
pnpm build:safari             # wxt build -b safari + sync-safari-resources.mts
pnpm build:safari:app         # full Xcode app build via scripts/build-safari-app.mts
pnpm zip / pnpm zip:firefox   # produce store-ready zip (refuses if MOVAR_PREVIEW=1 or MOVAR_E2E=1)
```

The always-on `content.js` carries only the language-switching path and is held
under its 56 KB budget by `assertContentBundleSlim` (a `build:done` guard in
`wxt.config.ts`). Everything off-by-default ships as **dynamic capability
chunks** built by `bundleCapabilityChunks()` in `wxt.config.ts` — one esbuild
pass with `splitting: true` over `CAPABILITY_ENTRY_POINTS`:

- `features/conceal.js` — the concealment feature (imports `content-modification.ts`)
- `features/curtain-ui.js` — curtain + tooltip + page-mode presenter cluster (gated behind `concealMode === 'curtain'`)
- `models/google.js`, `models/youtube.js`, `models/x.js` — the per-site `@movar/page-content` extractors (one per host)

esbuild factors shared code into `chunks/*.js`. All three families are exposed
to pages via `web_accessible_resources: [{ resources: ['features/*.js', 'models/*.js', 'chunks/*.js'], matches: ['<all_urls>'] }]`,
because WXT bundles content scripts as an IIFE (no code-splitting), so a chunk
must be web-accessible to be reachable through `runtime.getURL`. At runtime
`content-runtime.ts` calls `resolveNeeds(host, settings)` (`capabilities.ts`) to
decide which chunks this page needs, then `provisionCapabilities(needs)`
(`capability-loader.ts`) imports them in one parallel batch via
`runtime.getURL`. A page loads only what it needs — most pages load nothing.
Per-chunk byte budgets live in `CAPABILITY_BUDGETS_KB` (conceal 35 / curtain-ui
35 / google 18 / youtube 18 / x 18) and are enforced by `assertCapabilityBundlesSlim`,
a second `build:done` guard.

### Static preview (no real browser APIs)

```bash
pnpm preview:popup            # MOVAR_PREVIEW=1 build → serve popup on :4322
pnpm preview:options          # MOVAR_PREVIEW=1 build → serve options on :4323
# Navigate to http://localhost:4322/popup (not /popup.html — serve strips it)
# Add ?locale=uk to exercise the Ukrainian catalogue
```

The preview shim (`preview/preview-shim-entry.ts`) is bundled by `wxt.config.ts`
and inlined into `popup.html`/`options.html` only when `MOVAR_PREVIEW=1`. It
shares the same `src/test/browser-mock.ts` implementation as Storybook.
**Never zip a preview build** — the config hook enforces this.

### Storybook

```bash
pnpm storybook                # dev server on :6008
pnpm build-storybook          # static build → storybook-static/
pnpm capture:storybook-assets # Playwright screenshot pipeline for store assets
```

### Other

```bash
pnpm icons                    # regenerate icon PNGs via scripts/generate-icons.mts
pnpm typecheck                # tsc --noEmit (strict, verbatimModuleSyntax)
pnpm lint                     # ESLint 9 via @movar/eslint-config
pnpm test                     # Vitest 4 + WxtVitest plugin, jsdom environment
```

### Tests

`vitest.config.ts` uses `WxtVitest()` (which shims `wxt/browser` and
`wxt/utils/*` imports) and `environment: 'jsdom'`. Setup file is
`src/lib/test-setup.ts`: resets `document.body/head`, removes `<html lang>`,
and tears down any curtain/tooltip nodes after each test.

## Gotchas

**Release ritual** — this package is cut with **Changesets**, not a hand-bump.
Each `.changeset/*.md` targets `'@movar/extension'` directly, so `changeset
version` bumps `apps/extension/package.json` and writes
`apps/extension/CHANGELOG.md` correctly. The ritual:

1. Per PR, add a `.changeset/*.md` describing the change (`pnpm changeset`).
2. To cut a release, on a `release/**` branch run `pnpm version:packages`
   (= `changeset version && pnpm format`) — this consumes the pending
   changesets, bumps `"version"` in `apps/extension/package.json`, and updates
   `apps/extension/CHANGELOG.md`.
3. Safari is not on Changesets — hand-bump `MARKETING_VERSION` and the build
   number (a Unix timestamp) in
   `apps/extension/safari/Movar/Movar.xcodeproj/project.pbxproj`, and fill in the
   bilingual (uk + en) block that `pnpm version:packages` scaffolds in
   `apps/extension/store-assets/RELEASE-NOTES.md` (`pnpm check:release-notes`
   fails the release while either locale is still empty).
4. `git tag extension-vX.Y.Z` — the tag must match the version exactly.
5. Publishing the GitHub Release triggers `.github/workflows/release.yml`,
   whose AMO + Chrome Web Store + Edge store jobs park on the `production`
   environment approval.

**Preview vs. real browser** — `preview:*` is fast but has no real storage, no
background SW, and no content script. Use `dev:firefox:installed` (or
`dev:chrome:installed`) for anything that requires real persistence, DNR rules,
or inter-component messaging.

**`background.ts` must declare `type: 'module'`** — WXT ≤ 0.20.26 does not
auto-emit `"type": "module"` in the MV3 manifest's background entry. Without
it Chrome (late 2025+) rejects the service worker. The `wxt.config.ts`
`build:done` hook calls `assertBackgroundModuleType()` to fail fast if it goes
missing.

**Content script wiring** — `content.ts` is intentionally only the WXT wrapper.
Runtime orchestration lives in `src/lib/content-runtime.ts`; host-specific page
models live behind dynamic model chunks in `src/sites/<site>/model.ts`.

**Pages never write a whole settings object** — the popup, the options page and
the content script send only what changed (`movar:updateSettings`), and the worker
reads, merges and writes it on its settings queue, after adopting any waiting
host-app edit on Safari. A page that gets no success reply within 2 s does the
same merge itself. Snooze and resume go the same way (`movar:setSnooze`). See
[`docs/pitfalls.md`](../../docs/pitfalls.md), entry 10.

**Per-site adapters (`src/sites/`)** — each site has its own folder (`google/`,
`youtube/`, `x/`, `bing/`, `duckduckgo/`, `electrica-shop/`). `index.ts` holds the
eager `SiteRule` (redirect strategy + value maps) and, for extractable sites, a
`model` descriptor `{ chunk, matches }`. `model.ts` is the lazy extractor chunk
entry. `src/sites/registry.ts` is the eager resolver exporting `getRuleForHost`
and `resolveModelChunk`; `src/sites/types.ts` holds `SiteRule`, `LangStrategy`,
`LangValues`, `SiteModel`, and `ModelChunk` (extension-internal).

**Observability is stripped from the published extension** — diagnostics/shadow-
oracle code must never ship inside this package even as a local-off-by-default
flag. Put it in the separate dev-only extension instead (see
`project_observability_separate_dev_extension` memory note).
