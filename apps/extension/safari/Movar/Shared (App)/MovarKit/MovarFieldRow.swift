//
//  MovarFieldRow.swift
//  Shared (App) / MovarKit
//
//  Mac window, styleguide rebuild. See docs/design/host-app/mac/anatomy.md.
//

#if os(macOS)
import SwiftUI

/// A text field and the button that submits it, in one row. The button stays
/// enabled for an empty field: the caller checks on submit and says why.
struct MovarFieldRow: View {
    @Binding private var text: String
    private let placeholder: String
    private let buttonTitle: String
    private let isAccent: Bool
    private let isMonospaced: Bool
    private let hasError: Bool
    private let isBusy: Bool
    private let focusOnAppear: Bool
    private let onSubmit: () -> Void

    @FocusState private var isFocused: Bool

    /// - Parameters:
    ///   - text: What is typed.
    ///   - placeholder: Shown in the empty field; also its accessibility name.
    ///   - buttonTitle: The submit button's label.
    ///   - isAccent: Makes the button the pane's primary one.
    ///   - isMonospaced: For a domain or an address.
    ///   - hasError: Rings the field in `danger`; the group's footer says why.
    ///   - isBusy: Disables the field and the button.
    ///   - focusOnAppear: Puts the cursor in the field when the row appears.
    ///   - onSubmit: Called by the button and by Return.
    init(
        text: Binding<String>, placeholder: String, buttonTitle: String, isAccent: Bool = false,
        isMonospaced: Bool = false, hasError: Bool = false, isBusy: Bool = false,
        focusOnAppear: Bool = false, onSubmit: @escaping () -> Void
    ) {
        self._text = text
        self.placeholder = placeholder
        self.buttonTitle = buttonTitle
        self.isAccent = isAccent
        self.isMonospaced = isMonospaced
        self.hasError = hasError
        self.isBusy = isBusy
        self.focusOnAppear = focusOnAppear
        self.onSubmit = onSubmit
    }

    var body: some View {
        HStack(spacing: MovarMetrics.Space.sm) {
            TextField(placeholder, text: $text)
                .textFieldStyle(.roundedBorder)
                .controlSize(.large)
                // A native placeholder takes the field's font, and it is prose.
                .font(isMonospaced && !text.isEmpty ? MovarType.fieldMono : MovarType.body)
                .disableAutocorrection(true)
                .focused($isFocused)
                .onSubmit(onSubmit)
                .accessibilityLabel(Text(placeholder))
                .overlay(errorBorder)
            Button(buttonTitle, action: onSubmit)
                .movarButton(.regular, isAccent: isAccent)
                .fixedSize()
        }
        .disabled(isBusy)
        .movarRow()
        .onAppear {
            if focusOnAppear { isFocused = true }
        }
    }

    @ViewBuilder
    private var errorBorder: some View {
        if hasError {
            RoundedRectangle(cornerRadius: MovarMetrics.Radius.control, style: .continuous)
                .strokeBorder(MovarPalette.danger, lineWidth: MovarMetrics.ring)
                .allowsHitTesting(false)
        }
    }
}
#endif
