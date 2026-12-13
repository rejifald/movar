# Install CTA and /install page: anatomy (direction H)

Approved by the owner on 2026-12-13 after six rounds on a Claude Design canvas
(the canvas is private to the owner; the frozen images in [`reference/`](reference/) are the
spec). This file is the build brief: whoever implements reads this, not the canvas.

## 1. The screen

**Problem.** On Android Chrome and in in-app browsers (Threads, Instagram, …) the only
install button read "Add to Firefox for Android", so visitors concluded Movar is
Firefox-only. Movar runs in six desktop browsers, Firefox for Android, and Safari on
Mac, iPhone and iPad.

**Two surfaces, one rule.** The landing page always shows one install button. All
browser logic (which browsers work where, what to do when this one can't) lives on
`/install` (`/uk/install`), which already detects the browser and shows its steps.

**Detection** (already on this branch, `apps/marketing/src/lib/downloads.ts`):
`resolveInstallTarget(env)` → `store` (with `browser`) | `unsupported` | `unknown`.
`unsupported` = every Android browser except Firefox (in-app webviews included) and any
other non-Apple mobile UA. iOS browsers, in-app ones included, are `store` with
`safari-ios` (App Store). The site cannot tell which app an in-app browser belongs to;
no copy may name the app.

**Viewports.** 390 (phone) and 1280 (desktop; the content column is the existing
`max-w-3xl`). References are drawn at 390 and 640 (the column).

## 2. Decisions and rationale

1. **Landing = one button, no browser list.** The list made the hero heavy; the
   nuance belongs on a page that has room. Rejected: G (the list in the hero, all
   states), F (a "current browser" section), E (share/copy-link row: browsers already
   have share and an address bar).
2. **Button label is generic** «Встановити» / "Install" with a lucide `download` icon,
   never a browser logo. The browser's name stays in the accessible name («Встановити
   в Chrome»). Applies to **every** surface that renders `DownloadButtons` (owner
   decision, 2026-12-13).
3. **Routing.** `store` → that store, as today (incl. the Edge/Safari new-tab handoff
   in `lib/install-handoff.ts`). `unsupported` and `unknown` → `/install` in the same
   tab. `unknown` used to go to GitHub releases; it no longer does.
4. **/install has no eyebrow and no intro**: whoever lands there knows what Movar is.
   Title only.
5. **Steps first, for the browser the page is open in only.** No browser tabs. Step 1
   («Додайте з магазину») carries the install button; later steps carry the existing
   `@movar/browser-ui` illustrations, unchanged. No per-flow heading ("Chrome, Edge,
   Brave і Opera" is gone).
6. **Below the steps, «Де ще працює Мовар»** with the browser list. In the list each
   browser **links to its store** (it is not a step selector: to get another browser's
   steps, open the page in that browser). Rejected: list as a tab selector (archived on
   the canvas).
7. **Unsupported: one statement, no steps.** «**Цей браузер не підтримується.** Щоб
   встановити Мовар, відкрийте цю сторінку в одному з цих браузерів:» then the list.
   "Not supported" (not "doesn't support extensions") because Edge and Samsung on
   Android do run some extensions, just not Movar.
8. **Unknown (and no-JS): no steps**, «Мовар можна встановити в цих браузерах:» then
   the list. "Open in another browser" would be wrong: the visitor may already be in
   one of them.
9. **Logo colour.** Where the list is the call to action (unsupported, unknown) the
   logos are in brand colour. Where an install button exists (store) they are one
   shade (`ink-faint`) and take the brand colour on hover/focus, so the green button
   stays the only accent.
10. **Captions are text, not OS logos**: «компʼютер» / «компʼютер, Android» / «Mac,
    iPhone, iPad». Rejected: OS marks (Simple Icons has no Windows logo; a laptop glyph
    was ambiguous).
11. **Header/footer text links route like the button** (owner decision): store →
    store as today; unsupported/unknown → `/install`; label and logo behaviour
    unchanged. On `/install` itself they point at the browser list anchor
    (`#install-browsers`) instead of reloading the page.
12. **The privacy reassurance card stays** at the end of `/install` (owner decision),
    unchanged.

## 3. Code archaeology

- `components/DownloadButtons.astro` renders on: `Hero`, `Close`, `InstallGuide`,
  `GuideChecker`, `GuideChecklist`, `GuideCallout`, `ReaderCta`, `ReaderStrip`. It may
  render several times per page; its inline script resolves **every** `[data-cta]`
  (never `querySelector`). Keep the `align`, `anchor`, `tone` (`accent` | `inverse`)
  and `width` props and their documented behaviour.
- The "Soon" chip (store with `liveAt === null`) stays: label «Встановити» + chip.
- `lib/install-handoff.ts` `wireInstallGuideHandoff` appends an `sr-only` "(opens in a
  new tab)" hint inside the link. If the accessible name is set with `aria-label`, the
  hint must be folded into it, or it is lost. Pinned by
  `apps/e2e/src/marketing/marketing.install-cta.spec.ts` (store on the link's own
  `target=_blank`, guide as the same-tab navigation; never swap them).
- `onInstallGuide()` reads `[data-install-guide]` on InstallGuide's `<main>`; keep the
  attribute.
- `InstallGuide.astro` `STEP_KINDS` is index-aligned with the i18n `steps` arrays and the
  build throws on a length mismatch. Keep both. `FLOW_BY_BROWSER` maps chrome/edge/
  brave/opera → `chromium`, firefox → `firefox`, safari → `safari`, safari-ios →
  `safariIos`. Firefox for Android uses the `firefox` flow (its illustrations show
  desktop Firefox: existing behaviour, out of scope).
- The Edge note (`data-edge-note`, `t.edgeNote`) shows only for Edge in the chromium
  flow. Keep it.
- No-JS: today every panel renders. With H, SSR renders the **unknown** state (title,
  unknown lead, list, reassurance) with every flow panel `hidden`; the script reveals
  the right one. SSR button href is the `/install` guide (`localeInstallHref`), label
  «Встановити».
- `lib/download-cta.ts` (header/footer) currently sends `unknown` to GitHub
  (`FALLBACK_HREF`) and `unsupported` on the guide to Firefox's store; both change per
  decision 11.
- Marketing visual baselines (`apps/e2e/src/marketing/marketing.visual.spec.ts`,
  headless desktop Chromium = `store`/chrome) change for home, /install and every
  guide/blog page with a CTA. Regenerate per `docs/testing.md` (Docker, amd64).
- Strings in `apps/marketing/src/i18n.ts`, both locales in the same change
  (`docs/copy.md`; Ukrainian apostrophe is U+02BC).

## 4. Component inventory

| Element                                       | Component                             | Verdict                  | Path                                                  | Fidelity                                                                                                                                                                                                                                               | Artboards                                                        |
| --------------------------------------------- | ------------------------------------- | ------------------------ | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------- |
| Install button                                | `DownloadButtons`                     | extend                   | `apps/marketing/src/components/DownloadButtons.astro` | as drawn                                                                                                                                                                                                                                               | H-landing-\*, H-install-desktop-chrome, H-install-mobile-firefox |
| "How to install" link next to the hero button | `Hero` (existing `linkLabel` link)    | reuse                    | `apps/marketing/src/components/Hero.astro`            | **existing, not as drawn**: the artboards drew it centred and underlined under the button; the hero keeps its left-aligned «Як встановити →» link beside the button (decided at acceptance, 2026-12-13: the hero layout is out of this design's scope) | H-landing-\*                                                     |
| Browser list (6 entries, caption, tint mode)  | `BrowserList`                         | new                      | `apps/marketing/src/components/BrowserList.astro`     | as drawn                                                                                                                                                                                                                                               | H-install-\*, G-unknown, G-desktop-chrome-hover                  |
| /install page                                 | `InstallGuide`                        | extend                   | `apps/marketing/src/components/InstallGuide.astro`    | as drawn + kept reassurance card                                                                                                                                                                                                                       | H-install-\*                                                     |
| Step illustrations                            | `@movar/browser-ui` `renderBrowserUi` | reuse                    | `packages/browser-ui`                                 | as drawn                                                                                                                                                                                                                                               | H-install-desktop-chrome, H-install-mobile-firefox               |
| Browser logos                                 | `browserIconPaths` (Simple Icons)     | extend (+ brand colours) | `apps/marketing/src/lib/browser-icons.ts`             | as drawn                                                                                                                                                                                                                                               | all list artboards                                               |
| Header/footer links                           | `wireDownloadCta`                     | extend                   | `apps/marketing/src/lib/download-cta.ts`              | not drawn; decision 11                                                                                                                                                                                                                                 | none                                                             |

## 5. Component entries

### DownloadButtons (extend)

- **Visible label:** always `download.install` («Встановити» / "Install"), preceded by
  the lucide `Download` icon (`lucide-astro`, `size-4`, `aria-hidden`), rendered in SSR.
  No browser logos, no GitHub mark, no Android note, no `addAndroid` label.
- **States:** `store` + live → href = store, accessible name = `download.add[id]`
  (plus " (newTab)" when the handoff is wired), handoff as today. `store` + not live →
  no href, "Soon" chip, accessible name `download.add[id]`. `unsupported` | `unknown` →
  href = `/install` guide (same tab), accessible name = visible label. SSR/no-JS →
  href = guide.
- **Props:** unchanged.
- **Tokens:** unchanged button classes (`TONE`, `WIDTH`).
- **Tests:** update `DownloadButtons.stories.tsx` (states: store, store-soon,
  unsupported, unknown) and `Hero.stories.tsx`; keep the e2e handoff spec green.

### BrowserList (new)

- **Content:** Chrome, Edge, Opera, Brave, Firefox, Safari, in that order. Each entry:
  logo (24px), name (`text-sm font-semibold`), caption below (`text-xs`), whole entry
  one link to `perBrowser[id].href` (Edge → Chrome Web Store bridge, as `perBrowser`
  says). Captions from i18n (`компʼютер` ×4, `компʼютер, Android`, `Mac, iPhone, iPad`).
- **Props:** `lang`, `tint: 'muted' | 'brand'`, `id?` (anchor, default
  `install-browsers`).
- **Layout:** `grid` 2 columns below `sm`, 3 from `sm`; `gap-x-3 gap-y-2`; entry
  `min-h-12`, `gap-2.5` between logo and text.
- **Colour:** `brand` → logo in the browser's brand colour. `muted` → logo
  `text-ink-faint`, on hover/focus-visible the brand colour; name `text-ink-soft`,
  `text-ink-strong` + underline on hover/focus. Caption `text-ink-soft` always.
  Brand colours live next to the logo paths in `browser-icons.ts` (third-party mark
  data, not theme tokens): chrome `#4285F4`, edge `#0078D7`, opera `#FF1B2D`, brave
  `#FB542B`, firefox `#FF7139`, safari `#006CFF`.
- **A11y:** a `ul` of links; logo `aria-hidden`; link text = name + caption. Focus ring
  per the site's existing link focus style. Touch target ≥ 44px.
- **Reference:** `reference/G-desktop-chrome-hover.png` (muted + hover),
  `reference/G-unknown.png` (brand), `reference/H-install-*.png`.

### InstallGuide (extend)

- **Order:** `h1` title → (store) steps section → «Де ще працює Мовар» (`text-base
font-semibold text-ink-strong`) + `BrowserList tint="muted"` → reassurance card.
  (unsupported) statement + `BrowserList tint="brand"` → reassurance card. (unknown /
  no-JS) unknown lead + `BrowserList tint="brand"` → reassurance card.
- **Removed:** eyebrow, intro paragraph, the top-of-page `DownloadButtons`, the tablist
  and its "your browser" badge, per-flow `h2` labels, the card frame around each flow.
- **Steps:** only the detected flow's panel is visible; steps keep the numbered badge,
  title, body and illustration. Step 1 (kind `store`) renders `DownloadButtons
width="stretch" align="start"` under its body. Spacing between steps `gap-7`.
- **Statement:** one `p`, `text-lg text-ink-strong`, lead sentence `font-semibold`,
  action sentence regular, directly followed (`gap-4`) by the list. No hairline.
- **Separators:** a single `border-t border-border` between the steps and «Де ще
  працює Мовар» (matching the reference spacing), none elsewhere.
- **Tests:** a new behaviour spec `apps/e2e/src/marketing/marketing.install-page.spec.ts`
  driving three UAs (desktop Chrome → steps + muted list; Android Chrome → statement,
  no steps, brand list; an unrecognised UA → unknown lead, no steps), both locales.

### download-cta.ts (extend)

- `unsupported` | `unknown` → `link.dataset.guideHref`; on the guide → `#install-browsers`.
  `store` unchanged. Remove the Firefox-on-the-guide special case and the GitHub mark.

## 6. Composition

/install keeps its `main` shell (`px-6 py-16`, `mx-auto max-w-3xl`). Title
`font-display text-4xl sm:text-5xl font-extrabold tracking-display`. `mt-8` title →
first block; `mt-12` between the steps' end and the hairline above «Де ще працює Мовар»;
`mt-10` before the reassurance card (unchanged). Between 390 and 1280 the list goes
2 → 3 columns at `sm`; steps keep today's responsive rail (`pl-12` title, `sm:pl-12`
body).

## 7. Out of scope

- The extension's first-run onboarding and the Safari host app's install guidance (the
  other two mirrored install surfaces) are not touched.
- Android-specific illustrations for Firefox for Android.
- Store-listing copy, README, and any claim surfaces outside the marketing site.
- Header/footer visual treatment (only their routing changes).
