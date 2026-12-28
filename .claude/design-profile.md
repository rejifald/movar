# Design profile

Where each surface keeps its vocabulary, and what a design round may move.

## Surfaces

| Surface               | Tokens                             | Components                                            | Viewports                              |
| --------------------- | ---------------------------------- | ----------------------------------------------------- | -------------------------------------- |
| Marketing (movar.fyi) | `@movar/theme`                     | `apps/marketing/src/components/*.astro`               | 1280 / 390                             |
| Extension UI          | `@movar/theme` + `@movar/ui`       | `packages/ui/src/*`                                   | popup 360, options 720                 |
| Safari host app       | MovarKit (platform roles + accent) | `apps/extension/safari/Movar/Shared (App)/MovarKit/*` | iOS 402, macOS 940×640 (floor 720×480) |

## Marketing — frozen vs free

**Frozen.** Colour tokens, type scale, font families, the 4px spacing grid, and
the icon set (lucide only). Copy tone is frozen by `docs/copy.md` and must be
drafted in both locales.

**Free.** Layout, hierarchy, density, section order, and which existing
components a page composes.

## Tokens (light; dark flips via `@media`/`[data-theme]`)

Source of truth is `packages/theme/src/tokens.ts` — never hand-edit generated CSS.

| Role        | Token              | Light     |
| ----------- | ------------------ | --------- |
| Page        | `--bg`             | `#fafaf9` |
| Card        | `--surface`        | `#ffffff` |
| Band        | `--surface-2`      | `#f5f5f4` |
| Sunken      | `--surface-3`      | `#edeae6` |
| Hairline    | `--border`         | `#e7e5e4` |
| Heading     | `--ink-strong`     | `#1c1917` |
| Body        | `--ink-soft`       | `#57534e` |
| Accent fill | `--accent`         | `#166534` |
| Accent text | `--accent-text`    | `#166534` |
| Accent tint | `--accent-surface` | `#f0fdf4` |

`--accent` is a **fill** paired with `--accent-on`: Deep `#166534` on light, and
`#15803d` on dark, where Deep is too dark to read. Accent-coloured _text_ uses
`--accent-text`. Do not use the fill hex for text — it fails AA on dark.

## Logo

The kestrel is the `@movar/logo` package (`packages/logo/svg/*`): SVG files
consumed as images, never inlined, recoloured or drawn on. React surfaces draw it
through `BrandMark` (the head) and `BrandLockup` (the
head with the name, «Мовар» or "Movar" by locale) from `@movar/ui`. Which file goes where, the sizes and the
lockup rule are in `docs/design/kestrel-brand/anatomy.md`; the brand colours are
the `brand-*` tokens in `packages/theme/src/tokens.ts`.

## Type

`--font-display` Fixel Display (headings), `--font-sans` Fixel Text (body and
labels), `--font-mono` IBM Plex Mono (eyebrows, technical strings).

Marketing pages use raw Tailwind type classes. The `type-*` utilities from
`@movar/theme` are **product-UI only** — `type-display` carries no font-size and
renders a 16px h1 on a marketing page.

## Section shell

The repeated marketing idiom, from `Close.astro` / `Privacy.astro`:

```
<section class="border-t border-border bg-surface px-6 py-20">
  <div class="mx-auto max-w-5xl">…</div>
</section>
```

Eyebrow is `font-mono text-xs font-semibold uppercase tracking-label
text-accent-text`. Headings are `font-display … font-extrabold tracking-display
text-ink-strong`.

## Capture vehicle

`pnpm dev` (process-compose, `:4321`) or Storybook `:6006`. In a worktree,
`preview_start` must go through the worktree-aware launcher — see the root
`CLAUDE.md`.

## Safari host app — iPhone and Mac

One SwiftUI module, two vocabularies, both in `Shared (App)/MovarKit/`.

- **iPhone and iPad.** System colours for surfaces and text, the brand accent, grouped
  lists. Anatomy: `docs/design/host-app/anatomy.md`.
- **Mac.** The Movar Mac app styleguide: Stone neutrals with a light and a dark value each
  (`MovarPalette`'s macOS branch), type roles (`MovarType`), radii, row and window sizes
  (`MovarMetrics`), and its own components (`MovarPane`, `MovarGroup`, the `Movar…Row` family,
  `MovarChoiceTiles`, `MovarOrderedRows`). Anatomy, token map and frozen reference pictures:
  `docs/design/host-app/mac/`. A Mac pane is its own view (`Mac…Pane.swift`); it shares
  models and strings with the iPhone screen, never a layout.
- **Tokens are enforced.** `scripts/check-swift-design-tokens.mts` (in `pnpm validate`) fails
  on a numeric padding, frame or spacing, a `.font(.system(size:))` or a colour literal
  anywhere in `Shared (App)` outside `MovarKit/`.
- **A new `.swift` file** needs a file reference, a group child and a build file in each app
  target in `Movar.xcodeproj/project.pbxproj` (no synchronized groups).
- **Copy** lives in `Shared (App)/Resources/{uk,en}.lproj/Localizable.strings`, both locales
  in the same change, read through `HostStrings`.
- **Capture the Mac window.** Build unsigned
  (`xcodebuild -project Movar.xcodeproj -scheme "Movar (macOS)" -configuration Debug -destination 'platform=macOS' CODE_SIGNING_ALLOWED=NO build`,
  after the three package builds `apps/safari-host-app/AGENTS.md` lists), launch the built
  `Movar.app` with `-AppleLanguages '(uk)'`, and screenshot its window at 940×640 in light and
  in dark. It follows the system's appearance; `-NSRequiresAquaSystemAppearance YES` forces light
  on a dark system. An unsigned build never learns the extension's state, so it shows the "off"
  wording, and audit runs live in memory, so a relaunch starts with none.
- **Fast check without Xcode's build.** `swiftc -typecheck` over `Shared (App)` plus the
  platform's app folder, once per platform; it misses a missing `import Combine`.
