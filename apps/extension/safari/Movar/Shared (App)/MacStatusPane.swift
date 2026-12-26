//
//  MacStatusPane.swift
//  Shared (App)
//
//  The pane behind the sidebar's first row: is Movar on in Safari, and how to turn it on.
//  See docs/design/host-app/mac/anatomy.md.
//

#if os(macOS)
import SwiftUI

/// The status destination: one sentence on whether Movar is on in Safari and,
/// while it is not, the button and the two steps that turn it on.
struct MacStatusPane: View {

    @ObservedObject var host: HostStateModel

    /// An unknown state counts as off: an unsigned local build never gets one.
    private var isEnabled: Bool { host.state?.isExtensionEnabled == true }

    var body: some View {
        MovarPane(
            title: HostStrings.settingsSafariHelpTitle,
            status: HostStrings.macStatusSentence(isEnabled: isEnabled)
        ) {
            if !isEnabled {
                MovarGroup(footer: HostStrings.movarKitStatusPaneNote) {
                    MovarNotice(
                        HostStrings.movarKitStatusDisabled,
                        actionTitle: openSafariLabel,
                        action: HostActions.openSafariPreferences)
                    MovarStepRow(number: 1, of: 2, HostStrings.movarKitSetupStepTurnOn)
                    MovarStepRow(number: 2, of: 2, HostStrings.movarKitSetupStepAllow)
                }
            }
        }
    }

    /// The banner names Safari's pane as this macOS does; before the host has
    /// reported, the button takes the same banner's wording for an unknown OS.
    private var openSafariLabel: String {
        let banner =
            host.banner
            ?? EnablementBanner.make(
                from: HostState(
                    platform: .mac, isExtensionEnabled: false,
                    usesSettingsWording: nil, iOSMajorVersion: nil))
        if case .openSafariSettings(let label)? = banner?.action { return label }
        return HostStrings.openPreferencesLabel
    }
}
#endif
