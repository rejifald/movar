//
//  MovarGroup.swift
//  Shared (App) / MovarKit
//
//  Mac window, styleguide rebuild. See docs/design/host-app/mac/anatomy.md.
//

#if os(macOS)
import SwiftUI

/// A box of rows with an optional header above and footer below. Each top-level
/// child of the content is one row; the rows pad themselves (`movarRow()`), so a
/// notice band can reach the box's edges.
struct MovarGroup<Content: View>: View {
    private let header: String?
    private let footer: String?
    private let footerIsError: Bool
    private let content: Content

    /// - Parameters:
    ///   - header: Named above the box.
    ///   - footer: Explains the box, under it.
    ///   - footerIsError: Draws the footer in `danger`.
    ///   - content: The rows.
    init(
        _ header: String? = nil, footer: String? = nil, footerIsError: Bool = false,
        @ViewBuilder content: () -> Content
    ) {
        self.header = header
        self.footer = footer
        self.footerIsError = footerIsError
        self.content = content()
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            if let header = header {
                Text(header)
                    .font(MovarType.headline)
                    .foregroundColor(MovarPalette.label)
                    .accessibilityAddTraits(.isHeader)
                    .padding(.horizontal, MovarMetrics.Space.md)
                    .padding(.top, MovarMetrics.Space.xxs)
                    .padding(.bottom, MovarMetrics.Space.xs)
            }
            box
            if let footer = footer {
                movarUnhyphenated(footer)
                    .font(MovarType.caption)
                    .foregroundColor(footerIsError ? MovarPalette.danger : MovarPalette.secondaryLabel)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityLabel(Text(footer))
                    .padding(.horizontal, MovarMetrics.Space.md)
                    .padding(.top, MovarMetrics.Space.xs)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private var box: some View {
        let shape = RoundedRectangle(cornerRadius: MovarMetrics.Radius.group, style: .continuous)
        return _VariadicView.Tree(MovarGroupRows()) { content }
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(MovarPalette.row)
            .clipShape(shape)
            .overlay(shape.strokeBorder(MovarPalette.separator, lineWidth: MovarMetrics.stroke))
    }
}

/// Stacks a group's rows with a hairline between each two. The variadic tree is
/// what tells the rows apart on macOS 12, however the caller composed them.
private struct MovarGroupRows: _VariadicView.UnaryViewRoot {
    func body(children: _VariadicView.Children) -> some View {
        VStack(spacing: 0) {
            ForEach(children) { child in
                if child.id != children.first?.id {
                    MovarPalette.separator
                        .frame(height: MovarMetrics.stroke)
                        .padding(.horizontal, MovarMetrics.Space.md)
                }
                child
            }
        }
    }
}
#endif
