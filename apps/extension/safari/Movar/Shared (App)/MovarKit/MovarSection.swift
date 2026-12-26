//
//  MovarSection.swift
//  Shared (App) / MovarKit
//

#if os(iOS)
import SwiftUI

/// A `Section` with the app's header/footer typography.
///
/// In the footer `movarWrapping()` lets the text take as many lines as it needs,
/// and `movarUnhyphenated` keeps Ukrainian words whole.
struct MovarSection<Content: View>: View {

    private let header: String?
    private let footer: String?
    private let content: Content

    init(_ header: String? = nil, footer: String? = nil, @ViewBuilder content: () -> Content) {
        self.header = header
        self.footer = footer
        self.content = content()
    }

    var body: some View {
        Section(header: headerView, footer: footerView) {
            content
        }
    }

    @ViewBuilder
    private var headerView: some View {
        if let header = header {
            Text(header)
                .font(.footnote)
                .foregroundColor(MovarPalette.secondaryLabel)
                .textCase(nil)
        }
    }

    @ViewBuilder
    private var footerView: some View {
        if let footer = footer {
            movarUnhyphenated(footer)
                .font(.footnote)
                .foregroundColor(MovarPalette.secondaryLabel)
                .movarWrapping()
        }
    }
}
#endif
