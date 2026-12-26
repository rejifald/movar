//
//  MovarPane.swift
//  Shared (App) / MovarKit
//
//  Mac window, styleguide rebuild. See docs/design/host-app/mac/anatomy.md.
//

#if os(macOS)
import SwiftUI

/// A Mac pane: a scrolling column that opens with its title and one sentence
/// saying what is true now, followed by its groups. It draws no background; the
/// window's shell does.
struct MovarPane<Actions: View, Content: View>: View {
    private let title: String
    private let status: Text
    private let problem: String?
    private let isWide: Bool
    private let actions: Actions
    private let content: Content

    @State private var columnWidth: CGFloat = 0

    /// - Parameters:
    ///   - title: The pane's only title.
    ///   - status: The sentence under it; may mix fonts and colours.
    ///   - problem: A line in `danger` under the sentence.
    ///   - isWide: Lets the column grow to two measures (the report).
    ///   - actions: At most two buttons, already styled `.movarButton(.compact)`.
    ///   - content: The pane's groups.
    init(
        title: String, status: Text, problem: String? = nil, isWide: Bool = false,
        @ViewBuilder actions: () -> Actions, @ViewBuilder content: () -> Content
    ) {
        self.title = title
        self.status = status
        self.problem = problem
        self.isWide = isWide
        self.actions = actions()
        self.content = content()
    }

    var body: some View {
        ScrollView(.vertical) {
            VStack(alignment: .leading, spacing: MovarMetrics.Space.md) {
                header
                VStack(alignment: .leading, spacing: MovarMetrics.Space.md) {
                    content
                }
                .environment(\.movarPaneColumnWidth, columnWidth)
            }
            .frame(maxWidth: maxColumnWidth, alignment: .leading)
            .background(
                GeometryReader { proxy in
                    Color.clear.preference(key: PaneColumnWidthKey.self, value: proxy.size.width)
                }
            )
            .onPreferenceChange(PaneColumnWidthKey.self) { columnWidth = $0 }
            .padding(.top, MovarMetrics.Space.lg)
            .padding([.horizontal, .bottom], MovarMetrics.Space.xl)
            .frame(maxWidth: .infinity)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    private var maxColumnWidth: CGFloat {
        isWide ? 2 * MovarMeasure.column + MovarMetrics.Space.md : MovarMeasure.column
    }

    /// Below the report's two-column width, actions on the title's line would
    /// cut an ordinary host name.
    private var stacksActions: Bool {
        // An empty line of actions would still take the stack's spacing.
        Actions.self != EmptyView.self && columnWidth < MovarMetrics.reportTwoColumnMin
    }

    private var header: some View {
        VStack(alignment: .leading, spacing: MovarMetrics.Space.xxs) {
            VStack(alignment: .leading, spacing: MovarMetrics.Space.sm) {
                VStack(alignment: .leading, spacing: MovarMetrics.Space.xxs) {
                    HStack(spacing: MovarMetrics.Space.xs) {
                        Text(title)
                            .font(MovarType.paneTitle)
                            .foregroundColor(MovarPalette.label)
                            .lineLimit(1)
                            .truncationMode(.middle)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .accessibilityAddTraits(.isHeader)
                        if !stacksActions {
                            // No height of their own: buttons are taller than
                            // the title and would push it and the sentence down.
                            actions.fixedSize().frame(height: 0)
                        }
                    }
                    status
                        .font(MovarType.body)
                        .foregroundColor(MovarPalette.secondaryLabel)
                        .fixedSize(horizontal: false, vertical: true)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
                if stacksActions {
                    HStack(spacing: MovarMetrics.Space.xs) {
                        actions.fixedSize()
                    }
                }
            }
            if let problem = problem {
                movarUnhyphenated(problem)
                    .font(MovarType.caption)
                    .foregroundColor(MovarPalette.danger)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityLabel(Text(problem))
            }
        }
        // Lines the title and sentence up with the text inside the groups.
        .padding(.horizontal, MovarMetrics.Space.md)
    }
}

extension MovarPane where Actions == EmptyView {
    /// A pane with no header actions.
    init(
        title: String, status: Text, problem: String? = nil, isWide: Bool = false,
        @ViewBuilder content: () -> Content
    ) {
        self.init(
            title: title, status: status, problem: problem, isWide: isWide,
            actions: { EmptyView() }, content: content)
    }

    /// A pane with no header actions and a plain sentence.
    init(
        title: String, status: String, problem: String? = nil, isWide: Bool = false,
        @ViewBuilder content: () -> Content
    ) {
        self.init(
            title: title, status: movarUnhyphenated(status), problem: problem, isWide: isWide,
            content: content)
    }
}

/// Carries the column's measured width from its background up to the pane.
private struct PaneColumnWidthKey: PreferenceKey {
    static let defaultValue: CGFloat = 0

    static func reduce(value: inout CGFloat, nextValue: () -> CGFloat) {
        value = max(value, nextValue())
    }
}

/// Zero until the pane has been measured.
private struct MovarPaneColumnWidthEnvironmentKey: EnvironmentKey {
    static let defaultValue: CGFloat = 0
}

extension EnvironmentValues {
    /// The current width of the enclosing `MovarPane`'s column, for content that
    /// changes its layout with it.
    var movarPaneColumnWidth: CGFloat {
        get { self[MovarPaneColumnWidthEnvironmentKey.self] }
        set { self[MovarPaneColumnWidthEnvironmentKey.self] = newValue }
    }
}
#endif
