//
//  MovarNotice.swift
//  Shared (App) / MovarKit
//
//  Mac window, styleguide rebuild. See docs/design/host-app/mac/anatomy.md.
//

#if os(macOS)
import SwiftUI

/// A warning band across the top of a group, with the one button that clears the
/// state it describes. It has no close button: it goes when the state does.
struct MovarNotice: View {
    private let message: String
    private let actionTitle: String
    private let action: () -> Void

    /// - Parameters:
    ///   - message: What is wrong.
    ///   - actionTitle: The button's label.
    ///   - action: What the button does about it.
    init(_ message: String, actionTitle: String, action: @escaping () -> Void) {
        self.message = message
        self.actionTitle = actionTitle
        self.action = action
    }

    var body: some View {
        HStack(spacing: MovarMetrics.Space.sm) {
            Image(systemName: "exclamationmark.triangle")
                .font(MovarType.body)
                .foregroundColor(MovarPalette.warning)
                .frame(width: MovarMetrics.icon, height: MovarMetrics.icon)
                .accessibilityHidden(true)
            movarUnhyphenated(message)
                .font(MovarType.body)
                .foregroundColor(MovarPalette.label)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)
                .accessibilityLabel(Text(message))
            Button(actionTitle, action: action)
                .movarButton(.compact)
                .fixedSize()
        }
        .padding(.horizontal, MovarMetrics.Space.md)
        .padding(.vertical, MovarMetrics.Space.sm)
        .frame(maxWidth: .infinity)
        .background(MovarPalette.warningTint)
    }
}
#endif
