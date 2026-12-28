//
//  MacAuditSheets.swift
//  Shared (App)
//
//  The two sheets of the audit flow: the once-per-session consent, and what Movar Audit is.
//  See docs/design/host-app/mac/anatomy.md.
//

#if os(macOS)
import SwiftUI

/// The acknowledgement before a session's first audit: who is contacted and
/// what the request carries, with the choice to go ahead or not.
struct MacAuditConfirmSheet: View {

    let target: String
    let onCancel: () -> Void
    let onProceed: () -> Void

    var body: some View {
        let host = AuditModel.hostOf(target)
        VStack(alignment: .leading, spacing: MovarMetrics.Space.md) {
            MacSheetTitle(text: HostStrings.auditConfirmTitle)
            Text(host)
                .font(MovarType.mono)
                .foregroundColor(MovarPalette.label)
                .fixedSize(horizontal: false, vertical: true)
                .modifier(MacSheetProseInset())
            MacSheetParagraph(
                text: HostStrings.auditConfirmBody(host), color: MovarPalette.secondaryLabel)
            MovarGroup(footer: HostStrings.auditConfirmOnce) {
                ForEach(HostStrings.auditConfirmPoints, id: \.self) { point in
                    MovarLineRow(point)
                }
            }
            HStack(spacing: MovarMetrics.Space.xs) {
                Spacer(minLength: 0)
                Button(HostStrings.auditConfirmCancel, action: onCancel)
                    .movarButton(.regular)
                    .keyboardShortcut(.cancelAction)
                Button(HostStrings.auditConfirmProceed, action: onProceed)
                    .movarButton(.regular, isAccent: true)
                    .keyboardShortcut(.defaultAction)
            }
        }
        .modifier(MacSheetChrome())
    }
}

/// The explainer behind «What Movar Audit is»: what the tool claims, and what it
/// does to the audited site. Only read, so it has one way out.
struct MacAuditAboutSheet: View {

    let onDone: () -> Void

    @State private var contentHeight: CGFloat = 0
    @State private var availableHeight = Self.cap(forWindow: MovarMetrics.Window.minHeight)

    /// The tallest the sheet may be over a window with this much content height.
    /// The floor keeps enough to scroll in if the window reports next to nothing.
    private static func cap(forWindow height: CGFloat) -> CGFloat {
        max(height - 2 * MovarMetrics.Sheet.windowInset, MovarMetrics.Window.minHeight / 2)
    }

    private var isCapped: Bool { contentHeight > availableHeight }

    var body: some View {
        // Only the text scrolls: the sheet's one button stays in sight however
        // short the window is.
        VStack(spacing: 0) {
            ScrollView(.vertical) {
                content.modifier(MacSheetHeightReport())
            }
            footer.modifier(MacSheetHeightReport())
        }
        // A scroll view has no height of its own: the sheet takes its text's and
        // button's, up to what the window behind it can hold.
        .frame(
            width: MovarMetrics.Sheet.width,
            height: contentHeight > 0 ? min(contentHeight, availableHeight) : availableHeight
        )
        .onPreferenceChange(MacSheetHeightKey.self) { contentHeight = $0 }
        .background(
            MacSheetParentHeight { availableHeight = Self.cap(forWindow: $0) }
                .accessibilityHidden(true)
        )
        .background(MovarPalette.background)
        .movarTint()
    }

    private var content: some View {
        VStack(alignment: .leading, spacing: MovarMetrics.Space.md) {
            MacSheetTitle(text: HostStrings.auditAboutTitle)
            MacSheetParagraph(text: HostStrings.auditAboutBody)
            ForEach(HostStrings.auditAboutPoints, id: \.self) { point in
                MacSheetParagraph(text: point)
            }
            MovarGroup(HostStrings.auditPrivacyTitle) {
                ForEach(HostStrings.auditPrivacyItems, id: \.self) { item in
                    MovarLineRow(item)
                }
            }
        }
        .padding([.top, .horizontal], MovarMetrics.Space.xl)
        .padding(.bottom, MovarMetrics.Space.md)
        // Not `Sheet.width`: a scroller that is always shown takes some of it.
        .frame(maxWidth: .infinity, alignment: .leading)
        .fixedSize(horizontal: false, vertical: true)
    }

    /// The pinned button, set off from the text only while there is text under it.
    private var footer: some View {
        VStack(spacing: 0) {
            if isCapped {
                Rectangle()
                    .fill(MovarPalette.separator)
                    .frame(height: MovarMetrics.stroke)
                    .accessibilityHidden(true)
            }
            buttonRow.padding(.top, isCapped ? MovarMetrics.Space.md : 0)
        }
    }

    private var buttonRow: some View {
        HStack {
            Spacer(minLength: 0)
            Button(HostStrings.commonDone, action: onDone)
                .movarButton(.regular)
                .keyboardShortcut(.cancelAction)
        }
        // A button holds one shortcut, and giving the visible one Return would
        // paint it as the accent button; Return gets its own unseen button.
        .background(
            Button(HostStrings.commonDone, action: onDone)
                .keyboardShortcut(.defaultAction)
                .opacity(0)
                .accessibilityHidden(true)
        )
        .padding([.horizontal, .bottom], MovarMetrics.Space.xl)
    }
}

/// What both sheets share around their content: the width, the inset, the
/// window's ground and the accent, which does not cross a presentation.
private struct MacSheetChrome: ViewModifier {

    func body(content: Content) -> some View {
        content
            .padding(MovarMetrics.Space.xl)
            .frame(width: MovarMetrics.Sheet.width, alignment: .leading)
            .fixedSize(horizontal: false, vertical: true)
            .background(MovarPalette.background)
            .movarTint()
    }
}

/// A sheet's one title.
private struct MacSheetTitle: View {

    let text: String

    var body: some View {
        movarUnhyphenated(text)
            .font(MovarType.paneTitle)
            .foregroundColor(MovarPalette.label)
            .fixedSize(horizontal: false, vertical: true)
            .accessibilityLabel(Text(text))
            .accessibilityAddTraits(.isHeader)
            .modifier(MacSheetProseInset())
    }
}

/// A sentence or more standing on the sheet's ground, outside any group.
private struct MacSheetParagraph: View {

    let text: String
    var color = MovarPalette.label

    var body: some View {
        movarUnhyphenated(text)
            .font(MovarType.body)
            .foregroundColor(color)
            .fixedSize(horizontal: false, vertical: true)
            .accessibilityLabel(Text(text))
            .modifier(MacSheetProseInset())
    }
}

/// Lines prose on the sheet's ground up with the text inside its groups, as a
/// pane's header does. A group insets its own header and footer.
private struct MacSheetProseInset: ViewModifier {

    func body(content: Content) -> some View {
        content.padding(.horizontal, MovarMetrics.Space.md)
    }
}

/// Carries the explainer's laid-out height up to the sheet: its two parts add up.
private struct MacSheetHeightKey: PreferenceKey {
    static let defaultValue: CGFloat = 0

    static func reduce(value: inout CGFloat, nextValue: () -> CGFloat) {
        value += nextValue()
    }
}

/// Measures one of those parts.
private struct MacSheetHeightReport: ViewModifier {

    func body(content: Content) -> some View {
        content.background(
            GeometryReader { proxy in
                Color.clear.preference(key: MacSheetHeightKey.self, value: proxy.size.height)
            }
        )
    }
}

/// Reports the height of the window that presents the sheet, and again when it
/// is resized. The app's main window will not do: there is none while another
/// app is active.
private struct MacSheetParentHeight: NSViewRepresentable {

    let onHeight: (CGFloat) -> Void

    func makeNSView(context: Context) -> Reader {
        Reader()
    }

    func updateNSView(_ view: Reader, context: Context) {
        view.onHeight = onHeight
    }

    final class Reader: NSView {
        var onHeight: ((CGFloat) -> Void)?

        /// The sheet gets its parent some turns after the view gets its window,
        /// and nothing announces it while the app is inactive.
        private static let attempts = 20
        private static let retryDelay = DispatchTimeInterval.milliseconds(50)

        override func viewDidMoveToWindow() {
            super.viewDidMoveToWindow()
            NotificationCenter.default.removeObserver(self)
            if window != nil { findParent(attemptsLeft: Self.attempts) }
        }

        private func findParent(attemptsLeft: Int) {
            DispatchQueue.main.asyncAfter(deadline: .now() + Self.retryDelay) { [weak self] in
                guard let self = self, let window = self.window else { return }
                guard let parent = window.sheetParent else {
                    if attemptsLeft > 1 { self.findParent(attemptsLeft: attemptsLeft - 1) }
                    return
                }
                NotificationCenter.default.addObserver(
                    self, selector: #selector(self.parentResized),
                    name: NSWindow.didResizeNotification, object: parent)
                self.onHeight?(parent.frame.height)
            }
        }

        @objc private func parentResized(_ notification: Notification) {
            guard let parent = notification.object as? NSWindow else { return }
            onHeight?(parent.frame.height)
        }
    }
}
#endif
