//
//  MovarProgressRow.swift
//  Shared (App) / MovarKit
//
//  Mac window, styleguide rebuild. See docs/design/host-app/mac/anatomy.md.
//

#if os(macOS)
import SwiftUI

/// How far a running job has got: what is running, the system's bar, and the
/// count under it.
struct MovarProgressRow: View {
    private let title: String
    private let done: Int
    private let total: Int
    private let caption: String?

    /// - Parameters:
    ///   - title: What is running.
    ///   - done: Steps finished.
    ///   - total: Steps in all; zero or less while unknown.
    ///   - caption: The count, in words.
    init(title: String, done: Int, total: Int, caption: String?) {
        self.title = title
        self.done = done
        self.total = total
        self.caption = caption
    }

    var body: some View {
        VStack(alignment: .leading, spacing: MovarMetrics.Space.xs) {
            movarUnhyphenated(title)
                .font(MovarType.body)
                .foregroundColor(MovarPalette.label)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityLabel(Text(title))
            bar
                .progressViewStyle(.linear)
                .tint(MovarPalette.brandFill)
                // The system's view pads its track; laid out at the track's
                // height, both gaps are the stack's.
                .frame(height: MovarMetrics.progressTrackHeight)
            if let caption = caption {
                movarUnhyphenated(caption)
                    .font(MovarType.caption)
                    .foregroundColor(MovarPalette.secondaryLabel)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityLabel(Text(caption))
            }
        }
        .movarRow()
    }

    @ViewBuilder
    private var bar: some View {
        if total > 0 {
            // `ProgressView` faults on a value outside its range.
            ProgressView(value: Double(min(max(done, 0), total)), total: Double(total))
        } else {
            ProgressView()
        }
    }
}
#endif
