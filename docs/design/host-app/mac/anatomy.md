# Movar for Mac — anatomy of the styleguide rebuild

The Mac window of the Safari wrapper app, rebuilt to the **Movar Mac app styleguide** (a Design
System artifact, 2026-12-26). This file is what the build reads; the pictures it is checked
against are frozen in [`reference/`](reference/). Decided 2026-12-26, read against `origin/main`
`ba5a79dc`.

It **supersedes the macOS half** of [`../anatomy.md`](../anatomy.md) (2026-11-13). That file still
governs the iPhone and iPad app, which this change does not touch. Two of its Mac choices are
reversed here: surfaces and text are the styleguide's Stone neutrals, no longer system colours, and
the selected sidebar row is a neutral fill with no title bar above the pane.

## 1. The screen

- **Purpose.** Three jobs: get the Safari extension switched on, audit a site, hold the four
  settings the extension has. A settings-style utility: one window, a floating sidebar, one pane
  of grouped rows.
- **Who.** Someone who installed Movar from the Mac App Store and opened the app once to turn it
  on; later, someone who runs an audit or changes a setting.
- **Data.** `HostStateModel` (is the extension on), `AuditModel` (the typed address, this
  session's runs, the opened run, progress), `SettingsStore` (priority, skipped sites, hide
  content and its mode).
- **Entry.** Launch. The selected destination is `AuditModel.openedRunID`: the status pane while
  the extension is off, «Новий аудит» otherwise.
- **Viewport.** 940×640 pt, never below 720×480. Light and dark.
- **Sparsest real data.** Extension off, no audits, two languages, no skipped sites, hide content
  off. Every pane must look finished in that state.

Panes, by sidebar destination:

| Destination         | Pane                     | Reference                              |
| ------------------- | ------------------------ | -------------------------------------- |
| first row (the app) | Status: «Мовар у Safari» | `StatusScreen-light.png`               |
| «Новий аудит»       | Audit composer           | `AuditScreen-light.png`                |
| a pending run       | Audit progress           | `Progress-light.png` (parts only)      |
| a finished run      | Report                   | `ReportScreen-light.png`, `-dark`      |
| «Пріоритет мов»     | Language priority        | `PriorityScreen-light.png`             |
| «Пропущені сайти»   | Skipped sites            | `Window-light.png`                     |
| «Ховати вміст»      | Hide content             | `HideContentScreen-light.png`, `-dark` |
| «Про Мовар»         | About                    | not drawn; see §6                      |

## 2. Decisions and rationale

**From the styleguide, built as drawn**

1. A Mac app, not an iPhone list in a window: rows `row-min`, a button as wide as its label,
   nothing pinned to the window's bottom edge.
2. One window, no title bar strip. The pane's title is the only title; the traffic lights sit on
   the sidebar.
3. Every pane opens with its title and one sentence in `label-secondary` saying what is true now.
4. The accent is state only: a switch that is on, the chosen radio, the ring on the chosen
   picture, the progress bar, the pane's one primary button. The selected sidebar row is
   `selection`, a neutral.
5. Content sits in `group` boxes on the `window` ground, rows told apart by inset hairlines. No
   shadow except the sidebar's.
6. Native controls, not restyled: switch, radio, push button, pop-up, text field. The app sets its
   accent colour and leaves them alone.
7. At most one picture per pane (the hide-content tiles).

**How it is built**

8. **The Mac panes are their own views.** They share models, strings and MovarKit leaves with the
   iPhone screens, never a layout. The old screens (`LanguagePriorityView` and the rest) become
   iPhone-only. _Rejected:_ one body per screen with `#if os(macOS)` seams. The two layouts now
   differ in structure (header, tiles, handles, two columns), so every screen would be two
   layouts interleaved.
9. **The shell is drawn by the app on every macOS.** `NavigationSplitView` and
   `.formStyle(.grouped)` need macOS 13 and draw in system colours and the accent selection; the
   floor is macOS 12 and stays there. _Rejected:_ raising the floor (drops users of a shipped
   app), and one path per OS (two implementations to keep alike).
10. **An empty unified toolbar positions the traffic lights.** With it the lights sit at 26 pt
    from the top and left, on the sidebar panel, as drawn. It holds no items and draws nothing.
    Measured on macOS 27: content under the transparent title bar still receives clicks.
11. **Glass on macOS 26 and later, flat below.** On 26+ the sidebar panel is the system's glass
    (`glassEffect`), with no fill, outline or shadow from the app; on 12 to 15 it is `sidebar`
    with `radius-sidebar` and `shadow-sidebar`.
12. **The sidebar has a fixed width.** `sidebar-width`, no divider to drag. _Rejected:_ keeping
    the split view's resizable column, which is what forces the system's sidebar drawing.

**Where the build departs from a drawn detail** (taken in session 2026-12-26; listed for the
owner, each can be reversed in one place). The owner confirmed V2 on 2026-12-26: the explainer
opens in a sheet.

| #   | The styleguide shows                                           | The build does                                                                                                                                                 | Why                                                                                                                                                                                                                                         |
| --- | -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| V1  | «Відкрити налаштування Safari…», «Поділитися…»                 | the shipped strings «Відкрити параметри Safari» and «Поділитися звітом»                                                                                        | `docs/copy.md` is the copy authority: §1.10 bans ellipses, and Safari's own menu says «Параметри». The styleguide's words were drafts.                                                                                                      |
| V2  | «Що таке Мовар Аудит» "opens a pane"                           | the row opens a sheet, as it does today                                                                                                                        | The styleguide also says nothing is pushed and there is no back button. A sheet is the only one of the three that changes no navigation.                                                                                                    |
| V3  | the report's top: matrix and findings                          | the same, plus what the report already carries below them: observations, every rule with its filter, the engine line; a finding opens in place for its details | Dropping them would remove function nobody asked to remove. D4 of the 2026-11-13 anatomy still holds: «Ще N правил пройдено» scrolls to the full list with the filter set to «пройдено».                                                    |
| V4  | EmptyState with a button                                       | Skipped sites, empty: the field row and one ghost row, no second button                                                                                        | The field row above already carries «Додати сайт».                                                                                                                                                                                          |
| V5  | a pop-up button with up-down chevrons                          | a native pull-down menu button whose label carries the up-down chevrons                                                                                        | A pop-up shows a current value; this one adds. The control is native, only its label is ours.                                                                                                                                               |
| V6  | a status sentence that only states                             | Hide content and Status change their sentence with the state (three and two wordings)                                                                          | The styleguide asks for exactly this ("changes when the state does"); the wordings are new copy, §5.9.                                                                                                                                      |
| V7  | Progress: a finished request shows the language that came back | a finished request says «готово»; the answers appear with the report                                                                                           | While it runs the engine reports only a count (`onProgress(done, total)`, `packages/audit-engine/src/collect.ts`). Showing each answer needs the engine to report it. A request with no reply counts as finished too, hence not «відповів». |
| V8  | a 4 pt progress bar; a notice button with a solid neutral fill | the system's bar and the system's bordered button as macOS draws them (from macOS 26 a thicker bar and a translucent button that takes the band's tint)        | Native controls are not restyled.                                                                                                                                                                                                           |
| V9  | header actions always on the title's line                      | under `reportTwoColumnMin` they sit on their own line under the sentence                                                                                       | At the minimum window two buttons leave about 80 pt for the title, less than an ordinary host needs.                                                                                                                                        |
| V10 | a typed domain in `mono` (12 pt) inside the field              | typed text in `field-mono`, mono at the body size (13 pt)                                                                                                      | A native field is as tall as its font. With `mono` the field is 23 pt high and 24 pt while it shows its placeholder, so it would change height on the first keystroke.                                                                      |

**Not drawn, assembled from the same parts:** About, audit progress, the status pane while the
extension is on, the two sheets. §6 says how.

## 3. Code archaeology

Paths are under `apps/extension/safari/Movar/`. `Shared (App)` is `SA/` below.

**Load-bearing, keep**

- `SA/AuditView.swift` `AuditModel.openedRunID` is the selection and is **model-driven**: a run
  that completes selects itself (`remember`), a failed one returns to `homeSelection`
  (`audit.new` on the Mac). The sidebar writes the same property. Tags: `status`, `audit.new`,
  a run id, `languages.priority`, `languages.skippedSites`, `languages.hideContent`,
  `more.about`.
- `SA/MacSidebarShell.swift` `MovarSidebarID` (`sidebar.status`, `.newAudit`, `.priority`,
  `.skippedSites`, `.hideContent`, `.about`) are what
  `ScreenshotsUITests/ScreenshotTests.swift` clicks, by identifier on any element type. They
  must stay on the clickable row.
- `MacSidebarShell` `onReceive(host.$state)`: the extension turning out to be off moves the
  selection to the status pane only while the reader has started nothing (no runs, no pending
  run, empty field). Keep the rule as written.
- `isExtensionEnabled` is `Bool?`. `true` is on; `false` **and** `nil` are shown as off (the
  state arrives asynchronously, and an unsigned local build never gets one). Only an explicit
  `false` moves the selection.
- `SA/MovarRootView.swift` `movarTint()` applies **both** `.tint` and `.accentColor`, and a sheet
  has to be handed it again: `Color.accentColor` does not cross a presentation on macOS.
- `SA/SetupBanner.swift` `movarUnhyphenated`: every wrapped paragraph goes through it, or macOS
  hyphenates Ukrainian mid-word.
- `SA/EngineHost.swift`: the engine `WKWebView` is attached to the view at zero size
  (`engine.attach(to: view)` in `ViewController.installNativeShell`). Do not move or remove it.
- `import Combine` explicitly in any file that uses `ObservableObject` or `@Published`: the
  Xcode 26+ SDK does not re-export it, and a `swiftc -typecheck` does not catch that.
- `AuditModel.runTyped` checks on submit and never disables on an empty field; `confirming`
  drives the consent sheet, once per session.
- `SkippedSitesView.submit`: the add button is never disabled; a bad or duplicate domain sets the
  error line.
- `HostSettings.isLockedBlocked`: Russian is never addable and never listed.
- `scripts/check-swift-design-tokens.mts`: outside `SA/MovarKit/` no numeric `.padding`,
  `.frame`, `spacing:`, `.font(.system(size:))`, or colour literal. The baseline only shrinks.
- `Movar.xcodeproj/project.pbxproj` uses explicit file references: a new `.swift` file needs a
  file reference, a group child and a build file in **each** app target. This change registers
  them up front; a builder never edits the project file.
- CI (`.github/workflows/safari-wrapper.yml`) fails the archive on any "is only available in" or
  "may crash on earlier versions" warning. Anything newer than macOS 12 lives in its own
  `@available` type, reached through `if #available` inside a `@ViewBuilder`.

**Goes away with this change**

- `MacSidebarShell`'s `NavigationView`/`List`/`NavigationLink` shell and its private
  `StatusPane`.
- `SA/AuditHomeSection.swift` `AuditSidebarGroup`, `AuditSidebarRow`, `AuditComposerPane`.
- `SA/AuditReportView.swift`'s macOS toolbar and back row; `AuditProgressView`'s macOS title row.
- `SA/MovarKit/MovarStatusCard.swift` `.pane` layout and `MovarStatusRow`.
- `SA/PlatformSeams.swift` macOS-only seams: `movarDetailSheet`, `MovarSheetMeasure`,
  `MovarSheetContainer`'s macOS branch, `movarRowButtonStyle`, the macOS branches of
  `movarListStyle`, `movarColumnMeasure`, `MovarActionBar.bottomInset`.
- `settings.priority.footerMac` (both locales) and its accessor branch.

**Shared logic that has to move before the Mac report can use it**

`AuditReportView` keeps its grouping and wording as private methods: `groupedSections`,
`passedCount(in:)`, `sectionHeading`, `visibleResults`, `counts`, `servedLabel`, `servedIsWrong`,
`title(for:findings:)`, `worstVerdict`, the anchors, `metaLine`; `AuditFindingCard` keeps
`subjects`, `measurements`, `showSubjects`, `citation`; `AuditRuleRow` keeps `title`, `whyLine`.
They move, unchanged, to `SA/AuditReportPresentation.swift` so that both platforms read one copy.

## 4. Component inventory

`MK/` is `SA/MovarKit/`. Everything marked _Mac_ is wrapped in `#if os(macOS)`.

| Element                 | Component                                                                      | Verdict              | File                                                                | Fidelity   | Appears on        |
| ----------------------- | ------------------------------------------------------------------------------ | -------------------- | ------------------------------------------------------------------- | ---------- | ----------------- |
| Colours                 | `MovarPalette`                                                                 | extend               | `MK/MovarPalette.swift`                                             | as drawn   | all               |
| Sizes                   | `MovarMetrics`                                                                 | extend               | `MK/MovarMetrics.swift`                                             | as drawn   | all               |
| Type roles              | `MovarType`                                                                    | new, Mac             | `MK/MovarType.swift`                                                | as drawn   | all               |
| Control accent          | `AccentColor` (mac idiom)                                                      | extend               | `SA/Assets.xcassets/AccentColor.colorset`                           | as drawn   | all               |
| Window chrome           | `ViewController`, `Main.storyboard`                                            | extend               | `SA/ViewController.swift`, `macOS (App)/Base.lproj/Main.storyboard` | as drawn   | Window            |
| Shell                   | `MacSidebarShell`                                                              | extend (rewrite)     | `SA/MacSidebarShell.swift`                                          | as drawn   | Window            |
| Sidebar                 | `MovarSidebar` (private to the shell file)                                     | new, Mac             | `SA/MacSidebarShell.swift`                                          | as drawn   | Sidebar           |
| Pane and its header     | `MovarPane`                                                                    | new, Mac             | `MK/MovarPane.swift`                                                | as drawn   | PaneHeader        |
| Group                   | `MovarGroup`                                                                   | new, Mac             | `MK/MovarGroup.swift`                                               | as drawn   | Group             |
| Row                     | `MovarLineRow`, `MovarSwitchRow`, `MovarOpenRow`, `MovarLinkRow`               | new, Mac             | `MK/MovarLineRow.swift`                                             | as drawn   | Row               |
| Row that opens in place | `MovarExpandableRow`                                                           | new, Mac             | `MK/MovarExpandableRow.swift`                                       | V3         | Report            |
| Field                   | `MovarFieldRow`                                                                | new, Mac             | `MK/MovarFieldRow.swift`                                            | as drawn   | Field             |
| Notice                  | `MovarNotice`                                                                  | new, Mac             | `MK/MovarNotice.swift`                                              | V1 (label) | Notice            |
| Steps                   | `MovarStepRow`                                                                 | new, Mac             | `MK/MovarStepRow.swift`                                             | as drawn   | Steps             |
| Progress                | `MovarProgressRow`                                                             | new, Mac             | `MK/MovarProgressRow.swift`                                         | as drawn   | Progress          |
| Button                  | `movarButton(_:isAccent:)`                                                     | new, Mac             | `MK/MovarButtons.swift`                                             | as drawn   | Button            |
| ChoiceTiles             | `MovarChoiceTiles`, `MovarRadio`                                               | new, Mac             | `MK/MovarChoiceTiles.swift`                                         | as drawn   | ChoiceTiles       |
| OrderedList             | `MovarOrderedRows`                                                             | new, Mac             | `MK/MovarOrderedRows.swift`                                         | V5         | OrderedList       |
| VerdictBadge            | `MovarVerdictBadge`                                                            | extend               | `MK/MovarVerdictBadge.swift`                                        | as drawn   | VerdictBadge      |
| EmptyState              | a ghost `MovarLineRow`                                                         | reuse                | (in the pane)                                                       | V4         | EmptyState        |
| Status pane             | `MacStatusPane`                                                                | new, Mac             | `SA/MacStatusPane.swift`                                            | V1, V6     | StatusScreen      |
| Audit composer          | `MacAuditComposerPane`                                                         | new, Mac             | `SA/MacAuditComposerPane.swift`                                     | V2         | AuditScreen       |
| Audit progress          | `MacAuditProgressPane`                                                         | new, Mac             | `SA/MacAuditProgressPane.swift`                                     | not drawn  | Progress          |
| Report                  | `MacAuditReportPane`                                                           | new, Mac             | `SA/MacAuditReportPane.swift`                                       | V1, V3     | ReportScreen      |
| Report logic            | `AuditReportPresentation`                                                      | new, shared          | `SA/AuditReportPresentation.swift`                                  | n/a        | —                 |
| Language priority       | `MacLanguagePriorityPane`                                                      | new, Mac             | `SA/MacLanguagePriorityPane.swift`                                  | V5         | PriorityScreen    |
| Skipped sites           | `MacSkippedSitesPane`                                                          | new, Mac             | `SA/MacSkippedSitesPane.swift`                                      | V4         | Window            |
| Hide content            | `MacHideContentPane`                                                           | new, Mac             | `SA/MacHideContentPane.swift`                                       | V6         | HideContentScreen |
| About                   | `MacAboutPane`                                                                 | new, Mac             | `SA/MacAboutPane.swift`                                             | not drawn  | —                 |
| Sheets                  | `MacAuditConfirmSheet`, `MacAuditAboutSheet`                                   | new, Mac             | `SA/MacAuditSheets.swift`                                           | not drawn  | —                 |
| New strings             | `HostStrings` (Mac)                                                            | new, Mac             | `SA/HostStrings+Mac.swift`, both `Localizable.strings`              | §5.9       | —                 |
| Models, actions         | `AuditModel`, `SettingsStore`, `HostStateModel`, `HostActions`, `HostSettings` | reuse                | `SA/`                                                               | n/a        | —                 |
| Step list, status card  | `MovarStepList`, `MovarStatusCard`                                             | reuse on iPhone only | `MK/`                                                               | n/a        | —                 |

## 5. Component entries

### 5.0 Token map

Colours are dynamic (light / dark) and defined once, in `MovarPalette`. The iPhone keeps its
system-backed roles; only the macOS branch changes.

| Token             | `MovarPalette`                            | Light                                                            | Dark                                                       |
| ----------------- | ----------------------------------------- | ---------------------------------------------------------------- | ---------------------------------------------------------- |
| `window`          | `.background`                             | `#f5f5f4`                                                        | `#1c1917`                                                  |
| `sidebar`         | `.sidebar` (new)                          | `#fafaf9`                                                        | `#292524`                                                  |
| `group`           | `.row`                                    | `#ffffff`                                                        | `#292524`                                                  |
| `selection`       | `.selection` (new)                        | `#e7e5e4`                                                        | `#3d3835`                                                  |
| `separator`       | `.separator`                              | `#e7e5e4`                                                        | `#44403c`                                                  |
| `label`           | `.label`                                  | `#1c1917`                                                        | `#fafaf9`                                                  |
| `label-secondary` | `.secondaryLabel`                         | `#57534e`                                                        | `#a8a29e`                                                  |
| `accent`          | `.brandFill`                              | `#166534`                                                        | `#15803d`                                                  |
| `on-accent`       | `.onBrand`                                | `#ffffff`                                                        | `#ffffff`                                                  |
| `accent-text`     | `.brandText`                              | `#166534`                                                        | `#86efac`                                                  |
| `accent-tint`     | `.brandTint`                              | accent at 12%                                                    | accent at 12%                                              |
| `warning`         | `.warning`                                | `#92400e`                                                        | `#fbbf24`                                                  |
| `warning-tint`    | `.warningTint` (new)                      | `#fef3c7`                                                        | `#422006`                                                  |
| `danger`          | `.danger`                                 | `#b91c1c`                                                        | `#f87171`                                                  |
| `danger-tint`     | `.dangerTint`                             | danger at 12%                                                    | danger at 12%                                              |
| `neutral-tint`    | `.neutralTint`                            | label-secondary at 12%                                           | label-secondary at 12%                                     |
| `shadow-sidebar`  | `.sidebarOutline`, `.sidebarShadow` (new) | `rgba(28,25,23,.06)` 1 pt ring, `rgba(28,25,23,.08)` blur 10 y 2 | `rgba(250,250,249,.08)` ring, `rgba(0,0,0,.4)` blur 10 y 2 |

| Token                                                  | `MovarMetrics`                                              | pt                 |
| ------------------------------------------------------ | ----------------------------------------------------------- | ------------------ |
| `space-xxs` … `space-xxl`                              | `.Space.xxs` … `.xxl`                                       | 4 8 12 16 20 24 32 |
| `radius-control`, `-row`, `-group`, `-sidebar`         | `.Radius.control`, `.row`, `.group`, `.sidebar` (new)       | 6 8 12 16          |
| `row-min`                                              | `.rowMin` (new)                                             | 36                 |
| `control-regular`, `control-compact`                   | `.Control.regular`, `.compact`                              | 28 22              |
| `icon`, `app-icon`, `step-badge`                       | `.icon`, `.appIcon` (new), `.stepBadge`                     | 16 32 24           |
| `stroke`, `ring`                                       | `.stroke`, `.ring` (new)                                    | 1 2                |
| `opacity-disabled`, `opacity-ghost`                    | `.disabledOpacity` (new), `.ghostOpacity`                   | 0.5 0.45           |
| `window-width`, `-height`, `-min-width`, `-min-height` | `.Window.width`, `.height`, `.minWidth`, `.minHeight` (new) | 940 640 720 480    |
| `sidebar-width`                                        | `.sidebarWidth` (new)                                       | 240                |
| `pane-measure`                                         | `MovarMeasure.column`                                       | 660                |
| report, two columns from                               | `.reportTwoColumnMin` (new)                                 | 620                |

A macOS control at `control-regular` is SwiftUI's `.controlSize(.large)`; at `control-compact` it
is `.controlSize(.regular)`. Only `movarButton` and `MovarFieldRow` know that.

The styleguide draws the report's two columns from 640, the column of the default window (644).
The build uses 620: a Mac set to always show scroll bars gives the pane 17 pt less (627), and the
default window must keep two columns there too.

From macOS 26 a bordered button writes its label in the tint. `movarButton` tints the neutral
buttons `label`, so only the pane's primary button carries the accent, as drawn.

| Type role                   | `MovarType`                  | macOS text style                         |
| --------------------------- | ---------------------------- | ---------------------------------------- |
| `pane-title`                | `.paneTitle`                 | `.title2`, bold                          |
| `headline`                  | `.headline`                  | `.headline`                              |
| `body`, `body-strong`       | `.body`, `.bodyStrong`       | `.body`, semibold                        |
| `caption`, `caption-strong` | `.caption`, `.captionStrong` | `.subheadline`, semibold                 |
| `mono`                      | `.mono`                      | `.system(.callout, design: .monospaced)` |
| `field-mono`                | `.fieldMono`                 | `.system(.body, design: .monospaced)`    |

Glyphs are SF Symbols at `icon` size, regular weight, in `label-secondary`: `plus.circle` (new
audit), `globe` (a report), `list.number` (priority), `forward.end` (skipped sites), `eye.slash`
(hide content), `info.circle` (about), `exclamationmark.triangle` (needs the reader),
`chevron.right` (opens), `arrow.up.right` (leaves the app), `chevron.up.chevron.down` (the add
menu), `line.3.horizontal` (drag), `minus.circle` (remove). Never a filled or multicolour variant.

### 5.1 Window chrome — `ViewController`, `Main.storyboard`

- **What.** The one window: content to every edge, title bar transparent with no title, traffic
  lights 26 pt in from the top-left corner.
- **How.** `fullSizeContentView`, `titlebarAppearsTransparent`, `titleVisibility = .hidden`,
  `titlebarSeparatorStyle = .none`, an empty `NSToolbar` with `toolbarStyle = .unified`. The
  hosting view ignores the safe area. Content size opens at `Window.width` × `.height`, floor
  `.minWidth` × `.minHeight`. The title stays "Movar" for the Window menu and Mission Control.
- **States.** Key and not key (the system dims the lights). Full screen: the system's.
- **Behaviour.** The window drags by the strip above the pane. If it does not, set
  `isMovableByWindowBackground`; acceptance checks this.
- **a11y.** Unchanged: the window is still named "Movar".
- **Test.** The window opens at 940×640 and stops at 720×480 (read its frame); a click on a
  control in the top 52 pt reaches it.

### 5.2 Shell and sidebar — `MacSidebarShell`

- **What.** `HStack(spacing: 0)`: the sidebar panel, then the pane for the selected destination,
  on a `window` ground that ignores the safe area. The consent sheet and `movarTint()` hang on the
  shell.
- **Props.** `host`, `audit`, `store`, as today.
- **Sidebar panel.** `sidebar-width` wide, inset `space-xs` from the window's top, left and
  bottom; `space-xxl` + `space-sm` of clear space above its first row for the traffic lights.
  macOS 12 to 15: `sidebar` fill, `radius-sidebar`, a `stroke` ring in `.sidebarOutline`, the
  `.sidebarShadow`. macOS 26+: `glassEffect` in the same rounded rectangle and nothing else. It
  does not scroll with the pane; its own content scrolls if it outgrows the panel.
- **First row, the app.** The app icon (`LargeIcon`) at `app-icon`, «Мовар» in `body-strong`, and
  a `caption` under it: «Увімкнений у Safari» in `label-secondary`, or «Вимкнений у Safari» in
  `warning` with `exclamationmark.triangle` in `warning` at the trailing edge. `space-xs` inside,
  `space-sm` between icon and text. Selected: `selection` at `radius-row`.
- **Sections.** «Аудит», «Мови», «Більше»: `caption-strong` in `label-secondary`, `space-md`
  above, `space-xxs` below, aligned with the row glyphs.
- **Rows.** `control-regular` tall, `space-xs` from the panel's edges, `space-xs` inside: glyph,
  `space-xs`, label in `body`. A finished report also shows its count of broken promises at the
  trailing edge in `caption`, `label-secondary`, tabular; a pending run shows a small system
  spinner there. A host is cut in the middle, one line.
- **Selected row.** `selection` fill at `radius-row`, label `body-strong`, glyph `label`. The
  fill is `MovarPalette.sidebarSelection`, the same grey as a veil of `label`: over the system's
  glass a solid `selection` can match the panel and vanish.
- **Behaviour.** A click selects (`audit.openedRunID = tag`). Up and Down move the selection
  when the sidebar has keyboard focus; the panel draws no focus ring of its own (the selected
  row is the indicator, as in a native source list). A report row's context menu removes it
  (`AuditModel.remove(id:)`); a pending run cannot be removed.
- **Rows, in order.** status · «Аудит»: «Новий аудит», then pending and finished runs, newest
  first (`historyItems`) · «Мови»: «Пріоритет мов», «Пропущені сайти», «Ховати вміст» ·
  «Більше»: «Про Мовар».
- **a11y.** Each row is a button with the selected trait when selected, carrying its
  `MovarSidebarID`. The first row reads «Мовар, Вимкнений у Safari». A report row reads the host
  and `HostStrings.auditHomeViolations(count)` or `.auditHomeNoViolations`. Section headers have
  the header trait.
- **Test.** `ScreenshotTests` still finds `sidebar.newAudit`, `sidebar.priority` and
  `sidebar.about` and clicks them.

### 5.3 `MovarPane` — pane and header

- **What.** A scrolling pane: header, then groups in one column.
- **Props.** `title`, `status: Text`, `problem: String?` (a `caption` line in `danger` under the
  sentence), `isWide` (the report), `actions` (at most two), `content`.
- **Layout.** `space-lg` above the title, `space-xl` to the window's edges and at the bottom. The
  column is at most `pane-measure` wide and centred in the space beside the sidebar; with
  `isWide` it is at most twice that plus `space-md`. Title and sentence sit `space-md` in from the
  column's edge. Title `pane-title` in `label`; sentence `body` in `label-secondary`, `space-xxs`
  under it, at most two lines at 940. Actions on the title's line at the trailing edge, as
  `control-compact` buttons `space-xs` apart, the more frequent first; they add no height, so
  the title and the sentence sit where they sit on a pane without actions. Under
  `reportTwoColumnMin` the actions move to a line of their own under the sentence, `space-sm`
  below it, leading (V9). The title is one line; a host longer than the column is cut in the
  middle. `space-md` under the header. Groups are `space-md` apart.
- **a11y.** The title has the header trait. The sentence follows it in reading order.
- **Test.** At 940 the column is 644 pt wide and starts 24 pt right of the sidebar panel.

### 5.4 `MovarGroup`

- **What.** A box of rows with an optional header above and footer below.
- **Props.** `header: String?`, `footer: String?`, `footerIsError: Bool`, `content` (each
  top-level child is one row).
- **Box.** `group` fill, `radius-group` (continuous), a `stroke` border in `separator`, no
  shadow, clipped to its shape. Between two rows a `stroke` hairline in `separator` that stops
  `space-md` short on both sides. None above the first row or under the last.
- **Header.** `headline` in `label`, outside the box, `space-md` in, `space-xs` above the box,
  and `space-xxs` more above itself (so a headed group sits `space-lg` under what precedes it).
- **Footer.** `caption` in `label-secondary`, or `danger` when `footerIsError`; outside the box,
  `space-md` in, `space-xs` under it; wraps.
- **a11y.** The header has the header trait.
- **Never.** A group in a group, a rule under a header, rows on the bare window ground.

### 5.5 Rows — `MovarLineRow` and its three forms

- **Base.** Title in `body`, `label`; optional description in `caption`, `label-secondary`,
  directly under it; one control at the trailing edge. At least `row-min` tall, `space-md` at
  the sides, `space-xs` above and below, `space-sm` between text and control. A disabled row is
  the whole row at `opacity-disabled`.
- **`MovarSwitchRow`.** A native switch. A click anywhere in the row flips it. VoiceOver meets one
  switch named by the title, with the description as its hint.
- **`MovarOpenRow`.** The whole row is a button; `chevron.right` in `label-secondary`.
- **`MovarLinkRow`.** The whole row is a button; title in `accent-text`; an optional value in
  `label-secondary` and `arrow.up.right` in `accent-text` at the trailing edge.
- **`MovarExpandableRow`** (V3). A label and a trailing `chevron.right` that turns down when
  open; the detail appears under the label inside the same row. The whole label is the button
  and one accessibility element; its value is `mac.row.expanded` or `mac.row.collapsed`. (A
  `DisclosureGroup` as its accessibility representation was tried first: a press on it did
  nothing in the running app.)
- **Never.** Two controls in a row, a control on the left, a checkbox where a switch is meant.

### 5.6 `MovarFieldRow`

- **What.** A text field and the button that submits it, in one row.
- **Props.** `text`, `placeholder`, `buttonTitle`, `isAccent`, `isMonospaced`, `hasError`,
  `isBusy` (disables both), `focusOnAppear`, `onSubmit`.
- **Layout.** A native bordered field that fills the row, `space-sm`, then the button; both
  `control-regular`. Row insets as §5.5.
- **States.** Idle, focused (the system's ring), error (a `ring`-wide border in `danger` at
  `radius-control` around the field, as the Field picture draws it, so it still reads inside the
  focus ring; the group's footer carries the message in `danger`), busy. With `isMonospaced`
  only typed text is monospaced, in `field-mono` (V10): the placeholder stays in `body`.
- **Behaviour.** Return submits. The button is never disabled for an empty field.
- **a11y.** The field is named by its placeholder.

### 5.7 `MovarNotice`

- **What.** A band across the top of a group: `warning-tint`, edge to edge, `space-md` at the
  sides and `space-sm` above and below. `exclamationmark.triangle` in `warning`, `space-sm`, the
  sentence in `body`, `label`; one `control-compact` button at the trailing edge, drawn by the
  system (V8).
- **Behaviour.** No close button; it goes when the state clears.
- **a11y.** One element reading the sentence, then the button.

### 5.8 `MovarStepRow`, `MovarProgressRow`, `movarButton`, `MovarVerdictBadge`

- **`MovarStepRow(number:of:_:)`.** A `step-badge` disc in `accent-tint` with the number in
  `caption-strong`, `accent-text`; `space-sm`; the step in `body`. Row insets as §5.5. VoiceOver:
  `HostStrings.movarKitStep`.
- **`MovarProgressRow(title:done:total:caption:)`.** The title in `body`, `space-xs` under it
  the system's determinate bar (accent on `separator`, the system's thickness, V8), and
  `space-xs` under that the count in `caption`, `label-secondary`.
- **`movarButton(_ size:isAccent:)`.** A native push button: `.regular` or `.compact`; accent is
  the prominent style, everything else the bordered one. As wide as its label. At most one accent
  button per pane.
- **`MovarVerdictBadge`, Mac.** The word in `caption-strong`. «попередження» takes `label` on
  `neutral-tint` (the iPhone keeps `label-secondary`). The other three as today.

### 5.9 Copy

Shipped strings are reused wherever the words exist. New, in both locales, drafted per
`docs/copy.md`:

| Key                            | Ukrainian                                                                                                  | English                                                                                                    |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `mac.sidebar.enabled`          | Увімкнений у Safari                                                                                        | On in Safari                                                                                               |
| `mac.sidebar.disabled`         | Вимкнений у Safari                                                                                         | Off in Safari                                                                                              |
| `mac.status.sentenceOff`       | Мовар працює в Safari, а не в цьому вікні. Увімкніть розширення й дозвольте йому працювати на всіх сайтах. | Movar works in Safari, not in this window. Turn the extension on and let it work on every site.            |
| `mac.status.sentenceOn`        | Мовар увімкнений у Safari. Він працює там, а не в цьому вікні.                                             | Movar is on in Safari. It works there, not in this window.                                                 |
| `settings.priority.dragHint`   | Перетягніть, щоб змінити порядок.                                                                          | Drag to change the order.                                                                                  |
| `mac.hide.statusOff`           | Зараз Мовар нічого не ховає.                                                                               | Movar hides nothing right now.                                                                             |
| `mac.hide.statusCurtain`       | Мовар ховає вміст заблокованими мовами й лишає його за завісою.                                            | Movar hides content in blocked languages and keeps it behind a curtain.                                    |
| `mac.hide.statusHide`          | Мовар ховає вміст заблокованими мовами — він зникає зі сторінки, а в X лишається за завісою.               | Movar hides content in blocked languages: it disappears from the page, and on X it stays behind a curtain. |
| `mac.row.expanded`             | розгорнуто                                                                                                 | expanded                                                                                                   |
| `mac.row.collapsed`            | згорнуто                                                                                                   | collapsed                                                                                                  |
| `mac.progress.requestDone`     | готово                                                                                                     | done                                                                                                       |
| `mac.findingBadge.observation` | спостереження                                                                                              | observed                                                                                                   |
| `mac.findingBadge.info`        | виміряно                                                                                                   | measured                                                                                                   |

Reused, by pane: status title `settings.help.title`; notice `movarkit.status.disabled`; its
button `openPreferences.label` or `.legacy` (from `EnablementBanner`); steps
`movarkit.setup.turnOn`, `.allow`; status footer `movarkit.status.paneNote`; audit sentence
`audithome.empty.line`; priority sentence `settings.priority.footer`; priority footer
`settings.priority.dragHint` + `settings.priority.addFooterMac`; skipped sentence
`settings.skipped.emptyLine`; add-site button `settings.skipped.emptyAction`; hide tiles header
`concealMode.legend`; hide switch description `settings.hide.footer`; about sentence
`about.version`; report actions `audit.again`, `audit.export`; a finding's badge
`audit.verdicts.fail`, `.warn`, `.unknown` (the rule list's words) and the two new ones above.

### 5.10 `MovarChoiceTiles`

- **What.** Two or three options as pictures in a row, a native radio under each.
- **Props.** `legend` (the accessibility name of the set), `options` (id, label, description,
  picture), `selection`.
- **Tile.** Equal widths, `space-md` apart, inside one group row with `space-md` around. The
  picture is a schematic on the `window` ground at `radius-row` with a `stroke` border in
  `separator`: small `group` bars with a `separator` border. «Лишати за завісою» shows four
  bars, the second filled `selection` with a short `label-secondary` dash in it; «Приховувати»
  shows three bars closed up. Under the picture, `space-sm`, the radio with its label in `body`,
  centred; `space-xxs`; the description in `caption`, `label-secondary`, centred, two lines.
- **Chosen.** A `ring` of `accent` around the picture with a `ring` gap, and the radio on.
  Nothing else changes.
- **Behaviour.** A click on the picture or the radio chooses. Left and Right move the choice.
- **a11y.** A radio group named by the legend; each radio named by its label with the
  description as its hint. The pictures are hidden from VoiceOver.

### 5.11 `MovarOrderedRows`

- **What.** The rows of a list the reader orders by dragging, and the row that adds to it.
- **Props.** `items` (id, title), `addable` (id, title), `addTitle`, `onMove(from:to:)`,
  `onRemove(id)`, `onAdd(id)`.
- **Row.** `line.3.horizontal` in `label-secondary`; `space-sm`; the position in
  `label-secondary`, tabular, in a fixed width; `space-sm`; the item in `body`; at the trailing
  edge a plain `minus.circle` button in `label-secondary`. Row insets as §5.5.
- **Add row.** Last in the group, shown while anything can be added: a native menu button at the
  trailing edge, `control-compact`, labelled with `addTitle` and `chevron.up.chevron.down` (V5).
- **States.** One item left: its remove button is disabled (`opacity-disabled`). Dragging: the
  list reorders as the row passes the others.
- **Behaviour.** Drag a row to move it. The context menu has «Підняти вище», «Опустити нижче»,
  «Видалити», each disabled where it cannot apply; that is the keyboard and VoiceOver path.
- **a11y.** A row reads position and item; the remove button is named
  `HostStrings.movarKitRemove(name)`; move up and move down are accessibility actions.

## 6. Composition

**Window.** Sidebar panel at 8 pt from three edges, 240 wide. The pane fills the rest: at 940 it
is 692 wide and its column 644; at the 720 floor the column is 424. Nothing is fixed while a pane
scrolls.

**Status** (`StatusScreen`). Title «Мовар у Safari». Off (`isExtensionEnabled != true`):
sentence `mac.status.sentenceOff`; one group: the notice «Мовар вимкнений у Safari» with the
button from `EnablementBanner` (`HostActions.openSafariPreferences`), then step 1 «Мовар —
увімкнути», step 2 ««Інші вебсайти» — Дозволити»; footer «Стан оновиться, щойно ви повернетеся
до застосунку.» On: sentence `mac.status.sentenceOn` and no group.

**Audit composer** (`AuditScreen`). Title «Новий аудит», sentence `audithome.empty.line`. Group
1: the field row (placeholder «Адреса сайту», accent button «Провести аудит», which reads «Аудит
триває…» and is busy while a run is going), then the switch row «Набір правил українського
закону» with «Закон 2704-VIII, ст. 27 ч. 6.» (disabled while running); footer
`audit.uaPackHint`, replaced in `danger` by the failure message while
`activity == .failed`, with the field's error border when the message is the invalid-address
one. Group 2: the open row «Що таке Мовар Аудит», which presents `MacAuditAboutSheet` (V2).

**Audit progress** (`Progress`). Title: the host. Sentence: `audit.confirm.body` with the host
(«Мовар кілька разів завантажить … — по разу на кожну мову.»). One group, as the Progress picture
draws it: the progress row titled «Аудит триває…» with «N з M запитів» under the bar,
then one row per request (без запиту мови, українська, російська, англійська, німецька), each
with «чекаємо…» at the trailing edge in `label-secondary` until its request has finished and
«готово» after (V7): the engine runs them in this order, so the first `done` rows are the
finished ones. Until the engine's first report the count reads 0 of the listed rows, so the
count line is there from the first frame and the rows do not move. Footer `audit.runningNote`.
No header actions and no cancel button.

**Report** (`ReportScreen`). `isWide`. Title: the host. Sentence: the broken-promise headline in
`body-strong`, `label`, then « · » and the coverage with its not-checked count
(`auditCoverage(ran, rules, notCollected)`), and under it `audit.notCollectedNote` in the same
sentence when anything was not checked. Actions «Перевірити знову» (busy while a run is going)
and «Поділитися звітом» (busy while exporting); `problem` is `audit.exportUnavailable` after a
failed export. Body, two columns `space-md` apart when the pane is at least
`reportTwoColumnMin` wide, one column below that (left column first):

- Left: «Як сайт відповідав»: a header row «Просили» / «Отримали» in `caption`,
  `label-secondary`, then one row per request in two equal columns; a served language that is
  locked-blocked is `body-strong` in `danger`. Last row: the link row «Відкрити сайт». Footer
  `audit.matrix.intro`.
- Right: one group per family that has findings, headed by the family's title: an expandable row
  per rule (badge first, one lowercase word from `HostStrings.macFindingBadge`, `space-sm`, the
  title; its pages, measurements and citation under
  that line across the row's full width, so a wide badge does not squeeze them in the narrow
  column; details inside), then the open row «Ще N правил пройдено» when the family has passes.
  Then the observation families the same way, headed «Спостереження · family» for the first,
  footer `audit.observationsNote` under the last.
- Below both, full width: «Кожне правило та його підсумок»: the filter row («Показати», a native
  menu button with the active filter and its count), then an expandable row per rule; then one
  `caption` line in `label-secondary` with the engine (`audit.engineLabel` and its value).

**Language priority** (`PriorityScreen`). Title «Пріоритет мов», sentence
`settings.priority.footer`. One group headed «Ваш порядок»: `MovarOrderedRows`; footer
`settings.priority.dragHint` + " " + `settings.priority.addFooterMac`.

**Skipped sites** (`Window`). Title «Пропущені сайти», sentence `settings.skipped.emptyLine`.
One group: the field row (placeholder «домен, напр. example.com», monospaced, plain button
«Додати сайт»), then a row per domain in `mono` with a plain `minus.circle` remove button and a
«Видалити» context menu; footer «Піддомени теж пропускаються.», or the error in `danger`. Empty:
the field row and one ghost row («приклад.ua» with its remove glyph, at `opacity-ghost`, hidden
from VoiceOver) (V4).

**Hide content** (`HideContentScreen`). Title «Ховати вміст», sentence by state (§5.9). Group 1:
the switch row «Приховувати вміст заблокованими мовами» with `settings.hide.footer` as its
description. Group 2, only while the switch is on, headed «Що робити з прихованим вмістом»:
`MovarChoiceTiles` over `ConcealMode.allCases`.

**About.** Title «Про Мовар», sentence «Версія 1.11.0» (`about.version`). Three headed groups of
link rows: «Застосунок»: «Що нового», «Ліцензія» (value «MIT»); «Підтримка»: «Надіслати
відгук», «Оцінити Мовар»; «Правове»: «Політика приватності», «Вихідний код», «Ліцензії
залежностей». No masthead and no row glyphs: the app icon appears once, in the sidebar.

**Sheets.** `Sheet.width` wide, as tall as their content and never taller than the window less
`Sheet.windowInset` above and below (a longer one scrolls inside), `space-xl` inside, `window`
ground, `movarTint()` applied. A sheet's title and paragraphs are inset `space-md` from the
groups' edges, so they line up with the text inside the groups, as a pane's header does.

- `MacAuditConfirmSheet`: «Це надішле запит на сайт» in `pane-title`; the host in `mono`; the
  body sentence in `body`, `label-secondary`; one group with the three points as rows; footer
  «Питаємо один раз за сеанс.»; at the bottom trailing edge «Скасувати» (plain, Escape) and
  «Зрозуміло, провести аудит» (accent, Return), `control-regular`.
- `MacAuditAboutSheet`: «Що таке Мовар Аудит» in `pane-title`; the body and its three points as
  paragraphs in `body`; a group headed «Як проходить аудит» with its three rows; «Готово»
  (plain, Return and Escape) at the bottom trailing edge. When the cap applies, the text scrolls
  and the button row stays under it, `space-md` below a hairline.

**Between sizes.** The pane column narrows with the window down to 424. Text wraps; nothing
truncates except a host, in the sidebar and in a pane title. Under `reportTwoColumnMin` the
report falls to one column and its header actions to their own line. The tiles' pictures keep
their height, so the bars stay inside them.

## 7. Out of scope

- The iPhone and iPad app: layout, colours and copy unchanged.
- The React Audit screen in `apps/safari-host-app` and the engine bridge.
- The Mac App Store screenshots (`store-assets/screenshots/app-store/mac`): they are captured
  from the app, and the release job uploads them, so they need a new capture before the next
  release. Tracked in rejifald/movar#726 (owner decision, 2026-12-26: not captured with the
  rebuild, because the look can still change).
- Window state restoration, a Settings window, menu-bar commands for the destinations.
- Increased-contrast variants of the Stone tokens.
- A search field in the sidebar.
- The styleguide artifact itself: V1 (its two labels with «…») is corrected there separately.
