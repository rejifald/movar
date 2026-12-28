//
//  MovarExpandableRow.swift
//  Shared (App) / MovarKit
//
//  Mac window, styleguide rebuild. See docs/design/host-app/mac/anatomy.md.
//

#if os(macOS)
import SwiftUI

/// A row that opens in place: the label is the button, and the detail appears
/// under it inside the same row. Stands in for `DisclosureGroup`, whose style
/// cannot be replaced before macOS 13.
struct MovarExpandableRow<Label: View, Detail: View>: View {
    private let externalIsExpanded: Binding<Bool>?
    private let label: Label
    private let detail: Detail

    @State private var ownIsExpanded = false
    @Environment(\.isEnabled) private var isEnabled

    /// A row that keeps its own state, closed at first.
    init(@ViewBuilder label: () -> Label, @ViewBuilder detail: () -> Detail) {
        self.externalIsExpanded = nil
        self.label = label()
        self.detail = detail()
    }

    /// A row whose state the caller holds.
    init(
        isExpanded: Binding<Bool>, @ViewBuilder label: () -> Label,
        @ViewBuilder detail: () -> Detail
    ) {
        self.externalIsExpanded = isExpanded
        self.label = label()
        self.detail = detail()
    }

    var body: some View {
        let isExpanded = externalIsExpanded ?? $ownIsExpanded
        VStack(alignment: .leading, spacing: MovarMetrics.Space.xs) {
            Button {
                isExpanded.wrappedValue.toggle()
            } label: {
                HStack(spacing: MovarMetrics.Space.sm) {
                    label.frame(maxWidth: .infinity, alignment: .leading)
                    Image(systemName: "chevron.right")
                        .font(MovarType.caption)
                        .foregroundColor(MovarPalette.secondaryLabel)
                        .rotationEffect(.degrees(isExpanded.wrappedValue ? 90 : 0))
                        .frame(width: MovarMetrics.icon, height: MovarMetrics.icon)
                        .accessibilityHidden(true)
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            // One element that a press opens. A `DisclosureGroup` given as the
            // representation ignored the press, and before macOS 13 nothing
            // else says "expanded", so the row says it as its value.
            .accessibilityElement(children: .combine)
            .accessibilityAddTraits(.isButton)
            .accessibilityAction { isExpanded.wrappedValue.toggle() }
            .accessibilityValue(
                Text(HostStrings.macRowState(isExpanded: isExpanded.wrappedValue)))
            if isExpanded.wrappedValue {
                detail.frame(maxWidth: .infinity, alignment: .leading)
            }
        }
        .movarRow()
        .opacity(isEnabled ? 1 : MovarMetrics.disabledOpacity)
    }
}
#endif
