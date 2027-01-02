//
//  HomeTabs.swift
//  Shared (App)
//
//  The iOS root: a bottom bar with two tabs, Аудит and Налаштування.
//

#if os(iOS)
import SwiftUI

/// The tabs, in bar order. The first one is where the app opens.
enum HomeTab: CaseIterable, Hashable {
    case audit
    case settings

    var title: String {
        switch self {
        case .audit: return HostStrings.tabAudit
        case .settings: return HostStrings.tabSettings
        }
    }

    var symbol: String {
        switch self {
        // A document under inspection: the tab produces a report, and a bare
        // magnifying glass says "search".
        case .audit: return "doc.text.magnifyingglass"
        case .settings: return "gearshape"
        }
    }
}

/// The bottom bar. The owner's requirement (2026-12-31): the iPhone app always
/// has one. `NavigationTests.swift` fails when it, or a screen behind it, is gone.
struct HomeTabs: View {

    @ObservedObject var host: HostStateModel
    @ObservedObject var audit: AuditModel
    @ObservedObject var store: SettingsStore

    @State private var selection: HomeTab = .audit

    var body: some View {
        TabView(selection: $selection) {
            AuditTab(host: host, audit: audit)
                .tabItem { Label(HomeTab.audit.title, systemImage: HomeTab.audit.symbol) }
                .tag(HomeTab.audit)
            SettingsTab(host: host, store: store)
                .tabItem { Label(HomeTab.settings.title, systemImage: HomeTab.settings.symbol) }
                .tag(HomeTab.settings)
        }
    }
}

/// Setup card (until confirmed) → the audit field and this session's audits.
///
/// The setup card is here, on the tab the app opens on, because it is the one
/// thing a new user must do; on the Settings tab nobody found it.
private struct AuditTab: View {

    @ObservedObject var host: HostStateModel
    @ObservedObject var audit: AuditModel

    /// One-way. The `about.` prefix is deliberate: existing installs already
    /// carry the value under it.
    @AppStorage("about.setupCardDismissed") private var setupCardDismissed = false

    var body: some View {
        List {
            setupSection
            AuditHomeSection(model: audit)
            MovarSection {
                NavigationLink(destination: AuditAboutView()) {
                    MovarRow.nav(HostStrings.auditAboutTitle)
                }
                .accessibilityIdentifier("audit.about")
            }
        }
        .movarListStyle()
        .movarColumnMeasure()
        .movarNavigationContainer(HostStrings.tabAudit)
        // Once, outside the list: a sheet inside a list row is unreliable on
        // iOS 15.
        .auditConfirmSheet(audit)
    }

    @ViewBuilder
    private var setupSection: some View {
        if !setupCardDismissed, let banner = host.banner {
            MovarSection {
                MovarStatusCard(
                    banner: banner,
                    onConfirm: { setupCardDismissed = true })
            }
        }
    }
}

/// Мови → Більше. Every row pushes one screen.
private struct SettingsTab: View {

    @ObservedObject var host: HostStateModel
    @ObservedObject var store: SettingsStore

    var body: some View {
        List {
            languagesSection
            moreSection
        }
        .movarListStyle()
        .movarColumnMeasure()
        .movarNavigationContainer(HostStrings.tabSettings)
    }

    private var languagesSection: some View {
        MovarSection(HostStrings.homeLanguagesHeader) {
            NavigationLink(destination: LanguagePriorityView(store: store)) {
                MovarRow.nav(
                    HostStrings.priorityTitle, value: SettingsSummary.priority(store.settings))
            }
            .accessibilityIdentifier("settings.priority")
            NavigationLink(destination: SkippedSitesView(store: store)) {
                MovarRow.nav(
                    HostStrings.settingsSkippedSitesTitle,
                    value: SettingsSummary.skippedSites(store.settings))
            }
            .accessibilityIdentifier("settings.skippedSites")
            NavigationLink(destination: HideContentView(store: store)) {
                MovarRow.nav(
                    HostStrings.settingsHideContentTitle,
                    value: SettingsSummary.hideContent(store.settings))
            }
            .accessibilityIdentifier("settings.hideContent")
        }
    }

    private var moreSection: some View {
        MovarSection(HostStrings.homeMoreHeader) {
            // Always here, also while the setup card shows: the card is on the
            // other tab.
            NavigationLink(destination: SafariHelpView(host: host)) {
                MovarRow.nav(
                    HostStrings.settingsSafariHelpTitle, value: HostStrings.homeSafariHelpValue)
            }
            .accessibilityIdentifier("settings.safariHelp")
            NavigationLink(destination: AboutView(host: host)) {
                MovarRow.nav(HostStrings.settingsAbout)
            }
            .accessibilityIdentifier("settings.about")
        }
    }
}
#endif
