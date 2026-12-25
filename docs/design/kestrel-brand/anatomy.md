# Kestrel brand — anatomy

Reference: `./reference/*.png` (frozen 2026-12-21) · Brandbook:
https://claude.ai/artifact/WQU9P7n5qEpQYRZFAQ69pi (private to the owner) · Decided: 2026-12-21 ·
Statements about the code were read at `9cb4588c`, and checked there on 2026-12-21 by three
agents that did not write this file

How to read the reference:

- `01`–`10` are the brandbook's sections, rendered headlessly at 1280 px (`03` and `07` at 2×).
- `11-toolbar-states.png` is the toolbar button of `07` cut to PNG by sharp, the way
  `apps/extension/scripts/generate-icons.mts` cuts it, at 16, 32 and 48 px on a light and a dark
  toolbar. Its last row adds a simulated count badge; the real one is the browser's.
- `12`–`14` are the real landing and popup with the Deep green applied. They are the reference for
  the green alone: the mark in them is still the old one, and their dark twins are not kept
  because dark screens do not change (§2, decision 1).
- The logo files the build needs are already in the working tree at `packages/logo/svg/`: nine
  at the handover, eight since decision 29. The package around them does not exist yet (§5.1).

## 1. The surfaces

**Purpose.** Movar's mark changes from the `r.` tile to a kestrel (боривітер), and the accent
fill on light screens goes one step deeper. The owner's words for the old mark: it "has to go for
good". No surface may show both marks.

**Who.** Everyone who meets Movar: in a browser toolbar, on a store page, on movar.fyi, on an
iPhone Home Screen, in a link preview.

**What it renders.** No data. The mark is fixed artwork. Only the toolbar button changes, with the
six states `resolveActionIconState` already returns
(`apps/extension/src/lib/status-resolver.ts:143`).

**Entry points.** The browser toolbar and extensions page; the popup's crash header and crash
card; onboarding; the Safari app (icon, launch screen, About, the web app bar); movar.fyi (header,
favicon, four in-page marks, the social card); the store listings (pictograms, promo tile, the
logo row on every framed screenshot); the private diagnostics build.

**Primary viewports.** Toolbar 16 px, and 32 px on 2× screens. Popup 360. Marketing 1280 and 390.
Social card 1200×630. Promo tile 440×280. App icon 1024.

**The hardest case it must survive.** The paused head at 16 px: the pause sign is a 6 px chip with
two bars one pixel wide, beside the eye (decision 29). Until 2026-12-25 it was the grey idle head on
a light toolbar, which `11-toolbar-states.png` still shows.

## 2. Decisions

Settled by the owner:

- The kestrel replaces the `r.` on every surface (first brief).
- The bird wears a male kestrel's colours with the chestnut kept, 2026-12-20.
- Deep `#166534` is the accent fill on light screens, chosen 2026-12-20, confirmed 2026-12-21.
- The brand green must not be mistaken for a success colour, 2026-12-21.
- No scene on the mark or the icon: "We don't need scene on the logo. Just a background",
  2026-12-21. The icon is the head on a plain ground.
- Only the designer's shapes, with the agreed recolour: "You should use only what's provided +
  recolour we agreed to", 2026-12-21. A derived file may recolour one of the designer's shapes,
  leave it open or remove it. It never adds a shape and never changes one.
- The bare head (`head-free.svg`, the designer's circle version with its ground removed) is
  approved: "Yes, bare head", 2026-12-21.
- The toolbar shows state with two birds and the browser's own badge, and nothing is drawn on the
  bird. Picked on 2026-12-21 from three drawn options ("A: bird and badge"). Replaced on 2026-12-25
  by decision 29: one bird, and a pause sign drawn on it while Movar is paused.

Taken in this handover. Each can be reversed here before dispatch:

1. **Dark screens keep `#15803d` as the fill.** Deep scores 2.45:1 against the dark surface
   `#1c1917`; a control needs 3. So `accent` stops being the same value in both themes.
2. **The toolbar's badge is `#15803d` for the count and `#b91c1c` for attention.** One badge has
   to read on light and dark toolbars, so it takes the dark-safe values.
3. **The head keeps the whole toolbar canvas in every state.** Withdrawn with the drawn marks on
   2026-12-21: a mark in the icon's top right corner, and the head drawn at 87.5% to give it room.
4. **The manifest `default_icon` is the colour head with no mark**, the same art as `active`. The
   brandbook does not draw this state. A grey default would flash grey, then colour, on every tab
   Movar resolves, and a non-web tab already resolves to `active` (`status-resolver.ts:130`).
5. **`attention` is the colour head with the browser's badge reading `!`.** One character, so no
   locale needs a string for it.
6. **The logo files get their own leaf package, `@movar/logo`**, modelled on `@movar/fonts`.
   Rejected: `@movar/brand`, whose guide says it holds constants and URL builders and "nothing
   else" (`packages/brand/AGENTS.md`).
7. **Only the files a surface in this repository uses are committed**: nine at the handover,
   eight since decision 29. The rest of the family (social avatars, print, the dark-outlined bird)
   stays in the brand kit.
8. **The kestrel is always an image, never markup inlined into a page.** Every file carries the
   same class names (`.cls-1` …) and ids (`clippath`, the gradients) with different values per
   file. Two of them inlined into one DOM repaint each other.
9. **Six brand colours become tokens**, the ones a surface uses: `brand-umber`, `brand-charcoal`,
   `brand-linen`, `brand-black`, `brand-white`, and `brand-ink`, which is `brand-black` on light
   screens and `brand-white` on dark ones (decision 23). Chestnut, sand and amber live only inside the drawing.
10. **The wordmark is the name (decision 23) in Fixel Display 800 at −2% tracking.** The `.fyi` suffix, the
    accent dot and Manrope all go (brandbook §9, rule d).
11. **In the site header the wordmark is `text-lg` (18 px) beside a 28 px head with `gap-2`.** The
    brandbook's rule gives 17.4 px and 7 px; the type scale and the 4 px grid have neither step.
12. **The style guide's "Avoid. … Embroidery." is rewritten** to mean embroidery as decoration
    around the product. The mark's wing band is the one place it lives: the owner supplied the
    drawing with it.
13. **`--pass` in the audit report and the outline the diagnostics build draws stay `#15803d`**
    (`packages/audit/src/artifact.ts:491`, `apps/diagnostics/src/lib/page-diagnostics.ts:332`).
    They are status colours, not the brand fill, and after this change they no longer share its
    value on light screens.
14. **The popup's applied row keeps its tick.** The owner was asked on 2026-12-21 whether the mark
    should lose it and has not answered.
15. **`LargeIcon.imageset` gains 2× and 3× files.** Today it holds one 128 px file, which a
    many-coloured head shows soft on a 3× screen.
16. **The macOS app icon keeps today's grid**: an 824 px squircle with `rx` 199 and its contact
    shadow. Only the art inside changes.
17. **The bird's colours in these files are a mechanical colour map** of the supplied drawing.
    The designer's own version replaces the files when it arrives; nothing else changes then.
18. **The icon's plain ground is linen on light screens, umber on dark ones and black for the
    tinted cut**, as the brandbook draws them. The owner asked for "just a background" and named
    no colour. Switch: the three tile files of §5.5.
19. **`blocking` draws no dot of its own; the browser's count badge marks it.** Settled by the
    owner's pick of 2026-12-21: no state draws a mark.
20. **Withdrawn: the one-colour glyph.** Three cuts made from the designer's shapes alone were shown
    on 2026-12-21. On 2026-12-22 the owner dropped it from this change: the eye stripe "looks like a
    mexican fighter", the hood "on small looks like a skull", the whole head "looks like a pigeon";
    "We could refine this in future". Its one use, the Safari About chip, takes the colour head.
21. **`paused`, `off` and `exempt` look the same on the toolbar**: the grey head. The popup says
    which. The owner picked the option knowing it. No tooltip per state is added; the extension
    sets none today.
22. **The About chip's bird is 16 px**, the smallest size the head is drawn at, although the lucide
    icons in the neighbouring chips are 12 px. The owner picked the size on 2026-12-21, after
    acceptance found that a bird sized like its neighbours reads as a blob. No board draws the chip.
    Switch: `CHIP_MARK_SIZE` in `apps/safari-host-app/src/tabs/AboutTab.tsx`.
23. **The name is written in both languages, near black or near white.** The owner, 2026-12-22:
    "Brand name can be written in ukrainian (native) and english. And name color should be near
    black or near white I believe." So a Ukrainian surface shows «Мовар» and an English one
    "Movar" (`BRAND_NAME` in `@movar/brand`), and the name takes the two `ink-strong` values:
    `#1c1917` on a light ground, `#fafaf9` on a dark one. This replaces umber and cream for the
    name only; umber stays a ground and the social card's tagline colour. The Chrome promo tile
    is one image for every locale, so it keeps "Movar".

24. **The toolbar shows no count, and `!` sits on the grey head.** The owner, 2026-12-22, on the
    built icons: the badge "kind of covers the mouth". The browser fixes the badge's place, the
    bird may not be mirrored, and it stays full size (decision 3), so the badge goes wherever it
    is not needed. Colour now means Movar is working on the tab, grey that it is not, and `!`
    that the tab needs a click. The popup says how much is hidden. This replaces decision 5 and
    decision 19, and the count's half of decision 2.
25. **The grey toolbar head is darker.** The owner asked for a change on 2026-12-22, on the icon
    review page. Every grey of the first cut is multiplied by 0.66. Measured at 48 px, its contrast
    goes from 1.9 to 3.8 on a light toolbar and from 9.8 to 4.3 on a dark one, where the first cut
    was louder than the colour head (6.1). The diagnostics build's `head-idle.svg` keeps the first
    greys.
26. **The social card shows one bird, on near white.** The owner, 2026-12-22: "two logos on same
    image", and "a bit too many warm color". So the ground is `bg` (`#fafaf9`), not linen, and the
    name stands alone at the top, without the head.
27. **The promo tile is one row with the tagline.** The owner, 2026-12-22: "I also like slogan to be
    on the promo", and "I liked horizontal layout like before". The bird is at the left, the name
    and "Keep the internet in your language." at the right. A near-white ground was drawn too and
    turned down: the store's page is white or light grey, so the tile lost its edges. The bird is
    196 px wide here, under the 240 px rule, as it was in the stacked tile.
28. **Safari's idle head has a little colour in it; Chrome and Firefox keep the grey.** The owner,
    2026-12-25, on a Safari screenshot of the grey head painted blue (§5.4). The choices were this,
    the same faintly coloured head in every browser, or leaving it blue. The head is a mix of two
    logo files cut by the icon script, not a drawn file: the one exception to "never recoloured".
    Switch: add a drawn idle head to `@movar/logo` and point the script at it.
29. **One head in every state, and a pause sign while Movar is paused.** The owner, 2026-12-25. The
    muted Safari head of decision 28 was "too weak, too close to the working head"; four more
    recolours and then four drawn idle heads (an outline, a closed eye, the whole bird, a grey head
    that kept its beak) were shown and none was picked. The owner instead: "Should we have dedicated
    state at all ? Maybe working state should be the same", then "when specifically paused we can
    add pause two parallel lines. But yes, whether Movar is working or idling (as expected) we can
    show one head on all". So every browser shows the colour head when Movar is working, exempt,
    off or waiting for a click, and `paused` (the global pause and a site's snooze, which the
    resolver already folds together) adds a sign: two near-white bars on an umber chip with a linen
    keyline, in the icon's lower left, over plain cheek. The owner picked it from four drawn options
    (the browser's badge, this chip, bars straight on the cheek, bars over a faded head) and chose
    every browser over Safari alone. Colour no longer says that Movar is working here; the popup
    says what it is doing. This replaces decisions 21, 25 and 28 and the grey head of decision 24,
    and it is the one exception to "nothing is drawn on the bird". `head-free-idle.svg` leaves
    `@movar/logo`: no surface uses it (decision 7). Taken in the build, not by the owner: `off`
    shows the plain head, because the owner asked for the sign "when specifically paused". The
    owner looked at the built extension in Safari the same day, a paused tab on a light and a dark
    toolbar, and approved it. Switch: `actionIconSvg` in `packages/ui/src/action-icon-svg.ts`.

Rejected by the owner: Pine `#10553a` (shown beside Deep, not chosen). Its 2.0:1 on dark surfaces
was the argument against it.

Changed in the reference on 2026-12-21, so the build follows it as drawn:

- **The toolbar is two birds and the browser's badge** (`07-toolbar.png`,
  `11-toolbar-states.png`). Earlier drawings put a disc with a sign at the icon's corner and cut
  a ring out of the head around it. Those were shapes added to the bird, and the owner withdrew
  them. The extension already sets the browser's count badge on every `blocking` tab
  (`apps/extension/src/lib/toolbar-icon.ts:130-132`); `attention` now uses the same badge.
- **The one-colour silhouette is cut from the designer's shapes** (`01-family.png`,
  `06-appearances.png`). The boards also draw the one-colour glyph; decision 20 withdrew it.
- **Misuse gains "draw on the bird"** (`10-misuse.png`).

Diverges from the reference:

- **The site header's type size and gap** are the nearest steps of the scale, not the lockup
  rule's exact values (decision 11).
- **The name's spelling and colour** (`08-wordmark.png`, `09-in-use.png`, `10-misuse.png`): the
  boards draw "Movar" alone, in umber and cream. Decision 23 is later and wins.
- **The toolbar's count and the head under `!`** (`07-toolbar.png`, `11-toolbar-states.png`): the
  boards draw a count, and `!` on the colour head. Decision 24 is later and wins.
- **The one-colour glyph, the grey head's greys, the social card and the promo tile**
  (`01-family.png`, `02-placement.png`, `06-appearances.png`, `07-toolbar.png`, `09-in-use.png`,
  `11-toolbar-states.png`): decisions 20 and 25 to 27 are later and win.
- **The grey head and the pause sign** (`07-toolbar.png`, `10-misuse.png`,
  `11-toolbar-states.png`): the boards draw a grey head for the idle states and nothing on the
  bird. Decision 29 is later and wins: one head, and a pause sign on it while paused.

## 3. Code archaeology

- `apps/extension/src/lib/toolbar-icon.ts:6-12` — the service worker cannot rasterise, so every
  toolbar state is a packaged PNG chosen by path (`:36-42`, `setIcon` at `:129`). The paths
  `icon/state/<state>-<size>.png` are pinned by `toolbar-icon.test.ts` and by
  `apps/e2e/src/offline/toolbar-icon.behavior.spec.ts`. Keep the names and the six states.
- `apps/extension/src/lib/toolbar-icon.ts:31` — `BADGE_BG` is the count badge's fill, set once
  at `:64`. It stays `#15803d` (decision 2). The badge's text is set per tab at `:130-132`, and
  only `blocking` has any. `attention` is not painted while a tab loads (`:126`).
- `apps/extension/src/lib/status-resolver.ts:18` and `toolbar-icon.ts:20` import
  `ActionIconState` from `@movar/ui/action-icon-svg` **as a type only**. Keep it that way: the
  service worker needs none of the drawing code.
- `packages/ui/src/action-icon-svg.ts` — today's drawing is a dark tile, a ring in the state's
  colour, the letter in Manrope, and a 42% badge at the lower right with the pause, power and
  slash signs. All of it goes. What stays: `ActionIconState`, `ACTION_ICON_STATES` and the
  string-returning shape of the two functions.
- `apps/extension/scripts/generate-icons.mts` — reads `src/public/icon.svg` and the action-icon
  strings; writes the manifest sizes, `default-*`, 18 state PNGs, the store pictograms and the 11
  `AppIcon` files. It lifts the letter and dot out of `icon.svg` by regex (`foreground`), which
  cannot survive the new file. No gate runs it or checks its outputs: the `icons` script
  (`apps/extension/package.json:31`) is its only caller.
- The Safari Xcode project lists `Resources/icon.svg` (`project.pbxproj:229`), a copy that
  `apps/extension/scripts/sync-safari-resources.mts` keeps in step with the extension's public
  folder. Keep `apps/extension/src/public/icon.svg` and its name.
- Hand copies with no generator: `apps/diagnostics/src/public/icon/*.png`,
  `…/LargeIcon.imageset/128.png`, `…/Shared (App)/Resources/Icon.png` and
  `apps/safari-host-app/src/assets/icon.png` are byte copies of `icon/128.png` and its siblings.
  Nothing imports the last one.
- `…/AppIcon.appiconset/Contents.json` — the light, dark and tinted iOS slots all name
  `universal-icon-1024@1x.png`. App Store icons must carry no alpha (`generate-icons.mts`
  flattens them).
- `apps/safari-host-app/vite.config.ts:76` inlines every asset under 1 MB, and the shell's policy
  is `default-src 'self'; font-src 'self' data:`
  (`apps/safari-host-app/scripts/sync-safari-app.mts:113-116`). An image there becomes a `data:`
  URL and is **blocked** until the policy also says `img-src 'self' data:`.
- `packages/theme/src/tokens.test.ts:63-72` asserts `accent` and `accent-on` are absent from
  `colorDarkOverrides`; `:74-80` asserts the hand-written `colorDark` equals light plus overrides.
  Decision 1 rewrites the first and must keep the second true.
- `scripts/check-token-fallbacks.mts` accepts a `var(--x, #hex)` fallback that matches **either**
  theme, so a stale light fallback of `#15803d` still passes. It will not find them for you.
- `scripts/check-swift-design-tokens.mts` allows one colour literal in `MovarRootView.swift`
  (`scripts/swift-design-tokens.baseline.json`, shrink-only) and exempts `MovarKit/`.
- `tooling/store-listing/test/render-shape.test.ts:111` pins the renderer's `ACCENT` to
  `colorLight.accent`. Satori draws `<svg>` children without fonts; that is why
  `tooling/store-listing/src/render/logo.ts` carries the letter as an outlined path.
- `apps/extension/src/lib/third-party-notices.test.ts:51,71` asserts the Manrope notice exists.
- `apps/e2e/src/offline/action-icon.visual.spec.ts:44-51` inlines Manrope as base64 and injects
  the icon strings as markup. Six heads in one page is the collision of decision 8.
- Visual baselines: 141 PNGs under `apps/e2e/src/**/*-snapshots/`, Linux only, regenerated in a
  container (`docs/testing.md:213-236`). Every one that shows a header, an accent fill or the mark
  changes.
- `apps/marketing/src/components/HowItWorks.astro:99` uses `bg-forest-700` on a band that is dark
  in both themes. It is a scale step, not the accent, and it is right as it is.

## 4. Component inventory

| Element in the reference                | Component                               | Status | Where                                                           | Fidelity           | Reference  |
| --------------------------------------- | --------------------------------------- | ------ | --------------------------------------------------------------- | ------------------ | ---------- |
| The logo files                          | `@movar/logo`                           | new    | `packages/logo`                                                 | as-drawn           | 01         |
| Mark inside the product                 | `BrandMark`                             | extend | `packages/ui/src/brand-mark.tsx`                                | as-drawn           | 02, 03     |
| Horizontal lockup                       | `BrandLockup`                           | new    | `packages/ui/src/brand-lockup.tsx`                              | as-drawn           | 08         |
| Toolbar button: one bird, its two signs | `actionIconSvg`, `defaultActionIconSvg` | extend | `packages/ui/src/action-icon-svg.ts`                            | diverges → §2 (29) | 07, 11     |
| Every PNG icon                          | icon script                             | extend | `apps/extension/scripts/generate-icons.mts`                     | as-drawn           | 02, 06, 11 |
| Accent fill and brand colours           | theme tokens                            | extend | `packages/theme/src/tokens.ts`                                  | as-drawn           | 05, 12–14  |
| Hand-written copies of the fill         | sweep                                   | extend | §5.7                                                            | as-drawn           | 05         |
| Site header                             | `Header.astro`                          | extend | `apps/marketing/src/components/Header.astro`                    | diverges → §2 (11) | 09         |
| Favicon, touch icon, in-page marks      | favicon script and five components      | extend | `apps/marketing/scripts/gen-favicons.mts`                       | as-drawn           | 02         |
| Social card                             | `OgCard`                                | extend | `apps/marketing/src/og/OgCard.tsx`                              | as-drawn           | 09         |
| Store promo tile                        | `ChromeTile`                            | extend | `apps/extension/store-assets/storyboards/promo/chrome-tile.tsx` | as-drawn           | 09         |
| Safari web app bar and About chip       | `BrandBar`, `AboutTab`                  | extend | `apps/safari-host-app/src`                                      | as-drawn           | 02, 08     |
| Logo row on framed store screenshots    | `LogoRow`                               | extend | `tooling/store-listing/src/render/pieces.ts`                    | as-drawn           | 08         |
| Popup status badge, switches, buttons   | `bg-accent` users                       | reuse  | `@movar/ui`                                                     | as-drawn           | 13, 14     |
| Manrope                                 | removal sweep                           | extend | §5.13                                                           | as-drawn           | 08         |
| Style guide and agent guides            | docs                                    | extend | §5.14                                                           | as-drawn           | all        |

## 5. Components

### 5.1 `@movar/logo` — new

The kestrel family as files. A zero-dependency asset leaf beside `@movar/fonts`; read that
package first and mirror its shape.

- **Files** (already at `packages/logo/svg/`, byte copies of the kit; first 12 hex of sha256):
  `head-free.svg` `3f3100ee4611` · `head-round-linen.svg`
  `67177e8f085c` · `head-tile-linen.svg` `a4cda299738c` · `head-tile-umber.svg` `22374984f759` ·
  `head-tinted.svg` `ac0d0d0cb6b4` · `head-idle.svg` `8d745bb6c72c` · `bird-plain.svg` `3c299b9bcff7` · `bird-contour-light.svg`
  `391036c7f854`. Never edit one by hand. A ninth, `head-free-idle.svg` `0c4f63ad775b`, left the
  package with decision 29.
- **Contract.** A bundler consumer gets a URL for a file; a Node script gets a file path; no
  consumer reaches a file by a relative path that crosses a package boundary. How the package
  offers both is the implementer's.
- **Registration**, all in the same commit: `package.json` (private, `type: module`, an
  `exports` map for the files, as `packages/fonts/package.json` has), `project.json`,
  `eslint.config.mjs`, `AGENTS.md`; a `vitest.config.ts` and a `tsconfig.json` for its test, which
  `@movar/fonts` does not have (take them from `packages/brand`); the packages table in the root
  `AGENTS.md`; the monorepo layout in `README.md`, which `pnpm check:readme` guards. An alias in
  `tsconfig.base.json` only if the package gets a TypeScript entry: `@movar/fonts` ships files
  alone and has none.
- **Tests** (vitest, in the package): every listed file exists; the head files have a
  square `viewBox`; no file contains `<text`, `font-family` or an `http` reference.
- **Check once, by hand, and report:** each file cut by sharp at 16, 48 and 128 px looks like
  `01-family.png`. The ids inside the files are Cyrillic; sharp handled them in `11`.

### 5.2 `BrandMark` — extend

The mark as it sits on a product surface.

- **API.** `size?: number` (default 20), `className?`, `title?`. `outline` and `letterColor` are removed.
- **What it draws.** An `<img>` of `head-free.svg`, `size` square. It never takes `currentColor` and is
  never recoloured, tinted or given a tile.
- **States.** None. **Responsive.** Fixed size. **Motion.** None.
- **A11y.** Without `title` it is decorative: empty `alt`, `aria-hidden`. With `title` it is an
  image named by the title.
- **Call sites.** `onboarding/App.tsx:125` (48) · `safari-host-app/src/tabs/AboutTab.tsx:210`
  (`outline` → the head at 16 px, decision 22). The
  lockup call sites move to §5.3.
- **Token map.** None: the file owns its colours.
- **Tests.** Unit (new `brand-mark.test.tsx`): the default renders a 20 px image; `title` gives
  the accessible name. Stories: head at 20, 48 and 128 on `bg` and on a dark surface. Visual: the onboarding (4)
  and safari-host-app (28) baselines.

### 5.3 `BrandLockup` — new

The head and the name on one line (`08-wordmark.png`, "Horizontal").

- **API.** `size: number` (the head's height in px), `name: string` (the surface's language), `tone?:
'auto' | 'on-light' | 'on-dark'` (default `'auto'`), `className?`.
- **Geometry.** Head `size` square. Name in the display family at weight 800, font size
  `0.62 × size`, tracking `--tracking-display`, line height 1. Gap `0.25 × size`. Name centred on
  the head. These three ratios are the brand rule; they are the only measured values, and they
  live in this one component.
- **Token map.** Name colour: `auto` → `brand-ink`; `on-light` → `brand-black`; `on-dark` →
  `brand-white`. Family → `--font-display`.
- **Content.** Each call site passes `BRAND_NAME[locale]`. No full stop, no accent-coloured
  part, no domain suffix.
- **Smallest size.** A 20 px head. Below that, use `BrandMark` alone.
- **A11y.** The head is decorative; the name is the text.
- **Call sites.** `popup/StatusHeader.tsx:242-245` and `popup/SafeCrashCard.tsx:44-45` (20,
  `auto`) · `HostLayout.tsx` `BrandBar` (the size `.brand-mark` has
  today, `auto`).
- **Tests.** Unit: font size and gap follow `size`; `tone` maps to the three colour classes.
  Story: 20, 28 and 64, on `bg`, on linen and on umber. Visual: the popup-crash (8) baselines.

### 5.4 Toolbar button — extend `action-icon-svg.ts` and `toolbar-icon.ts`

One bird and two signs (decision 29): the pause sign, drawn on the head while Movar is paused, and
the browser's own badge on a tab that needs a click. `07-toolbar.png` and `11-toolbar-states.png`
still draw the earlier two birds.

- **API.** `actionIconSvg(state, art)` and `defaultActionIconSvg(art)`, where `art` is
  `{ head: string }`: the text of `head-free.svg`, supplied by the caller. Each returns that text
  as it is, and `actionIconSvg('paused', art)` returns it with the pause sign appended. The module
  itself reads no file, so it stays loadable by Node and by a bundler. `ActionIconState` and
  `ACTION_ICON_STATES` do not change, and neither do the PNG names of §5.5.

  | State       | Head            | Drawn on it | Browser's badge  |
  | ----------- | --------------- | ----------- | ---------------- |
  | `default`   | `head-free.svg` | nothing     | none             |
  | `active`    | `head-free.svg` | nothing     | none             |
  | `blocking`  | `head-free.svg` | nothing     | none             |
  | `exempt`    | `head-free.svg` | nothing     | none             |
  | `off`       | `head-free.svg` | nothing     | none             |
  | `paused`    | `head-free.svg` | pause sign  | none             |
  | `attention` | `head-free.svg` | nothing     | `!` on `#b91c1c` |

- **The pause sign.** Drawn on a grid of 32 units over the head's whole view box, one unit to a
  pixel of the 32 px icon: a linen keyline (`brand-linen`, 14 units square, corner radius 4, at
  0, 18), an umber chip inside it (`brand-umber`, 12 square, radius 3, at 1, 19) and two near-white
  bars (`brand-white`, 2 by 6, at 4, 22 and 8, 22). Every edge is on an even unit, so the 16 px
  icon gets whole pixels: a 6 px chip, bars one pixel wide. It covers the lower end of the cheek
  and nothing else; the eye starts near unit 15 and the beak near 19. The keyline parts the chip
  from the bird and keeps it visible on a dark toolbar. The colours are literals pinned to the
  theme by the module's test.
- **How it is added.** As the last child of the head file's root element, in a nested `<svg>`
  that carries the grid. The head's own shapes are passed on untouched, and no logo file changes.
- **The badge** (`apps/extension/src/lib/toolbar-icon.ts`). Text: `!` in `attention`, empty in
  every other state (decision 24). Fill: `#b91c1c`, set once for every tab by `initBadgeStyle`.
  A browser that refuses the colour call still shows the text: keep the non-fatal catch.
- **Safari, checked on the owner's build on 2026-12-25.** It shows the `!` in white on a red of its
  own, close to `#e84840`, and ignores the fill Movar asks for. It paints a toolbar icon with no
  colour in it in its accent colour on every page the extension can read, so the grey head showed
  as a blue bird there. That is why no picture is grey: every packaged toolbar PNG carries colour.
  Apple documents no threshold. A head whose pixels had a median gap of 20 between their strongest
  and weakest channel was shown as drawn; the colour head measures 50 to 54 and the paused picture
  29 to 30.
- **Never.** Nothing else on the bird: no mark, disc or cut-out, no sign but the pause sign, and no
  shape added to a logo file. The head is the same size and the same colours in every state.
- **Consequences to know.** `blocking`, `exempt` and `off` look the same as `active`: the button
  says Movar is installed, and the popup says what it is doing here. `attention` is still not
  painted while a tab loads (`:126`), so its badge waits too.
- **`ActionIcon`** (`action-icon.tsx`, used only by its stories) shows the string as an `<img>`
  with a data URL, never as inlined markup (decision 8).
- **Tests.** Unit (the strings): every state but `paused` returns the head unchanged; `paused`
  returns it with one element added after its last shape, in the theme's three brand colours and
  inside the lower left. Unit (`apps/extension/src/lib/toolbar-icon-pictures.test.ts`, over the
  packaged PNGs): each has at least the colour Safari was seen to leave alone, every state but
  `paused` is the default picture byte for byte, and `paused` differs from it only in the lower
  left quarter. Unit (`toolbar-icon.test.ts`): badge text per state, and the one fill. E2E:
  `action-icon.visual.spec.ts` shows each state as a data-URL image; its one baseline is
  regenerated. `toolbar-icon.behavior.spec.ts` follows wherever it asserts the badge.

### 5.5 Icon script — extend `generate-icons.mts`

Every PNG the product ships, from `@movar/logo`. Command: `pnpm --filter @movar/extension icons`.
Keep sharp at density 384.

| Output                                                               | Source                                        |
| -------------------------------------------------------------------- | --------------------------------------------- |
| `apps/extension/src/public/icon/{16,32}.png`                         | `head-free`                                   |
| `apps/extension/src/public/icon/{48,128}.png`                        | `head-round-linen`                            |
| `apps/extension/src/public/icon/default-{16,32,48}.png`              | `defaultActionIconSvg`                        |
| `apps/extension/src/public/icon/state/<state>-{16,32,48}.png`        | `actionIconSvg` (the pause sign for `paused`) |
| `apps/extension/src/public/icon.svg`                                 | copy of `head-free`                           |
| `apps/extension/store-assets/chrome/icon-128.png`                    | `head-round-linen`                            |
| `apps/extension/store-assets/firefox/icon-32.png`                    | `head-free`                                   |
| `apps/extension/store-assets/firefox/icon-{64,128}.png`              | `head-round-linen`                            |
| `AppIcon.appiconset/universal-icon-1024@1x.png`                      | `head-tile-linen`, opaque                     |
| `AppIcon.appiconset/universal-icon-1024-dark@1x.png` (new)           | `head-tile-umber`, opaque                     |
| `AppIcon.appiconset/universal-icon-1024-tinted@1x.png` (new)         | `head-tinted`, opaque                         |
| `AppIcon.appiconset/mac-icon-{16,32,128,256,512}@{1x,2x}.png`        | `head-tile-linen` clipped to today's squircle |
| `LargeIcon.imageset/128.png`, `128@2x.png` (new), `128@3x.png` (new) | `head-free` at 128, 256, 384                  |
| `Shared (App)/Resources/Icon.png`                                    | `head-round-linen` at 128                     |
| `apps/diagnostics/src/public/icon/{16,32,48,128}.png`                | `head-idle`                                   |

- The two `Contents.json` files name the new files: the dark and tinted slots of `AppIcon`, the
  2× and 3× slots of `LargeIcon`.
- Delete `apps/safari-host-app/src/assets/icon.png`.
- `apps/extension/src/entrypoints/onboarding/illustrations.tsx:17`: `ICON_PATH` is `/icon/48.png`
  today, "the icon the browser itself shows", handed to the `@movar/browser-ui` mock-ups. It
  becomes `/icon.svg`, the free head, which is what a toolbar shows and what the install guide on
  movar.fyi passes for the same step. Its test (`illustrations.test.tsx:45,61`) follows.
- The doc comment at the top of the script and the `default_icon` comment in
  `apps/extension/wxt.config.ts:485-488` describe the old tile and ring; rewrite both.
- **Acceptance.** `icon/16.png`, `state/paused-16.png` and `state/attention-32.png` beside
  `11-toolbar-states.png`; the three 1024 px icons beside `06-appearances.png`.

### 5.6 Theme tokens — extend `tokens.ts`

| Token                                             | Light     | Dark      | Note                                            |
| ------------------------------------------------- | --------- | --------- | ----------------------------------------------- |
| `accent`                                          | `#166534` | `#15803d` | was `#15803d` in both                           |
| `accent-on`                                       | `#ffffff` | `#ffffff` | unchanged: 7.1:1 on light's fill, 5.0 on dark's |
| `accent-text`, `accent-deep`, `-soft`, `-surface` | unchanged | unchanged |                                                 |
| `brand-umber` (new)                               | `#26170f` | same      | type on linen, the dark brand ground            |
| `brand-charcoal` (new)                            | `#4f443e` | same      | quieter type on linen                           |
| `brand-black` (new)                               | `#1c1917` | same      | the name on a light ground                      |
| `brand-white` (new)                               | `#fafaf9` | same      | the name on a dark ground                       |
| `brand-linen` (new)                               | `#f6ecd9` | same      | the light brand ground                          |
| `brand-ink` (new)                                 | `#1c1917` | `#fafaf9` | the wordmark on product chrome                  |
| `brand-letter`                                    | removed   | removed   | existed for the `r.`                            |

- `fontFamily.brand` (`:228`) is removed. The `wordmark` type role (`:375-379`, used through
  `packages/ui/src/text.tsx:53`) points at `--font-display` and `--tracking-display`;
  `letterSpacing.wordmark` (`:267`) goes if nothing else reads it. The comment at
  `packages/theme/src/render.ts:111` names `--font-brand`.
- `brand-letter` is at `:88`, `:143` and `:194`, and the `danger-on` comment at `:139` names it.
- The comments at `tokens.ts:63-72` and `:100-111` explain a rule that no longer holds; rewrite
  them to the new one: the fill differs per theme, and white clears 4.5:1 on both.
- **Tests** (`tokens.test.ts`). Rewrite `:63-72`: `accent` is an override with the value
  `#15803d`; `accent-on` is still absent, and white scores at least 4.5:1 on the accent of each
  theme. Add to the text-on-ground pairs: `brand-umber` on `brand-linen`, `brand-charcoal` on
  `brand-linen`, `brand-black` on `brand-linen`, `brand-white` on `brand-umber`, `brand-ink` on `bg` and on `surface`.
- Then `pnpm gen:theme` (the CSS is gitignored) and `pnpm check:token-fallbacks`.

### 5.7 Hand-written copies of the fill — sweep

| Where                                                               | Now                | Becomes                                                                                                                             |
| ------------------------------------------------------------------- | ------------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| `apps/extension/src/lib/tooltip.ts:131` (light block)               | `#15803d` fallback | `#166534`                                                                                                                           |
| `apps/extension/src/lib/tooltip.ts:115` (dark block)                | `#15803d` fallback | stays                                                                                                                               |
| `apps/marketing/src/article-assets/chartKit.tsx:55`                 | `#15803D` fallback | `#166534`, then `pnpm --filter @movar/marketing gen:charts` and `pnpm check:charts`                                                 |
| `tooling/store-listing/src/render/palette.ts:29`                    | `#15803d`          | `#166534`; a use on a dark ground takes `colorDark.accent`                                                                          |
| `…/Shared (App)/MovarRootView.swift:40` (`MovarBrand.accent`)       | one value          | a light/dark colour in `MovarKit/MovarPalette.swift` (`brandFill`), light `22 101 52`, dark `21 128 61`; the Swift baseline shrinks |
| `packages/ui/src/action-icon-svg.ts:45`, `toolbar-icon.ts:31`       | `#15803d`          | `:45` goes with the drawn badge; `:31` stays (decision 2); fix its comment                                                          |
| `…/storyboards/promo/chrome-tile.tsx:42` (`ACCENT`)                 | `#15803D`          | removed with the dot it colours (§5.10)                                                                                             |
| `apps/marketing/src/content/blog/assets/*.svg` (8 baked charts)     | `15803d`           | rewritten by `gen:charts`, never by hand                                                                                            |
| `…/Shared (App)/MovarRootView.swift:28` (comment)                   | names `#15803d`    | rewritten with the value it describes                                                                                               |
| `packages/audit/src/artifact.ts:491`, `page-diagnostics.ts:332-335` | `#15803d`          | stays (decision 13)                                                                                                                 |
| `.claude/design-profile.md:35`                                      | `#15803d`          | `#166534`                                                                                                                           |

Name the class in the PR: "hand-written copy of a theme colour". After the sweep, search
`15803d` case-insensitively and account for every remaining hit in the PR body.

### 5.8 Site header and marketing marks — extend

- `Header.astro:44-47` today: a link with `gap-3 font-display font-bold text-ink-strong`, the
  image with `rounded-md`, and `movar` followed by `.fyi` in `text-accent-text`. **It becomes:**
  `<img src="/icon.svg" width="28" height="28">` with no `rounded-md`; then `Movar` in
  `font-display font-extrabold text-lg tracking-display text-brand-ink`; `gap-2`. No `.fyi`.
- `apps/marketing/public/icon.svg` becomes a copy of `head-free`, written by the favicon script.
  Its other users keep their sizes and lose any tile-shaped class around it:
  `GuideCallout.astro:51`, `HowItWorks.astro:126`, `ReaderStrip.astro:38`, `InstallGuide.astro:57`
  (the `iconSrc` of the browser mock-ups), `BaseLayout.astro:144`, and the two stories that draw
  it.
- `gen-favicons.mts` (`pnpm --filter @movar/marketing gen:favicons`, needs `rsvg-convert`):
  `favicon.ico` (16 + 32) and `icon-32.png` from `head-free`, transparent; `apple-touch-icon.png`
  180 px from `head-tile-linen`, full bleed, opaque.
- **Responsive.** The header keeps today's behaviour at every width; only the lockup's contents
  change.
- **Visual.** All 66 marketing baselines carry the header.

### 5.9 Social card — extend `OgCard.tsx`

As `09-in-use.png` with decision 26, at 1200×630. Then `pnpm --filter @movar/marketing capture:og`, which rewrites
the two committed PNGs.

| Part    | Spec                                                                                                                                 |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Ground  | `bg` (`#fafaf9`)                                                                                                                     |
| Name    | `BRAND_NAME`, display 800, 40 px, tracking −0.02em, `brand-black`, at left 72, top 76; no head beside it                             |
| Tagline | the two existing lines, both `brand-umber`, display 800, 76 px, line height 1.04, tracking −0.025em, left 72, top 36%, max width 624 |
| Caption | the existing string, sans 400, 23 px, `brand-charcoal`, left 72, bottom 64                                                           |
| Bird    | `bird-plain.svg`, 480 px wide, right 54, centred vertically, whole and uncropped                                                     |

No line of the card is accent green.

### 5.10 Store promo tile — extend `chrome-tile.tsx`

440×280, ground `brand-umber`, one row centred (decision 27): `bird-contour-light.svg` 196 px wide;
an 18 px gap; then `Movar` in the display family 800 at 48 px, tracking −2%, `brand-white`, and 12 px
below it "Keep the internet in your language." on two lines, sans 400, 20 px, `brand-linen`. No accent
dot. The row stays local to this file until a second surface needs it. Then
`pnpm --filter @movar/extension screenshots` rewrites `store-assets/chrome/promo-tile-440x280.png`.

### 5.11 Safari web app bar — extend

- `HostLayout.tsx:99-119` `BrandBar` renders `BrandLockup`; the doc comment above it (`:91-94`)
  describes the old letter. The `.brand-letter` and `.brand-dot` rules (`styles.css:336-340`), the
  `--font-brand` override (`:90`) and the Manrope imports (`:53-54`) go.
- `vite.config.ts:71-72` has a comment about "the 1.8 KB brand PNG"; it is stale once the file is
  deleted (§5.5).
- `sync-safari-app.mts:113-116`: the policy becomes
  `default-src 'self'; font-src 'self' data:; img-src 'self' data:` (§3).
- `AboutView.swift:105-110` has a comment about Manrope; `LargeIcon` itself is a file swap (§5.5).
- **Visual.** The safari-host-app (28) and sticky-nav (2) baselines.

### 5.12 Store screenshot logo row — extend

`tooling/store-listing/src/render/pieces.ts:209-223` draws the head as an image of
`head-free.svg` at `logo.markSize`. In `LogoRow` (`:225-257`) the gap becomes `0.25 × markSize`
and the tracking `-0.02em`; the name stays the string it is today. `logo.ts` and the
`markTile` / `markLetter` / `markDot` palette keys are deleted. Test: `render-shape.test.ts`.
If satori cannot draw the file as an image, stop and report; do not redraw the head as paths.

### 5.13 Manrope — removal sweep

Manrope is loaded at weight 800 for one job, the old mark's letter and wordmark
(`apps/extension/src/styles/globals.css:16`). Nothing else is set in it: the article charts are
Fixel Text (`chartKit.tsx:94`).

- **The dependency.** `@fontsource/manrope` leaves the `package.json` of extension, marketing,
  safari-host-app, ui and e2e, and the lockfile: `pnpm install --lockfile-only` in the worktree,
  which rewrites `pnpm-lock.yaml` and nothing else. Never a plain install in a worktree.
- **The imports.** `apps/extension/src/styles/globals.css:18-19`,
  `apps/marketing/src/styles/global.css:20-21`, `apps/safari-host-app/src/styles.css:53-54`, and
  the three `.storybook/preview.css` files.
- **The notices.** `.fallowrc.json:48`, `scripts/gen-third-party-notices.mts`, both
  `THIRD-PARTY-NOTICES.md` files, and `third-party-notices.test.ts:51,71`.
- **Code that goes with its component:** `tokens.ts:228` (§5.6), `action-icon-svg.ts:178` (§5.4),
  `generate-icons.mts` and both `icon.svg` files (§5.5, §5.8), `HostLayout.tsx:108` (§5.11),
  `action-icon.visual.spec.ts` (§5.4).
- **Comments that name it as current:** `globals.css:4,16`, `global.css:18`,
  `safari-host-app/src/styles.css:22,88-90,211`, `sync-safari-app.mts:111`,
  `apps/e2e/src/fixtures/options.ts:106` and `popup.ts:19,157`,
  `apps/marketing/plugins/remark-inline-chart.mjs:10` (already wrong: the charts are Fixel).
- **Left as they are**, because they describe the past correctly: `scripts/subset-fixel.mts:7,35`,
  `tooling/eslint-config-movar/configs/ukrainian.js:14`, the "Manrope-era" notes at
  `globals.css:63` and `global.css:292`, the changelogs, `design-brief.md`,
  `docs/articles/movu-rakhuyut.research.md`, `store-assets/STORYBOOK-PIPELINE-PLAN.md`.

Afterwards `git grep -il manrope` lists only the files of the last bullet.

### 5.14 Docs — rewrite from the brandbook

- `docs/styleguide.md`: the accent rows and the paragraph under them (`:67`, `:74-82`); the
  forest scale's star (`:27-28`); the Manrope row and the wordmark role (`:127-142`); §4 "Brand
  mark" (`:196-228`) rewritten as the family, which file goes where, clear space, smallest sizes
  and misuse; §5.1 (`:232-244`) rewritten as the toolbar looks of §5.4; the Avoid list
  (`:353`, decision 12).
- `docs/copy.md:596` repeats the Avoid list; `:309` names Manrope.
- Agent guides that describe the old mark or Manrope as current: `packages/ui/AGENTS.md:67`,
  `packages/fonts/AGENTS.md:22-26,74`, `apps/marketing/AGENTS.md:283,316-317`,
  `apps/e2e/AGENTS.md:47`. The root `AGENTS.md` only gains the `@movar/logo` row (§5.1).
  `docs/native-shells.md:161,170`.
- `.claude/design-profile.md`: the accent row, and one line that the logo is `@movar/logo`.
- A changeset (`pnpm changeset`) for the extension and the marketing site.

## 6. Composition

**The lockup rule** (`08-wordmark.png`): head height H; name at 0.62 H; gap 0.25 H; name centred
on the head; clear space of half H on every side. Stacked: name at 20% of the bird's width, 7% of
it below the bird.

**Which file, by size** (`02-placement.png`, `03-space-and-size.png`): under 48 px the head has no
tile (`head-free`); from 48 px a slot that shows the file as it is takes `head-round-linen`; a
slot the system masks takes the full-bleed `head-tile-*`. The whole bird appears only where it has
240 px of width. The bird is never cropped, boxed, mirrored, tilted or recoloured
(`10-misuse.png`).

**Between sizes.** Nothing scales fluidly. Every mark is a fixed size per surface; the marketing
header keeps its 28 px head at both 1280 and 390.

**Build order, one branch (`feat/kestrel-brand`), one PR:**

1. `@movar/logo` (§5.1).
2. Tokens and the copies of the fill (§5.6, §5.7), with the style guide's colour tables.
3. `BrandMark`, `BrandLockup`, the toolbar strings and the badge (§5.2–§5.4).
4. The icon script and its outputs (§5.5).
5. Call sites: popup, onboarding, Safari host app, marketing, social card, promo tile, store
   renderer (§5.8–§5.12).
6. Manrope out (§5.13). Docs and the changeset (§5.14).
7. Last, because every earlier step moves them: the visual baselines, in the container
   (`pnpm e2e:baselines`, `pnpm e2e:baselines:marketing`), then a comparison run as
   `docs/testing.md:213-236` describes. `--update-snapshots` passing proves nothing by itself.

Steps 2 and 3 touch disjoint files and can run side by side. Regenerate the baselines once, at
the end; an early regeneration conflicts with every marketing PR that lands meanwhile.

**Acceptance** (skill step 5). Capture the marketing header at 1280 and 390, the popup's crash
state, onboarding, the Safari host app's About tab, the seven toolbar PNGs at 16 and 32 px on
`#f1f3f4` and `#202124`, the social card and the promo tile, and compare each with its reference
image line by line. Load the built extension in a browser and look at a `blocking` tab, an
`attention` tab and a paused one: `!` on red over the head, the pause sign in its lower left, and no
badge in any other state. Then one sweep
for the old mark: no `r` letter mark, no `brand-letter`, no
`Manrope`, no `#15803d` that §5.7 does not account for.

## 7. Out of scope

- **The framed store screenshots and the movar.fyi drum images** (47 files under
  `apps/extension/store-assets/screenshots/`, 16 WebPs under `apps/marketing/public/listing/`).
  They show the old mark and the old green until `.github/workflows/store-listing.yml` is
  dispatched after this merges; that run opens its own PR. Do it before the release that ships
  the kestrel.
- **The stores themselves.** New icons and tiles reach AMO, the Chrome Web Store, Edge and the
  App Store only with a release.
- **A scene.** The owner ruled it out for the mark and the icon (§2). A wide picture of the
  bird over a field, for a card or a band, was sketched and is not part of this change.
- **The popup's applied row** (decision 14).
- **New placements.** No logo is added to `README.md`, the footer or the options page, where
  there is none today.
- **The rest of the family** and the tools that derive it. They live in the brand kit, a folder on
  the owner's Mac outside this repository; the brandbook's section 12 lists them. Bringing the
  derivation into the repository is its own change.
- **`docs/design/host-app/anatomy.md:231-232`** and `design-brief.md` describe the old values as
  a record of their day. They are not rewritten.
- **Edge's 300 px icon**, which the store checklist lists as missing today.
