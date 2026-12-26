//
//  MovarStatusCard.swift
//  Shared (App) / MovarKit
//

#if os(iOS)
import Combine
import SwiftUI

/// The iPhone's setup card: glyph tile, headline, helper, route, note,
/// «Готово». The Mac states the same banner in `MacStatusPane`.
///
/// Place it as one row of a `MovarSection` (it is ONE row; no rules between its
/// parts). `onConfirm` is where the caller sets `about.setupCardDismissed`.
struct MovarStatusCard: View {

    let banner: EnablementBanner
    let onConfirm: () -> Void

    var body: some View {
        switch banner.action {
        case .note(let note):
            card(note: note)
        case .openSafariSettings:
            // The Mac's action; the banner never carries it on iOS.
            EmptyView()
        }
    }

    private func card(note: String) -> some View {
        VStack(alignment: .leading, spacing: MovarMetrics.Space.sm) {
            HStack(spacing: MovarMetrics.Space.sm) {
                Image(systemName: "safari")
                    .foregroundColor(MovarPalette.onBrand)
                    .frame(width: MovarMetrics.tile, height: MovarMetrics.tile)
                    .background(
                        RoundedRectangle(cornerRadius: MovarMetrics.cornerTile)
                            .fill(MovarPalette.brandFill)
                    )
                    .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: MovarMetrics.Space.xxs) {
                    Text(banner.headline)
                        .font(.headline)
                        .foregroundColor(MovarPalette.label)
                        .accessibilityAddTraits(.isHeader)
                    movarUnhyphenated(banner.helper)
                        .font(.subheadline)
                        .foregroundColor(MovarPalette.secondaryLabel)
                }
            }
            MovarStepList(steps: [
                MovarStepList.routeStep(banner),
                MovarStepList.Step(
                    id: 1, text: Text(HostStrings.movarKitSetupStepTurnOn),
                    spoken: HostStrings.movarKitSetupStepTurnOn),
                MovarStepList.Step(
                    id: 2, text: Text(HostStrings.movarKitSetupStepAllow),
                    spoken: HostStrings.movarKitSetupStepAllow),
            ])
            movarUnhyphenated(note)
                .font(.footnote)
                .foregroundColor(MovarPalette.secondaryLabel)
            MovarCallToAction(HostStrings.aboutSetupDone, action: onConfirm)
        }
        .padding(.vertical, MovarMetrics.Space.xs)
    }
}
#endif
