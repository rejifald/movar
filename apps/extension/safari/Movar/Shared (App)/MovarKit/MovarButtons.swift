//
//  MovarButtons.swift
//  Shared (App) / MovarKit
//
//  The Mac window's push buttons. See docs/design/host-app/mac/anatomy.md §5.8.
//

#if os(macOS)
import SwiftUI

/// The two heights a Mac button comes in: `control-regular` in a row or a
/// sheet, `control-compact` in a pane header, a notice or an add menu.
enum MovarButtonSize {
    case regular
    case compact

    /// AppKit's name for the height: its "large" is the styleguide's regular
    /// (28 pt), its "regular" the styleguide's compact (22 pt). This is the one
    /// place that knows.
    var controlSize: ControlSize {
        switch self {
        case .regular: return .large
        case .compact: return .regular
        }
    }
}

extension View {
    /// Styles a `Button` (or a `Menu`) as a native push button, as wide as its
    /// label. `isAccent` marks the pane's one primary button; everything else
    /// is the system's neutral bordered button.
    @ViewBuilder
    func movarButton(_ size: MovarButtonSize = .regular, isAccent: Bool = false) -> some View {
        if isAccent {
            buttonStyle(.borderedProminent).controlSize(size.controlSize)
        } else if #available(macOS 26.0, *) {
            // From macOS 26 a bordered button writes its label in the tint,
            // which makes every button read as the primary one. The accent is
            // kept for state, so the neutral buttons are tinted `label`.
            buttonStyle(.bordered).controlSize(size.controlSize).tint(MovarPalette.label)
        } else {
            buttonStyle(.bordered).controlSize(size.controlSize)
        }
    }
}
#endif
