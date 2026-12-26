# Movar — Styleguide

Source of truth for Movar's visual language. Carried over verbatim from the Claude Design handoff bundle (`OHrMRUX4raYD8pu67DNiUA`, May 2026). The brand was iterated through chat; what's here is the locked decision, not the explorations.

**Personality.** Quiet conviction. Confident, calm, principled. Never loud or performative.
**Posture.** Effortless. Click once, then forget — the product disappears, only its effect remains.
**Heritage.** Modern European. Flat, geometric, typographic. In the family of Monobank, Diia, the Privatbank rebrand.

The brand has **one accent** (forest) on **one neutral** (stone-warm). The accent is reserved for moments Movar acted on the user's behalf.

---

## 1. Color

### 1.1 Forest — accent

The single confident hue. Use only on elements that represent Movar acting on the user's behalf.

| Step | Hex     | Role / use                                                |
| ---- | ------- | --------------------------------------------------------- |
| 50   | #F0FDF4 | `--accent-surface` — section wash, applied zone           |
| 100  | #DCFCE7 | `--accent-soft` — subtle badge, row highlight             |
| 200  | #BBF7D0 |                                                           |
| 300  | #86EFAC | `--accent-text` / `--accent-deep` (dark)                  |
| 500  | #22C55E |                                                           |
| 600  | #16A34A |                                                           |
| 700  | #15803D | **★ `--accent`** (dark) — correction applied, primary CTA |
| 800  | #166534 | **★ `--accent`** (light), `--accent-text` (light)         |
| 900  | #14532D | `--accent-deep` — hover, text on accent-surface           |

Forest sidesteps the obvious flag pairing — yellow + blue reads political; forest reads _principled_. Pair with stone for warmth.

### 1.2 Stone — neutrals

Slightly warm slate. Reads modern but not sterile. Works against both light and dark browser chrome.

| Step | Hex     | Role / use                                  |
| ---- | ------- | ------------------------------------------- |
| 50   | #FAFAF9 | `--bg` (light)                              |
| 100  | #F5F5F4 | `--surface-2` (light)                       |
| 200  | #E7E5E4 | `--border` (light)                          |
| 300  | #D6D3D1 | `--border-strong` (light)                   |
| 400  | #A8A29E | `--ink-soft` (dark)                         |
| 600  | #57534E | `--ink-soft` (light)                        |
| 700  | #44403C | `--ink` (light) / `--border-strong` (dark)  |
| 800  | #292524 | `--surface-2` (dark)                        |
| 900  | #1C1917 | `--ink-strong` (light) / `--surface` (dark) |
| 950  | #0C0A09 | `--bg` (dark)                               |

### 1.3 Semantic tokens

The product references semantic names, not raw stone steps. Light values from `:root`, dark from `[data-theme="dark"]` (or `prefers-color-scheme: dark`).

| Token              | Light   | Dark    | Use                                             |
| ------------------ | ------- | ------- | ----------------------------------------------- |
| `--bg`             | #FAFAF9 | #0C0A09 | Page background                                 |
| `--surface`        | #FFFFFF | #1C1917 | Popup body, options card                        |
| `--surface-2`      | #F5F5F4 | #292524 | Inset surface, secondary chip                   |
| `--surface-3`      | #EDEAE6 | #322E2B | Tertiary surface, disabled glyph background     |
| `--border`         | #E7E5E4 | #2E2A27 | Hairlines, dividers                             |
| `--border-strong`  | #D6D3D1 | #44403C | Stronger border, toggle track                   |
| `--ink-faint`      | #525252 | #A3A3A3 | Captions, mono meta, faint hairline labels      |
| `--ink-soft`       | #57534E | #A8A29E | Secondary copy, sub-labels                      |
| `--ink-medium`     | #524D48 | #B3ADA7 | Dim body/label — the rung between soft and body |
| `--ink`            | #44403C | #D6D3D1 | Body copy                                       |
| `--ink-strong`     | #1C1917 | #FAFAF9 | Display type, wordmark, headings                |
| `--accent`         | #166534 | #15803D | Correction applied, primary CTA — **a fill**    |
| `--accent-text`    | #166534 | #86EFAC | Accent-coloured **text** on ordinary chrome     |
| `--accent-deep`    | #14532D | #86EFAC | Hover, text on accent-tinted surfaces           |
| `--accent-soft`    | #DCFCE7 | #14532D | Subtle badge, row highlight                     |
| `--accent-surface` | #F0FDF4 | #122A1D | "Applied" zone wash                             |
| `--accent-on`      | #FFFFFF | #FFFFFF | Foreground over solid accent                    |

**`--accent-on` holds still between themes; `--accent` does not.** They are the _fill_ pair —
a solid forest button with white on it. The fill differs per theme: #166534 (forest 800,
"Deep") on light, #15803D (forest 700) on dark. White clears 4.5:1 on both (7.1:1 on light's
fill, 5.0:1 on dark's). Deep scores 2.45:1 against the dark surface #1C1917 and a control
needs 3, which is why dark keeps #15803D. On light screens the fill and `--accent-text` are
now the same green. Everything else in the family flips too: the two surfaces invert from
pale pastels to dark tints, and `--accent-deep` becomes the _brighter_ emphasis green.

The brand green is not a success colour: it never marks a passed check or a saved form.

The forest fill is **not a text colour on dark**: as text #15803D scores 3.0–3.9:1
on every dark surface, below the 4.5:1 floor. That is what `--accent-text` is for — use it
for accent-coloured text, `--accent-deep` for text sitting on an accent-tinted surface, and
reserve `--accent` for fills. `apps/e2e/src/marketing/marketing.contrast.spec.ts` enforces
this on every page in both themes.

### 1.4 Contrast floors

Two bars, and the difference between them is the point.

| Bar     | Ratio | Applies to                                                          |
| ------- | ----- | ------------------------------------------------------------------- |
| `AA`    | 4.5:1 | Every text token, on every surface it is painted on, in both themes |
| `PROSE` | 6.5:1 | The ink ramp and `--accent-text`, on `--bg` and `--surface`         |

`AA` is the legal minimum. `PROSE` is the one that matters, because the muted end of the
light ramp once sat _exactly_ on the legal minimum — `--ink-soft` at 4.58:1 against the same
token's 7.83:1 in dark — and every check passed while the site rendered its body copy pale
grey. **A floor is not a target.** Light and dark are now within 1.35× of each other on the
muted rungs, and that parity is itself asserted.

Enforced in two places, because neither alone is enough:

- `packages/theme/src/tokens.test.ts` checks the token pairs directly. It needs no browser,
  and it sees pairs that never render in a default page state — it is what caught
  `--danger-on` (white) staying put while `--danger` flipped to a light red underneath it,
  a 2.77:1 combination applied by script on a runtime event.
- `apps/e2e/src/marketing/marketing.contrast.spec.ts` measures what actually paints, which
  is what catches a component that opts out of the token system altogether.

An **"on" colour is only theme-stable when it clears the floor on the fill of each theme.**
`--accent-on` may hold still because white clears 4.5:1 on both accent fills; `--danger-on`
may not, and no longer does.

### 1.5 Applied moment

The accent is allowed to speak. The pattern is a static accent marker (a filled dot or check) on `--accent-surface` with `--accent-deep` text:

> ● **Correction applied.** _This is the only moment Movar speaks — and it speaks in this one color, this one tone._

---

## 2. Typography

| Family            | Weights            | Used for                                                                                          |
| ----------------- | ------------------ | ------------------------------------------------------------------------------------------------- |
| **Fixel Display** | 700, 800           | Headings and hero. The display optical cut.                                                       |
| **Fixel Text**    | 400, 500, 600, 700 | Body, UI, labels, eyebrows. The text optical cut.                                                 |
| **IBM Plex Mono** | 400, 500, 600      | Locale codes, tokens, header meta, code. Carries the technical register without going industrial. |

Fixel is by MacPaw and AlfaBravo, under the SIL Open Font License; `@movar/fonts`
ships it subset to Latin + Cyrillic. The name "Movar" is set in the display
family at weight 800; there is no separate brand face.

### 2.1 Roles

| Role     | Family        | Size         | Weight          | Tracking       | Notes                                                  |
| -------- | ------------- | ------------ | --------------- | -------------- | ------------------------------------------------------ |
| Display  | Fixel Display | 28 – 56 px   | 700 / 800       | −2 % to −4.5 % | Headings, hero                                         |
| Body     | Fixel Text    | 17 – 18 px   | 400 / 500       | −0.5 %         | Marketing, long-form, options copy                     |
| UI       | Fixel Text    | 12 – 15 px   | 400 / 500 / 600 | −0.5 %         | Popup labels, button copy                              |
| Mono     | IBM Plex Mono | 10.5 – 14 px | 400 / 500 / 600 | 0              | Locale codes, headers, meta                            |
| Wordmark | Fixel Display | per surface  | 800             | −2 %           | The name beside the mark (§4.1) · no full stop, no dot |

### 2.2 Font features

**Do not set `font-feature-settings` on body text.** Fixel's default forms are the
ones we want. The list `"ss01", "ss02", "cv11"` shipped against Fixel
by mistake and had to be removed: in Fixel `ss01` is "Curved diagonals AMNVWY" and
`ss02` is "Curved diagonals XKYaZhe", which between them redraw **А М У Ў Ж К Х Я**
— every Cyrillic heading quietly got alternate letterforms. `cv11` is not a Fixel
feature at all.

Fixel does carry 14 stylistic sets, `ss14` among them being the 18 Ukrainian
pictograms. Enabling any of them is a deliberate design decision, per-element,
never on `body`.

- Numerals: `font-variant-numeric: tabular-nums;` on counters and metadata.

### 2.3 Bilingual samples

The brand is bilingual UA/EN by default. Fixel was drawn Cyrillic-first and its
Ukrainian layout is complete (Ґ ґ Є є І і Ї ї, and the U+02BC apostrophe) —
verify both renders before locking type at any new size.

```
Тримай інтернет
у своїй мові.
```

```
Many Ukrainian sites ship both UA and RU versions but default to Russian
regardless of the user's stated preference. Movar fixes this automatically.
```

```
accept-language: uk-UA, uk;q=0.9, en;q=0.7
user-locale.preferred: ["uk", "en"]
block.languages:       ["ru", "be"]
rule.search.engine:    strip-cyrillic-ru
```

---

## 3. Shadows

| Token         | Light                                                               | Dark                                                        |
| ------------- | ------------------------------------------------------------------- | ----------------------------------------------------------- |
| `--shadow-sm` | `0 1px 2px rgba(20,15,5,.04), 0 1px 1px rgba(20,15,5,.03)`          | _(unchanged)_                                               |
| `--shadow-md` | `0 6px 24px -10px rgba(20,15,5,.12), 0 2px 6px rgba(20,15,5,.04)`   | `0 6px 24px -10px rgba(0,0,0,.6), 0 2px 6px rgba(0,0,0,.4)` |
| `--shadow-lg` | `0 24px 60px -20px rgba(20,15,5,.18), 0 6px 18px rgba(20,15,5,.06)` | `0 24px 60px -20px rgba(0,0,0,.7)`                          |

`shadow-md` is the options card. `shadow-lg` is the popup. `shadow-sm` is for inline mocks (Chrome Web Store tile etc.).

---

## 4. Brand mark

The mark is a kestrel (боривітер). Its head is the mark on every small surface; the whole bird appears only where it has room. The old `r.` mark is gone and shows on no surface.

### 4.1 The family and the lockup

The files are `@movar/logo` ([`packages/logo`](../packages/logo/AGENTS.md)); its guide lists every file and what it is for, and is the one place that list lives. Inside the product the mark is drawn by `BrandMark` ([`packages/ui/src/brand-mark.tsx`](../packages/ui/src/brand-mark.tsx)) and the head with the name by `BrandLockup` ([`packages/ui/src/brand-lockup.tsx`](../packages/ui/src/brand-lockup.tsx)). Use them; do not redraw the bird.

The name is written in the language of the surface: «Мовар» in Ukrainian, "Movar" in English (`BRAND_NAME` in `@movar/brand`). It is set in Fixel Display 800 at −2 % tracking: no full stop, no `.fyi`, no accent-coloured part. A picture shared by every locale, such as the Chrome promo tile, uses "Movar".

Its colour is near black on a light ground (`brand-black` #1C1917) and near white on a dark one (`brand-white` #FAFAF9); on product chrome `brand-ink` flips between the two. Never brown, cream or the accent.

**Horizontal lockup**, with H the head's height:

- the name is set at 0.62 H, centred on the head;
- the gap between head and name is 0.25 H;
- the clear space is H / 2 on every side.

**With the whole bird** the head is not repeated: the social card and the store promo tile set the name alone and let the bird be the logo.

The three horizontal ratios are the brand rule and live only in `BrandLockup`. A surface whose type scale has no such step takes the nearest one, as the site header does.

### 4.2 Which file goes where

- **Under 48 px**: the head with no tile (`head-free`).
- **From 48 px**, in a slot that shows the file as it is: the head on a round linen tile (`head-round-linen`).
- **In a slot the system masks** (an app icon, a touch icon): a full-bleed tile (`head-tile-*`), which the system clips.
- **The whole bird** only where it has 240 px of width or more. The store promo tile (196 px) is the one exception.

Nothing scales fluidly: every mark is a fixed size per surface.

### 4.3 Smallest sizes and clear space

| Mark              | Smallest                                |
| ----------------- | --------------------------------------- |
| Head, no tile     | 16 px                                   |
| Head on a tile    | 48 px (below it, drop the tile)         |
| Horizontal lockup | a 20 px head (below it, the head alone) |

Clear space: a quarter of the tile around the head tile, an eighth of the bird's width around the bird, half the head's height around the lockup. Nothing enters it: no text, no page edge, no other logo.

### 4.4 Derived files

There is no one-colour version of the head. Where a mark is needed, use the colour head.

A derived file may recolour one of the designer's shapes, leave it open or remove it. It never adds a shape and never changes one.

### 4.5 Misuse

Never crop, box, mirror, tilt, stretch, shadow or recolour the bird, and never draw on it: no mark, sign or cut-out on the drawing, and no shape added to it. State is shown by the colour of the head and by the browser's own badge (§5.1), not by anything on the bird. The plain bird does not go on a dark ground: the store tile uses the light-outline file there. No full stop and no green accent beside the name. See [`reference/10-misuse.png`](design/kestrel-brand/reference/10-misuse.png).

---

## 5. Iconography

### 5.1 Toolbar action icon — one bird, a pause sign and the browser's badge

One head in every state. The colour head says Movar is installed; the popup says what it is doing on the tab. Two signs are added to it: a pause sign, drawn on the head while Movar is paused, and the browser's own badge on a tab that needs a click.

| State               | Head   | Sign                                  | Meaning                                               |
| ------------------- | ------ | ------------------------------------- | ----------------------------------------------------- |
| `default`, `active` | colour | none                                  | Movar is on and the page is already in your language. |
| `blocking`          | colour | none                                  | Movar is hiding blocked-language content on this tab. |
| `exempt`, `off`     | colour | none                                  | Told to leave this site alone, or switched off.       |
| `paused`            | colour | pause sign, drawn in the lower left   | Paused everywhere, or snoozed for this site.          |
| `attention`         | colour | `!` on `#B91C1C`, the browser's badge | The tab needs a click: reload or recover.             |

`exempt` and `off` look the same as a working tab; the popup says which. `default` is the look before a tab has reported.

**The pause sign** is the one thing drawn on the bird: two near-white bars (`brand-white`) on an umber chip (`brand-umber`) with a linen keyline (`brand-linen`), in the icon's lower left, where it covers plain cheek and leaves the eye and the beak clear. It is drawn on a 32-unit grid with every edge on an even unit, so the 16 px icon gets whole pixels. `actionIconSvg` in `@movar/ui` adds it to the head; it is not a logo file, and no logo file changes.

**The badge** covers the bird's beak, so it is kept for the one state that asks for a click: never a count, never good news. Its colour is fixed, not a token: one badge has to read on light and dark toolbars, so `!` takes the dark-safe red. Safari draws the badge in a red of its own.

**No picture is grey.** Safari paints a toolbar icon with no colour in it in its accent colour, so a grey head showed there as a blue bird. The head needs no tile either: its hood is darker than a light toolbar and its cheek lighter than a dark one, so one file reads on both. See [`reference/07-toolbar.png`](design/kestrel-brand/reference/07-toolbar.png) and [`reference/11-toolbar-states.png`](design/kestrel-brand/reference/11-toolbar-states.png); both still draw a count, a grey head and nothing on the bird, which [decisions 24 and 29](design/kestrel-brand/anatomy.md) replaced.

### 5.2 Glyph sizes — the icon ladder

`12 / 14 / 16 / 20 / 24 px` — the curated set every in-product icon glyph is sized from (`iconSize` in [`@movar/theme`](../packages/theme/AGENTS.md); all glyphs are lucide).

**Optical, like the type ramp — not the 4px grid.** A glyph is sized to sit beside text, so this ladder answers to the same logic as `text-ui-*` and takes the same exemption from the grid. `14` is off-grid deliberately: it's the beside-`text-ui-sm`/`base` rung, and snapping it to 16 fattens every inline glyph in the popup. The rungs step ~1.15–1.25×, coarser than the type ramp on purpose — 10.5 px vs 11.5 px text changes which characters still resolve, whereas a 12 px vs 13 px glyph differs by a sub-pixel of stroke and nothing else. Near-duplicate one-offs are therefore two names for one size, not two roles.

| Rung | px  | Role                                                                   | Class    |
| ---- | --- | ---------------------------------------------------------------------- | -------- |
| `xs` | 12  | beside `text-ui-{micro,2xs,xs}` — footer links, chips, checkbox        | `size-3` |
| `sm` | 14  | beside `text-ui-{sm,base}` — inline labels, compact icon buttons       | —        |
| `md` | 16  | controls, list rows, beside `text-ui-{md,lg}`; status-hero badge glyph | `size-4` |
| `lg` | 20  | standalone feature glyph                                               | `size-5` |
| `xl` | 24  | section / marketing feature glyph                                      | `size-6` |

The **status-hero badge** (the popup and crash hero) is the one glyph sized off a _shape_, not text: its `md` (16) fills the 32 px (`size-8`) badge circle at a 1∶2 ratio — the proportion it was designed at before the circle moved onto the size ladder. Match a glyph-in-a-circle to the circle; match everything else to its neighbouring text.

Four rungs coincide with Tailwind's scale, so a class-sized glyph is on the ladder too. `sm` is the one rung with no legal class (`size-3.5` is a banned half-step) and so is only reachable through the numeric `size` prop — which is exactly why prop-sized glyphs drift: no class-based sweep can see them.

Picking a rung: a glyph beside text runs ~1 px larger than that text, because a lucide viewBox carries ~2/24 of padding, so matching the box to the text undersizes the ink. Guidance, not law — a call site may hold a neighbouring affordance's rung instead, and should say so when it does.

Sized by their own logic and **off** this ladder: the brand mark (a logo — §4.3), schematic miniatures that draw a page rather than chrome, and the store storyboards, which imitate third-party chrome on purpose.

---

## 6. Surfaces

### 6.1 Popup (360 px)

Container:

```
width: 360px
background: var(--surface)
border: 1px solid var(--border)
border-radius: 14px
box-shadow: var(--shadow-lg)
overflow: hidden
font-family: Fixel Text (body)
color: var(--ink-strong)
```

Regions, top to bottom:

| Region           | Padding      | Border          | Notes                                                                                                                                                                                                                                                                                   |
| ---------------- | ------------ | --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `popup-hd`       | 16 / 18 / 14 | bottom hairline | Brand (mark 18 px + "Movar" display 700 16 px) ↔ status pill (mono 10.5 px, accent, leading dot)                                                                                                                                                                                        |
| `popup-current`  | 18 / 18 / 16 | bottom hairline | `linear-gradient(180deg, var(--accent-surface), transparent)` background. URL (mono 11.5 px ink-soft) above an "applied" row: accent check circle 22 px + 15 px ink-strong 500 label. Detail line below at 12.5 px with strikethrough/accent for the language transition (`ru` → `uk`). |
| `popup-controls` | 14 / 18      | —               | Stack of ctrl-rows, 10 px vertical padding each. Two-column: left col is label (13.5 px ink-strong) + sub (12 px ink-soft), right col is toggle.                                                                                                                                        |
| `popup-list`     | 14 / 18      | top hairline    | Header (mono 10.5 px uppercase, 0.1 em tracking, ink-faint) with right-aligned `<span>` ink-soft. Each item: 8 px vertical, three columns (site mono 11.5 px ink-strong / tag mono 10.5 px on accent-soft / when mono 10.5 px ink-faint).                                               |
| `popup-ft`       | 12 / 18      | top hairline    | Mono 11 px ink-soft. Right link: ink-strong with `border-bottom: 1px solid var(--border-strong)`, accent on hover.                                                                                                                                                                      |

Toggle (36 × 20 pill): `--border-strong` track off, `--accent` track on; 16 × 16 white thumb with `0 1px 2px rgba(0,0,0,.2)`.

### 6.2 Options page

Container:

```
background: var(--surface)
border: 1px solid var(--border)
border-radius: 14px
box-shadow: var(--shadow-md)
overflow: hidden
```

| Region     | Padding | Border          | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ---------- | ------- | --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `opt-hd`   | 18 / 28 | bottom hairline | Brand (mark 22 px + "Movar" display 700 18 px + mono 10.5 px version) ↔ horizontal nav (13 px ink-soft, active gets `--surface-2` chip). **Design intent, not shipped:** the options page defers its header to the host's `chrome://extensions/?options=…` modal (title bar + close), so this bar isn't rendered — see `apps/extension/src/entrypoints/options/App.tsx`. The `BrandMark` default is the popup brand bar's 20 px, not this 22. |
| `opt-body` | 36 / 28 | —               | Grid: main (1fr) + aside (240 px) · 56 px gap                                                                                                                                                                                                                                                                                                                                                                                                 |

Main:

- Heading 22 px display 700 ink-strong.
- Sub 14 px ink-soft.
- `lang-list` — flex column, 8 px gap, max 480 px.
- Each `lang-row`: 12 / 14 padding · `--surface-2` background · 1 px `--border` · 8 px radius. Children: drag handle (3 stacked bars, ink-faint) · ord (mono 11 px, 18 px wide, ink-faint) · flag (22 × 22 circle, `--surface-3` bg, ink-strong display 700 10.5 px letter) · name (14 px ink-strong 500) optional em (13 px ink-soft 400) · code (mono 11 px, ink-soft, in 1 px `--border` chip on `--surface`).
- `lang-row.primary`: `--accent-surface` background, `color-mix(in oklab, var(--accent) 30%, transparent)` border, flag becomes `--accent` bg with `--accent-on` letter.
- `lang-row.blocked`: 0.55 opacity, name gets strikethrough in `--ink-faint`, replace code chip with `badge-blocked` (mono 10 px, uppercase, 0.08 em tracking, `--surface-3` bg, `--ink-soft` color).

Aside:

- 12.5 px ink-soft, line-height 1.6, padded-left 16, left hairline.
- Optional heading: 13 px display 600 ink-strong.

### 6.3 Topbar (marketing / brand guide)

Not a product surface, but referenced from the design HTML:

- Sticky, z 50, 14 / 48 padding.
- Backdrop: `color-mix(in oklab, var(--bg) 88%, transparent)` + 20 px blur with 140 % saturation.
- Bottom hairline.
- Brand left (mark 22 px + "Movar" 16 px display 700). Meta right (mono 11 px ink-soft, 6 px-gap items separated by 24 px).

---

## 7. Motion

Movar is static. There is no keyframe animation — the only motion is the control transitions: toggles transition `background .2s` and the thumb transitions `left .2s`. Everything else snaps. The blessed durations are `--duration-{fast,base,slow}` (`.12s` / `.15s` / `.2s`) in `motion.css`.

---

## 8. Voice & posture

| Personality | Quiet conviction. Confident, calm, principled. Never loud, never aggressive, never performative. |
| Posture | Effortless. Click once, then forget. The product disappears; only its effect remains visible. |
| Heritage | Modern European. Flat, geometric, typographic. In the family of Monobank, Diia, the Privatbank rebrand. |
| Voice | The applied moment is the only time Movar speaks. It speaks in one color, one tone — "Correction applied." Then it's gone. |

**Avoid.** Tridents. Embroidery as decoration around the product. Military cues. Loud nationalism. Flag-color pairings. The embroidered band on the kestrel's wing is the one place embroidery lives: the owner supplied the drawing with it, and it is never copied out as a pattern.

The summary above is the visual side. For the full copy spec — voice imperatives, naming the antagonist, UA and EN mechanics, length-and-register table, lexicon, nevers, and worked examples — see [`docs/copy.md`](copy.md). Edit user-facing strings (`apps/extension/src/lib/i18n/messages-{uk,en}.ts`, `apps/marketing/src/i18n.ts`, store listings) against that doc, not against this stanza.

---

## 9. Tailwind v4 mapping

In Tailwind v4, the `@theme` directive turns CSS custom properties into utility classes. Both the values and the mapping now live in the [`@movar/theme`](../packages/theme/AGENTS.md) package — the typed source of truth is `packages/theme/src/tokens.ts`, from which `pnpm gen:theme` generates **one self-contained stylesheet per token set** (`color.css`, `typography.css`, `shadow.css`, `motion.css`, `glow.css`, plus the opt-in `space`/`radius`/`size`/`breakpoint`). Each carries both its raw `:root, :host` variables **and** its `@theme` wiring, so an app `@import`s exactly the sets it uses (see `apps/extension/src/styles/globals.css`). Utilities once `@theme` has resolved:

- `bg-surface` `bg-surface-2` `bg-surface-3` `bg-bg`
- `bg-accent` `bg-accent-soft` `bg-accent-surface`
- `text-ink` `text-ink-strong` `text-ink-soft` `text-ink-faint` `text-accent` `text-accent-deep`
- `border-border` `border-border-strong` `border-accent`
- `font-display` `font-sans` `font-mono`
- `text-ui-{micro,xs,sm,base,md,lg,xl}` — the curated UI scale (`lg` = 15 px label, `xl` = 22 px section heading); the whole popup/options UI renders through it, with near-duplicate one-off sizes consolidated onto the nearest step
- `tracking-{display,wordmark,label}` · `leading-{wordmark,aside}` — the brand-divergent type roles (generic tracking/leading keep Tailwind's defaults)
- `shadow-sm` `shadow-md` `shadow-lg`
- `--duration-{fast,base,slow}` — raw duration vars for the §7 control transitions
- Full scales `bg-forest-{50…900}` and `bg-stone-{50…950}` are also exposed for Tremor charts and edge-case shading.

Do not introduce new colors outside the system. If a use case looks like it needs one, the answer is to find the semantic token that already covers it. (The one sanctioned exception is the marketing hero's decorative `--glow-{primary,secondary}` aurora — emerald/teal, tokenised in `glow.css`, used only for the ambient hero wash, never on product chrome.)
