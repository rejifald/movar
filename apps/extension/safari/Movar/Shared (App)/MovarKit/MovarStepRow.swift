//
//  MovarStepRow.swift
//  Shared (App) / MovarKit
//
//  Mac window, styleguide rebuild. See docs/design/host-app/mac/anatomy.md.
//

#if os(macOS)
import SwiftUI

/// One numbered step of an instruction, as a row of a group.
struct MovarStepRow: View {
    private let number: Int
    private let total: Int
    private let text: String

    /// - Parameters:
    ///   - number: This step's place, from 1.
    ///   - total: How many steps there are, for VoiceOver.
    ///   - text: What to do.
    init(number: Int, of total: Int, _ text: String) {
        self.number = number
        self.total = total
        self.text = text
    }

    var body: some View {
        HStack(spacing: MovarMetrics.Space.sm) {
            Text(String(number))
                .font(MovarType.captionStrong)
                .foregroundColor(MovarPalette.brandText)
                .frame(width: MovarMetrics.stepBadge, height: MovarMetrics.stepBadge)
                .background(Circle().fill(MovarPalette.brandTint))
            movarUnhyphenated(text)
                .font(MovarType.body)
                .foregroundColor(MovarPalette.label)
                .fixedSize(horizontal: false, vertical: true)
        }
        .movarRow()
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text(HostStrings.movarKitStep(number, of: total, text)))
    }
}
#endif
