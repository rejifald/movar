//
//  MacHideContentPane.swift
//  Shared (App)
//
//  «Ховати вміст»: the switch, and what happens to hidden content.
//  See docs/design/host-app/mac/anatomy.md.
//

#if os(macOS)
import SwiftUI

/// The Mac's hide-content pane: whether Movar hides blocked-language content,
/// and, while it does, what happens to it.
struct MacHideContentPane: View {

    @ObservedObject var store: SettingsStore

    var body: some View {
        MovarPane(title: HostStrings.settingsHideContentTitle, status: status) {
            MovarGroup {
                MovarSwitchRow(
                    HostStrings.contentToggleLabel,
                    description: HostStrings.settingsHideFooter,
                    isOn: isHiding
                )
            }
            // Absent, not disabled, while hiding is off. The stored mode is left
            // alone, so turning hiding back on restores the last choice.
            if store.settings.contentModification {
                MovarGroup(HostStrings.concealModeLegend) {
                    MovarChoiceTiles(
                        legend: HostStrings.concealModeLegend,
                        options: ConcealMode.allCases.map(option),
                        selection: concealMode
                    )
                }
            }
        }
    }

    private var status: String {
        store.settings.contentModification
            ? HostStrings.macHideStatus(store.settings.concealMode) : HostStrings.macHideStatusOff
    }

    private func option(_ mode: ConcealMode) -> MovarChoiceOption<ConcealMode> {
        let picture: MovarChoicePicture
        switch mode {
        case .curtain: picture = .curtain
        case .hide: picture = .closedUp
        }
        return MovarChoiceOption(
            id: mode,
            label: HostStrings.concealModeLabel(mode),
            description: HostStrings.concealModeDescription(mode),
            picture: picture
        )
    }

    private var isHiding: Binding<Bool> {
        Binding(
            get: { store.settings.contentModification },
            set: { next in store.update { $0.contentModification = next } }
        )
    }

    private var concealMode: Binding<ConcealMode> {
        Binding(
            get: { store.settings.concealMode },
            set: { next in store.update { $0.concealMode = next } }
        )
    }
}
#endif
