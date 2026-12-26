//
//  MovarType.swift
//  Shared (App) / MovarKit
//
//  The Mac window's type roles. See docs/design/host-app/mac/anatomy.md §5.0.
//

#if os(macOS)
import SwiftUI

/// Type by ROLE, in the system face. Each role is a macOS text style, so it
/// follows the system's text size; a Mac pane never sets a point size.
///
/// On macOS `.subheadline` is the 11 pt step. `.footnote` and `.caption` are
/// 10 pt there, which the styleguide does not use.
enum MovarType {
    /// The one title a pane has.
    static let paneTitle: Font = .title2.weight(.bold)
    /// A group's header.
    static let headline: Font = .headline
    /// A row's title, a sentence, a control's label.
    static let body: Font = .body
    /// The selected sidebar row, the app's name, a figure that leads a sentence.
    static let bodyStrong: Font = .body.weight(.semibold)
    /// A row's description, a group's footer, a count.
    static let caption: Font = .subheadline
    /// A sidebar section header, a badge, a step number.
    static let captionStrong: Font = .subheadline.weight(.semibold)
    /// A domain or an address.
    static let mono: Font = .system(.callout, design: .monospaced)
    /// A domain or an address as it is typed into a field. Body-sized, because
    /// a native field is as tall as its font: `mono` would make the field a
    /// point shorter than the same field showing its placeholder.
    static let fieldMono: Font = .system(.body, design: .monospaced)
}
#endif
