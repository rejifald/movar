//
//  MacAboutPane.swift
//  Shared (App)
//
//  «Про Мовар»: the version and the links that leave the app.
//  See docs/design/host-app/mac/anatomy.md.
//

#if os(macOS)
import SwiftUI

/// The Mac's About pane: the version, and the links that leave the app, grouped
/// by the question each answers.
struct MacAboutPane: View {

    var body: some View {
        MovarPane(
            title: HostStrings.settingsAbout,
            status: HostStrings.aboutVersion(HostActions.appVersion)
        ) {
            MovarGroup(HostStrings.aboutGroupApp) {
                MovarLinkRow(HostStrings.aboutWhatsNew) {
                    HostActions.openChangelog(version: HostActions.appVersion)
                }
                MovarLinkRow(HostStrings.aboutLicense, value: "MIT") {
                    HostActions.openLicense()
                }
            }
            MovarGroup(HostStrings.aboutGroupSupport) {
                MovarLinkRow(HostStrings.feedback) { HostActions.openFeedback() }
                MovarLinkRow(HostStrings.aboutRate) { HostActions.openAppStoreReview() }
            }
            MovarGroup(HostStrings.aboutGroupLegal) {
                MovarLinkRow(HostStrings.aboutPrivacy) { HostActions.openPrivacyPolicy() }
                MovarLinkRow(HostStrings.aboutSourceCode) { HostActions.openSourceCode() }
                MovarLinkRow(HostStrings.aboutLicenses) { HostActions.openLicenses() }
            }
        }
    }
}
#endif
