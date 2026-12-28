//
//  PlatformSeams.swift
//  Shared (App)
//
//  The `if #available` the iPhone screens would otherwise be full of, and the
//  content column's width, which the Mac shares.
//

import SwiftUI

/// The width of a tab's content column, where the surface is wider than one.
///
/// 660pt, which is within a few points of what UIKit's own `readableContentGuide`
/// resolves to on a 1024pt-wide iPad. That is the reason it is not a taste and
/// not two numbers: it is the platform's answer to "how wide before a line stops
/// being trackable", and macOS's System Settings lands in the same place. The
/// Mac's `MovarPane` takes the same column.
enum MovarMeasure {

    static let column: CGFloat = 660
}

// Everything below is the iPhone's and iPad's: the Mac draws its own panes,
// rows and sheets (`Mac*Pane.swift`, `MovarKit/`).
#if os(iOS)

/// Small version seams, kept together so the screens read as layouts rather
/// than as thickets of availability checks.
///
/// Every one of these exists because the app's floor is genuinely old, **iOS
/// 15.4**. They are written as availability branches rather than by raising the
/// deployment target, because raising it would drop users of a shipped app to
/// make these files tidier.
extension View {

    /// The canonical grouped list.
    @ViewBuilder
    func movarListStyle() -> some View {
        self.listStyle(InsetGroupedListStyle())
    }

    /// Cap the measure of a tab that is one scrolling column.
    ///
    /// A phone list stretched across a wider surface puts every control a
    /// screen-width from the label that names it, and every paragraph on a line
    /// too long to track back to. The answer is to cap the content and let the
    /// window background carry the rest.
    ///
    /// IT USED TO BE A PHONE/DESKTOP SEAM, AND THAT IS THE BUG THIS FIXES. The
    /// iOS branch was a bare `self`, on the reading that "on iOS the list is the
    /// screen" — true of a phone and false of every iPad, which ran the phone
    /// layout at 1032pt: rows edge to edge, a toggle a full screen-width from its
    /// label, and explainer paragraphs eleven words longer per line than anything
    /// they were written for.
    ///
    /// So the cap is stated as a `maxWidth` rather than as an idiom test. At
    /// 402pt (phone) or 320pt (Slide Over) a 660pt ceiling is already a no-op, so
    /// ONE rule covers every size class — including the ones multitasking invents
    /// at runtime — and no view has to ask what device it is on or watch for a
    /// size-class change. It is also why this can be applied unconditionally at
    /// the call sites instead of behind another `#if`.
    ///
    /// THE BACKGROUND COMES WITH IT. A `List` paints its grouped fill inside its
    /// own frame, so a capped list alone would leave a white gutter down both
    /// sides of a grey column — worse than the stretched layout it replaced. The
    /// fill is painted behind the full width and the column sits on it.
    @ViewBuilder
    func movarColumnMeasure() -> some View {
        self
            .frame(maxWidth: MovarMeasure.column)
            .frame(maxWidth: .infinity)
            .background(Color(UIColor.systemGroupedBackground).ignoresSafeArea())
    }

    /// A row that sits on the grouped background instead of on a card.
    ///
    /// What makes About's masthead a masthead rather than the first list item: no
    /// card fill, no separator, and no row insets, so the mark and wordmark are
    /// the app introducing itself rather than an entry in a list of settings.
    ///
    /// THE SEPARATOR HAS TO BE HIDDEN TOO: this row's content is centred, so a
    /// separator inset to the content reads as an underline of the tagline
    /// rather than as a rule between sections. The check is an availability one
    /// because `listRowSeparator` is iOS 15.
    @ViewBuilder
    func movarPlainRow() -> some View {
        let row =
            self
            .listRowBackground(Color.clear)
            .listRowInsets(EdgeInsets(top: 0, leading: 0, bottom: 0, trailing: 0))
        if #available(iOS 15.0, macOS 13.0, *) {
            row.listRowSeparator(.hidden)
        } else {
            row
        }
    }

    /// A tab's navigation container — and, on iOS, the reason the rows stop
    /// colliding with the clock.
    ///
    /// A `List` sitting directly in a `TabView` has no navigation bar, and with
    /// no bar there is nothing to draw the scroll-edge material: scrolled rows
    /// pass under the status bar and the Dynamic Island at full contrast, which
    /// is exactly what both of these screens did. The bar is what every stock tab
    /// has, and adopting it is both cheaper and more correct at every Dynamic
    /// Type size than hand-rolling a blur or hard-coding a top inset — neither of
    /// which would track the status bar growing (call, recording, Live Activity).
    ///
    /// It is also what makes About reachable as a PUSH: the stack this installs
    /// on the Settings tab is the one `SettingsView`'s About row pushes onto, and
    /// the back button it draws is the "‹ Settings" that names where the reader
    /// came from.
    ///
    /// INLINE, not large. On About, a large title would set "Про Мовар" in 34pt
    /// directly above a 56pt mark and a wordmark that introduce the same app; on
    /// Settings it would cost a third of the first screenful to a word the tab
    /// bar already says.
    @ViewBuilder
    func movarNavigationContainer(_ title: String, largeTitle: Bool = false) -> some View {
        // `NavigationStack` is the iOS 16 replacement; the app's floor is 15.4,
        // so the deprecated `NavigationView` still has to be here for one more
        // OS cycle. `.stack` on the fallback because plain `NavigationView` is a
        // split view on iPad, and these are one pane on every size class.
        if #available(iOS 16.0, *) {
            NavigationStack {
                self
                    .navigationTitle(title)
                    .navigationBarTitleDisplayMode(largeTitle ? .large : .inline)
            }
        } else {
            NavigationView {
                self
                    .navigationTitle(title)
                    .navigationBarTitleDisplayMode(largeTitle ? .large : .inline)
            }
            .navigationViewStyle(StackNavigationViewStyle())
        }
    }

    /// The title for a screen that is PUSHED onto someone else's stack.
    ///
    /// About's counterpart to {@link movarNavigationContainer}: it names the
    /// screen without installing a second navigation container, because the one
    /// it is pushed into already exists.
    @ViewBuilder
    func movarPushedTitle(_ title: String, large: Bool = false) -> some View {
        self
            .navigationTitle(title)
            .navigationBarTitleDisplayMode(large ? .large : .inline)
    }

    /// A text field that expects a domain, not a sentence.
    ///
    @ViewBuilder
    func movarDomainField() -> some View {
        self
            .keyboardType(.URL)
            .textInputAutocapitalization(.never)
            .disableAutocorrection(true)
    }

    /// A text field that expects a URL.
    ///
    /// Same family as {@link movarDomainField}, and deliberately not the same
    /// modifier: the audit box takes a whole address — scheme, path and query
    /// included — so it must not be autocapitalised, autocorrected or
    /// spell-checked, while a domain field additionally wants nothing else. The
    /// keyboard is the URL one on iOS, which puts `/` and `.com` where a person
    /// typing an address reaches for them.
    @ViewBuilder
    func movarURLField() -> some View {
        self
            .keyboardType(.URL)
            .textInputAutocapitalization(.never)
            .disableAutocorrection(true)
    }

    /// The height an action button should be.
    ///
    /// `.borderedProminent` at its default control size draws a capsule sized for
    /// a button sitting in a row of other controls — noticeably thinner than what
    /// a screen's primary action is anywhere else on iOS, and thinner than every
    /// sampled confirmation sheet. `.large` is the stock way to ask for the other
    /// one; it grows with Dynamic Type like the default does, which a hard-coded
    /// `.frame(height:)` would not.
    @ViewBuilder
    func movarActionSize() -> some View {
        if #available(iOS 15.0, macOS 11.0, *) {
            self.controlSize(.large)
        } else {
            self
        }
    }

    /// The bordered (outlined) button style where the OS has one.
    ///
    /// Same availability seam as the prominent style below: `.bordered` arrived
    /// with iOS 15 / macOS 12.
    @ViewBuilder
    func movarBorderedButtonStyle() -> some View {
        if #available(iOS 15.0, macOS 12.0, *) {
            self.buttonStyle(.bordered)
        } else {
            self
        }
    }

    /// The prominent (tinted) button style where the OS has one.
    ///
    /// macOS 11 has no `.borderedProminent`; it gets the default push-button,
    /// which is the correct-looking control on that OS rather than a downgrade.
    @ViewBuilder
    func movarProminentButtonStyle() -> some View {
        if #available(iOS 15.0, macOS 12.0, *) {
            self.buttonStyle(.borderedProminent)
        } else {
            self
        }
    }

    /// Strip the inherited accent from a control that is NOT the action on offer.
    ///
    /// `SettingsView`'s language picker makes the same move on its rows and
    /// states the rule the app goes by: the colour carries the distinction
    /// between an action and everything else. A navigation-bar close is the
    /// "everything else" case — it is the way OUT of a sheet, not the thing the
    /// sheet is asking for.
    ///
    /// It went unnoticed while the accent was the only tinted thing in a sheet's
    /// chrome. The audit consent sheet made it obvious: once its proceed became a
    /// tinted row, the bar's Cancel and the row's confirm were the same green, so
    /// the refusal and the affirmation read in one register — on the one screen
    /// whose entire job is to distinguish them.
    ///
    /// `.primary`, NOT `.secondary`: a grey control in a navigation bar reads as
    /// disabled, which is the opposite failure.
    @ViewBuilder
    func movarNeutralTint() -> some View {
        if #available(iOS 15.0, macOS 12.0, *) {
            self.tint(.primary)
        } else {
            self.accentColor(.primary)
        }
    }
}

/// The screen's primary action: filled, and the full width of whatever it sits in.
///
/// ONE TYPE RATHER THAN FOUR CALL SITES AGREEING BY HAND — which they did not.
/// The Detector's button was a full-width filled capsule; the Audit tab's, over
/// an identical "name a target, press the button" pairing, was a plain tinted
/// list row; the setup card's was a small bordered button floating at the
/// leading edge; and the two sheets that exist purely to collect one press
/// buried it in a list row below the fold. A call to action is the control a
/// screen is arranged around, and on a phone it should be the easiest thing on
/// it to hit.
///
/// THE WIDTH COMES FROM THE LABEL, not from the button. A bordered style sizes
/// its capsule to the label it is handed, so stretching the button would centre
/// a natural-width capsule in a wide row instead of filling it — which is the
/// trap this type exists to stop anyone falling into twice.
///
/// TEXT ONLY, AND NO PARAMETER FOR A SYMBOL. Three of the six call sites passed
/// one and three did not, which is drift on its own — but the deciding fact is
/// what iOS 26 does with it: a filled prominent button renders its `Label`
/// title-only while it is ENABLED and shows the glyph once it is DISABLED. The
/// symbol therefore appeared exactly when the button could not be pressed, and
/// "Визначити" sat greyed-out with a magnifier beside it while "Провести аудит",
/// live and green, had none. Stock iOS agrees anyway: a filled call to action is
/// a verb, and Apple's own — Continue, Sign In, Add — carry no leading glyph.
///
/// Removing the parameter rather than passing `nil` everywhere is the point. An
/// optional icon is an invitation to add one back at a single call site, and one
/// CTA with a glyph is precisely the state this type exists to prevent.
///
/// A `View` rather than a `View` extension for the same reason
/// {@link MovarSheetContainer} is one: getting this right means composing two
/// things in one order, and a modifier could not stop a caller applying half of
/// it.
struct MovarCallToAction: View {

    let title: String
    let action: () -> Void

    init(_ title: String, action: @escaping () -> Void) {
        self.title = title
        self.action = action
    }

    var body: some View {
        Button(action: action) {
            Text(title).frame(maxWidth: .infinity)
        }
        .movarProminentButtonStyle()
        .movarActionSize()
    }
}

/// The secondary half of an action pair: same width, no fill.
///
/// Outlined rather than plain text, because it is a BUTTON sitting under another
/// button and the pair has to read as two choices rather than one control with a
/// caption. Filled-primary-over-outlined-secondary is what six sampled iOS
/// confirmations converge on (X, Pinterest, Wise, Qonto, pliability, Grab), and
/// none of them puts the cancel in a navigation bar when the confirm is a button.
///
/// macOS 11 has no `.bordered`, so {@link movarBorderedButtonStyle} leaves it as
/// the default push button there — the correct-looking control on that OS rather
/// than a downgrade.
struct MovarSecondaryAction: View {

    let title: String
    let action: () -> Void

    init(_ title: String, action: @escaping () -> Void) {
        self.title = title
        self.action = action
    }

    var body: some View {
        Button(action: action) {
            Text(title).frame(maxWidth: .infinity)
        }
        .movarBorderedButtonStyle()
        .movarActionSize()
        // NEUTRAL, not accented. `.bordered` takes the inherited tint, which put
        // this control in the same green as the `MovarCallToAction` directly
        // above it — the refusal and the affirmation in one colour, differing
        // only by fill. Every use of this type is a cancel, so the neutral
        // belongs on the type rather than at the call sites.
        .movarNeutralTint()
    }
}

/// A secondary call to action in the brand's light tint: `brandTint` fill,
/// `brandText` label. `.full` fills the width it is given; `.compact` is the
/// small control that sits beside a field.
struct MovarTintedAction: View {

    enum Size { case full, compact }

    let title: String
    let size: Size
    let action: () -> Void

    init(_ title: String, size: Size = .full, action: @escaping () -> Void) {
        self.title = title
        self.size = size
        self.action = action
    }

    var body: some View {
        Button(action: action) {
            Text(title).lineLimit(1)
        }
        .buttonStyle(MovarTintedButtonStyle(size: size))
    }
}

private struct MovarTintedButtonStyle: ButtonStyle {

    let size: MovarTintedAction.Size

    func makeBody(configuration: Configuration) -> some View {
        TintedLabel(size: size, configuration: configuration)
    }

    private struct TintedLabel: View {
        let size: MovarTintedAction.Size
        let configuration: ButtonStyleConfiguration
        @Environment(\.isEnabled) private var isEnabled

        var body: some View {
            configuration.label
                .font(Font.body.weight(.semibold))
                .foregroundColor(MovarPalette.brandText)
                .padding(.horizontal, MovarMetrics.Space.md)
                .frame(
                    maxWidth: size == .full ? .infinity : nil,
                    minHeight: size == .full ? MovarMetrics.Control.regular : MovarMetrics.Control.compact
                )
                .background(Capsule().fill(MovarPalette.brandTint))
                .contentShape(Capsule())
                .opacity(isEnabled ? (configuration.isPressed ? 0.6 : 1) : 0.4)
        }
    }
}

extension View {

    /// Hide a row's own separator where the OS allows it (iOS 15 / macOS 13).
    /// Elsewhere it is left alone.
    @ViewBuilder
    func movarHiddenSeparator() -> some View {
        if #available(iOS 15.0, macOS 13.0, *) {
            self.listRowSeparator(.hidden)
        } else {
            self
        }
    }

    /// Pin a sheet's actions to the bottom, above the content rather than inside
    /// it.
    ///
    /// WHY NOT A LIST ROW. A `Section` holding one button draws a card around it,
    /// so the capsule sat inside a white rounded rectangle inside the grouped
    /// background — three nested rounded shapes to present one action. No sampled
    /// iOS confirmation does that; every one puts its buttons on the sheet's own
    /// surface.
    ///
    /// It also settles something `AuditConfirmSheet` already worried about in
    /// prose: "a panel under the composer put its Cancel below the fold on a
    /// phone. A confirmation whose cancel is off screen is not a confirmation."
    /// A pinned bar is on screen at every Dynamic Type size and every content
    /// length, which is the structural version of that promise rather than the
    /// hopeful one.
    ///
    /// No `#available` here, on purpose. `safeAreaInset` is iOS 15 / macOS 12,
    /// which is the app's floor, and a fallback branch the floor makes
    /// unreachable is not harmless: from the iOS 27 SDK on, the compiler treats
    /// everything as available inside it, built its `VStack` out of
    /// `TupleContent` (iOS 26 / macOS 26 only), and put that type into this
    /// view's return type, which older systems have to load.
    func movarActionBar<Actions: View>(
        @ViewBuilder _ actions: @escaping () -> Actions
    ) -> some View {
        self.safeAreaInset(edge: .bottom) {
            MovarActionBar(content: actions)
        }
    }
}

/// The bar itself: a hairline, then the actions stacked full-width.
///
/// Separate from the modifier so both availability branches build the same thing,
/// and so the material stays one `if #available` rather than two.
struct MovarActionBar<Content: View>: View {

    /// The home indicator\'s safe area sits under this and supplies the rest.
    fileprivate static var bottomInset: CGFloat { 8 }

    @ViewBuilder let content: Content

    var body: some View {
        VStack(spacing: 0) {
            Divider()
            VStack(spacing: 10) {
                content
            }
            .padding(.horizontal, 16)
            .padding(.top, 12)
            .padding(.bottom, MovarActionBar.bottomInset)
            .movarBarMeasure()
        }
        .movarBarBackground()
    }
}

extension View {

    /// The bar's ACTIONS take the content column; the bar itself takes the width.
    ///
    /// Two different things, and pinning them together is what put a 1380pt green
    /// capsule across the bottom of the iPad. The material and the hairline are
    /// chrome — they belong to the edge of the surface and have to reach both
    /// sides of it — while the button is content, and content that does not line
    /// up with the column it acts on reads as belonging to a different screen.
    @ViewBuilder
    fileprivate func movarBarMeasure() -> some View {
        self
            .frame(maxWidth: MovarMeasure.column)
            .frame(maxWidth: .infinity)
    }

    /// The bar material, where the OS has one.
    @ViewBuilder
    fileprivate func movarBarBackground() -> some View {
        if #available(iOS 15.0, macOS 12.0, *) {
            self.background(.bar)
        } else {
            self
        }
    }
}

/// Chrome for a modally presented screen — a title and one way out.
///
/// A navigation bar, because that is what a sheet has and it gives the close
/// button a placement the system already reserves.
///
/// A `View` rather than a `View` extension: it WRAPS content instead of
/// modifying it, and the two trailing-closure call sites read better than a
/// modifier chain that has to invert itself.
struct MovarSheetContainer<Content: View>: View {

    let title: String
    /// "Cancel" for a sheet that is abandoning a task, "Done" for one that is
    /// only being read. The caller knows which it is; this does not.
    ///
    /// OPTIONAL, because a sheet whose actions are a pinned pair already has its
    /// cancel — as a button beside the one it is refusing, which is where the
    /// sampled iOS confirmations put it. Offering a second one in the navigation
    /// bar would be two ways out of one sheet, and the reader would have to work
    /// out whether they differ. Nil leaves the bar with just the title; the sheet
    /// is still dismissible by swipe.
    ///
    /// In practice this is now only ever "Done": every cancel in the app is the
    /// pinned `MovarSecondaryAction` at the bottom of its sheet, next to the
    /// action it refuses. It keeps the inherited ACCENT, which is what the two
    /// other Done buttons (`movarSheetChrome`, both platforms) already use — a
    /// completion is not a refusal, and neutralising only this one would have left
    /// the app with two differently coloured Dones.
    var closeLabel: String? = nil
    var onClose: (() -> Void)? = nil
    @ViewBuilder let content: Content

    var body: some View {
        NavigationView {
            content
                .navigationTitle(title)
                .navigationBarTitleDisplayMode(.inline)
                // The `if let` sits INSIDE the item, not around it:
                // `ToolbarContentBuilder` grew `buildIf` in iOS 16 and this app
                // ships to 15.4, so a conditional at the toolbar level does not
                // compile. An item whose content resolves to nothing draws
                // nothing, which is the same outcome one version earlier.
                .toolbar {
                    ToolbarItem(placement: .navigationBarLeading) {
                        if let closeLabel = closeLabel, let onClose = onClose {
                            Button(closeLabel, action: onClose)
                        }
                    }
                }
        }
        .navigationViewStyle(StackNavigationViewStyle())
    }
}
#endif
