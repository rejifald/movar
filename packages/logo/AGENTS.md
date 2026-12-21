# Logo — `@movar/logo`

Ships Movar's logo family as SVG files. No JavaScript, no TypeScript entry.

## What it does

The files in `svg/` are the logo. Nothing else in the repo carries the artwork:
a surface that needs it imports a file from here.

| File                     | Shows                                     | Used for                                                            |
| ------------------------ | ----------------------------------------- | ------------------------------------------------------------------- |
| `head-free.svg`          | the head, no tile                         | any mark under 48 px; toolbar icon art; `icon.svg`; site header     |
| `head-free-idle.svg`     | the head, idle                            | toolbar icon in the paused, off and exempt states                   |
| `head-round-linen.svg`   | the head on a round linen tile            | a slot of 48 px or more that shows the file as it is; store icons   |
| `head-tile-linen.svg`    | the head on a full-bleed linen tile       | a slot the system masks: app icon, Mac icon, `apple-touch-icon.png` |
| `head-tile-umber.svg`    | the head on a full-bleed umber tile       | the app icon's dark slot                                            |
| `head-tinted.svg`        | the head for the tinted app icon          | the app icon's tinted slot                                          |
| `head-idle.svg`          | the head, idle                            | the diagnostics extension's icons                                   |
| `glyph.svg`              | the head in one flat colour               | `BrandMark`'s `glyph` variant at 24 px and up, as a CSS mask        |
| `glyph-small.svg`        | the same, the eye's glint dropped         | `BrandMark`'s `glyph` variant under 24 px (16 to 24), as a CSS mask |
| `bird-plain.svg`         | the whole bird                            | the social card, where it has 240 px of width or more               |
| `bird-contour-light.svg` | the whole bird, contour, for dark grounds | the store promo tile                                                |

The two `glyph` files carry no colour of their own (`fill="currentColor"`, an
internal `<mask>`): the caller's text colour comes through a CSS mask, so unlike
every other file they are used as a mask, not shown as an image. They are cut
from the designer's own shapes: a derived file may recolour one of them, leave
it open or remove it, and never adds or changes one.

The bird is never cropped, boxed, mirrored, tilted or recoloured, and appears
only where it has 240 px of width.

## Boundaries & invariants

- **Never edit an SVG by hand.** The files are exported artwork; replace a file
  with a fresh export.
- **Always use a file as an image** (`<img src>`, CSS `url()`, a bundler asset
  import), **never inline it into a page.** Every file uses the same class names
  (`.cls-1` …) and ids with different values per file, so two inlined files
  overwrite each other's styles and gradients.
- **Files are self-contained:** no `<text>`, no `font-family`, no `http`
  reference (namespace declarations aside). `test/svg-self-contained.test.ts`
  asserts it over every `.svg` in `svg/`.
- **The table above is the list.** `test/logo-files.ts` holds the same names in
  one constant; `test/svg-listed-files.test.ts` asserts each exists and that the
  seven `head-*` files and the two `glyph` files have a square `viewBox`. A file in `svg/` that is not
  listed does not fail it.
- **No path crosses a package boundary.** Consumers name a file through the
  package specifier, never through `../../packages/logo/…`.

## Public API

One export pattern, `./svg/*`, the same shape `@movar/fonts` uses for
`./files/*`. Because the pattern covers the directory, adding a file to `svg/`
needs no change here.

```ts
// bundler (Vite/Astro/WXT): the import is the file's URL
import markUrl from '@movar/logo/svg/<file>.svg';

// Node script: resolve the file path through the specifier
import { fileURLToPath } from 'node:url';
const markPath = fileURLToPath(import.meta.resolve('@movar/logo/svg/<file>.svg'));
```

A consumer must list `@movar/logo` as a `workspace:*` dependency for either to
resolve.

## Layout

```
svg/    # the logo files, committed artwork
test/   # self-containment guard over every file in svg/; the listed names and their checks
```

## Dependencies

None at runtime.

## Consumers

`packages/ui`, `apps/extension`, `apps/marketing`, `tooling/store-listing`, `apps/e2e`.
