//
//  MacSkippedSitesPane.swift
//  Shared (App)
//
//  «Пропущені сайти»: the domains Movar leaves alone.
//  See docs/design/host-app/mac/anatomy.md.
//

#if os(macOS)
import SwiftUI

/// The Mac's skipped-sites pane: a field that adds a domain, and the domains
/// Movar leaves alone.
struct MacSkippedSitesPane: View {

    @ObservedObject var store: SettingsStore

    @State private var draft = ""
    @State private var error: String?

    var body: some View {
        MovarPane(
            title: HostStrings.settingsSkippedSitesTitle, status: HostStrings.settingsSkippedEmptyLine
        ) {
            MovarGroup(
                footer: error ?? HostStrings.settingsSkippedSubdomains, footerIsError: error != nil
            ) {
                MovarFieldRow(
                    text: $draft,
                    placeholder: HostStrings.settingsSkippedPlaceholder,
                    buttonTitle: HostStrings.settingsSkippedEmptyAction,
                    isMonospaced: true,
                    hasError: error != nil,
                    onSubmit: submit
                )
                if store.settings.allowlist.isEmpty {
                    ghostRow
                } else {
                    ForEach(store.settings.allowlist, id: \.self) { domain in
                        row(domain)
                    }
                }
            }
        }
    }

    private func row(_ domain: String) -> some View {
        MovarLineRow(domain, isMonospaced: true) {
            Button {
                store.removeSkippedSite(domain)
            } label: {
                SkippedSiteRemoveGlyph()
            }
            .buttonStyle(.plain)
            .accessibilityLabel(Text(HostStrings.movarKitRemove(domain)))
        }
        .contextMenu {
            Button(HostStrings.settingsRemove) { store.removeSkippedSite(domain) }
        }
    }

    /// Shows what an entry will look like while there is none. It is a picture,
    /// so it takes no clicks and VoiceOver passes over it.
    private var ghostRow: some View {
        MovarLineRow(HostStrings.settingsSkippedGhost, isMonospaced: true) {
            SkippedSiteRemoveGlyph()
        }
        .opacity(MovarMetrics.ghostOpacity)
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }

    private func submit() {
        error = store.addSkippedSite(draft)
        if error == nil { draft = "" }
    }
}

/// The remove mark at the end of a domain's row, shared with the ghost row so
/// the two cannot drift apart.
private struct SkippedSiteRemoveGlyph: View {

    var body: some View {
        Image(systemName: "minus.circle")
            .resizable()
            .scaledToFit()
            .frame(width: MovarMetrics.icon, height: MovarMetrics.icon)
            .foregroundColor(MovarPalette.secondaryLabel)
    }
}
#endif
