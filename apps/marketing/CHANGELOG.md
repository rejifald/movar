# @movar/marketing

## 0.2.0

### Minor Changes

- 6cb9fcc: The install button reads "Install" with a download icon on every browser, and the browser's name stays in its accessible name. A browser that can't run Movar (every Android browser except Firefox, in-app browsers, other mobile systems) or that can't be recognised now goes to /install. Before, Android Chrome and the Threads in-app browser saw only "Add to Firefox for Android", and unrecognised browsers went to GitHub releases. /install drops the eyebrow, intro and browser tabs. It shows the steps for the browser it is open in, then «Де ще працює Мовар» with every supported browser linked to its store. On an unsupported browser it says so and lists where Movar works instead. The header and footer install links route the same way.
- d26c8eb: Movar has a new logo: a kestrel. The name beside it follows your language: «Мовар» in Ukrainian, "Movar" in English. The toolbar button shows the bird's head. Its badge no longer counts hidden items: it shows only a `!`, when a tab needs a click. The popup still says what is hidden.

### Patch Changes

- 23eec7b: The green on light screens is a little deeper, from buttons and switches to charts. Dark screens keep the green they had.
- 05b99a3: The Discord link works again: it now uses an invite that never expires.
- 81854fd: In Ukrainian the extension is now named «Мовар», in the browser's extension list and in the stores.
- 7172832: The privacy policy now says all the things the alarms permission is used for.
- 321b378: The tablet pictures on the home page show the new kestrel logo.

## 0.1.1

### Patch Changes

- Updated dependencies [9922003]
  - @movar/lang-detect@0.0.2

## 0.1.0

### Minor Changes

- e0c60d7: Add the studio band — a credit strip rendered right after the footer on every page, crediting Oleks Crane (the studio that built Movar) and linking to its other projects. Data is a committed, build-time-validated JSON file per locale (`src/data/studio-band.{en,uk}.json`); `ask` is `null` on movar.fyi, since Movar is non-commercial and runs no ads. `@movar/fonts` gains Fixel Display 400 (`fixel-display-400.css`), the band's title weight.

### Patch Changes

- Updated dependencies [e0c60d7]
  - @movar/fonts@0.0.2
  - @movar/ui@0.0.2

## 0.0.4

### Patch Changes

- Updated dependencies [2b5e99c]
  - @movar/brand@0.0.2

## 0.0.3

### Patch Changes

- Updated dependencies [065f597]
- Updated dependencies [deb7d72]
- Updated dependencies [4bb2e87]
  - @movar/theme@0.0.1
  - @movar/brand@0.0.1
  - @movar/ui@0.0.1

## 0.0.2

### Patch Changes

- Updated dependencies
  - @movar/browser-ui@0.0.1

## 0.0.1

### Patch Changes

- Updated dependencies [f558db5]
  - @movar/ui@0.0.1
