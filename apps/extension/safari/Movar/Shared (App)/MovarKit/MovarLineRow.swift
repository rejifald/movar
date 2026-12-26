//
//  MovarLineRow.swift
//  Shared (App) / MovarKit
//
//  Mac window, styleguide rebuild. See docs/design/host-app/mac/anatomy.md.
//

#if os(macOS)
import SwiftUI

extension View {
    /// The standard box of a row inside a `MovarGroup`.
    func movarRow() -> some View {
        padding(.horizontal, MovarMetrics.Space.md)
            .padding(.vertical, MovarMetrics.Space.xs)
            .frame(maxWidth: .infinity, minHeight: MovarMetrics.rowMin, alignment: .leading)
    }
}

/// A row of a title, an optional description and at most one trailing control.
struct MovarLineRow<Trailing: View>: View {
    private let title: String
    private let description: String?
    private let isMonospaced: Bool
    private let trailing: Trailing

    @Environment(\.isEnabled) private var isEnabled

    /// - Parameters:
    ///   - title: What the row is about.
    ///   - description: A second line under the title.
    ///   - isMonospaced: For a domain or an address.
    ///   - trailing: The row's one control or value.
    init(
        _ title: String, description: String? = nil, isMonospaced: Bool = false,
        @ViewBuilder trailing: () -> Trailing
    ) {
        self.title = title
        self.description = description
        self.isMonospaced = isMonospaced
        self.trailing = trailing()
    }

    var body: some View {
        HStack(spacing: MovarMetrics.Space.sm) {
            MovarRowText(title: title, description: description, isMonospaced: isMonospaced)
            trailing
        }
        .movarRow()
        .opacity(isEnabled ? 1 : MovarMetrics.disabledOpacity)
    }
}

extension MovarLineRow where Trailing == EmptyView {
    /// A row that only states something.
    init(_ title: String, description: String? = nil, isMonospaced: Bool = false) {
        self.init(title, description: description, isMonospaced: isMonospaced) { EmptyView() }
    }
}

/// A row that turns one setting on or off; a click anywhere in it flips it.
struct MovarSwitchRow: View {
    private let title: String
    private let description: String?
    @Binding private var isOn: Bool

    @Environment(\.isEnabled) private var isEnabled

    /// - Parameters:
    ///   - title: The setting; also the switch's accessibility name.
    ///   - description: A second line, read as the switch's hint.
    ///   - isOn: The setting's value.
    init(_ title: String, description: String? = nil, isOn: Binding<Bool>) {
        self.title = title
        self.description = description
        self._isOn = isOn
    }

    var body: some View {
        HStack(spacing: MovarMetrics.Space.sm) {
            // The switch already carries these words for VoiceOver.
            MovarRowText(title: title, description: description)
                .accessibilityHidden(true)
            Toggle(title, isOn: $isOn)
                .toggleStyle(.switch)
                .labelsHidden()
                .accessibilityHint(Text(description ?? ""))
        }
        .movarRow()
        .contentShape(Rectangle())
        .onTapGesture {
            if isEnabled { isOn.toggle() }
        }
        .opacity(isEnabled ? 1 : MovarMetrics.disabledOpacity)
    }
}

/// A row that opens something within the app; the whole row is the button.
struct MovarOpenRow: View {
    private let title: String
    private let action: () -> Void

    @Environment(\.isEnabled) private var isEnabled

    /// - Parameters:
    ///   - title: What opens.
    ///   - action: Opens it.
    init(_ title: String, action: @escaping () -> Void) {
        self.title = title
        self.action = action
    }

    var body: some View {
        Button(action: action) {
            HStack(spacing: MovarMetrics.Space.sm) {
                MovarRowText(title: title)
                MovarRowGlyph(name: "chevron.right", color: MovarPalette.secondaryLabel)
            }
            .movarRow()
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(Text(title))
        .opacity(isEnabled ? 1 : MovarMetrics.disabledOpacity)
    }
}

/// A row that leaves the app; the whole row is the button.
struct MovarLinkRow: View {
    private let title: String
    private let value: String?
    private let action: () -> Void

    @Environment(\.isEnabled) private var isEnabled

    /// - Parameters:
    ///   - title: Where the link goes.
    ///   - value: A short fact shown before the arrow.
    ///   - action: Follows the link.
    init(_ title: String, value: String? = nil, action: @escaping () -> Void) {
        self.title = title
        self.value = value
        self.action = action
    }

    var body: some View {
        Button(action: action) {
            HStack(spacing: MovarMetrics.Space.sm) {
                MovarRowText(title: title, color: MovarPalette.brandText)
                HStack(spacing: MovarMetrics.Space.xs) {
                    if let value = value {
                        Text(value)
                            .font(MovarType.body)
                            .foregroundColor(MovarPalette.secondaryLabel)
                    }
                    MovarRowGlyph(name: "arrow.up.right", color: MovarPalette.brandText)
                }
            }
            .movarRow()
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(Text(title))
        .accessibilityValue(Text(value ?? ""))
        .opacity(isEnabled ? 1 : MovarMetrics.disabledOpacity)
    }
}

/// The leading text of a row, filling the width left of the control.
private struct MovarRowText: View {
    let title: String
    var description: String? = nil
    var isMonospaced = false
    var color = MovarPalette.label

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            // A domain keeps its real characters: the word joiners would stay in
            // it wherever it is read back.
            (isMonospaced ? Text(title) : movarUnhyphenated(title))
                .font(isMonospaced ? MovarType.mono : MovarType.body)
                .foregroundColor(color)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityLabel(Text(title))
            if let description = description {
                movarUnhyphenated(description)
                    .font(MovarType.caption)
                    .foregroundColor(MovarPalette.secondaryLabel)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityLabel(Text(description))
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// The glyph saying what a click on the whole row does.
private struct MovarRowGlyph: View {
    let name: String
    let color: Color

    var body: some View {
        Image(systemName: name)
            .font(MovarType.caption)
            .foregroundColor(color)
            .frame(width: MovarMetrics.icon, height: MovarMetrics.icon)
            .accessibilityHidden(true)
    }
}
#endif
