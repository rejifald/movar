//
//  MacLanguagePriorityPane.swift
//  Shared (App)
//
//  «Пріоритет мов»: the ordered list of languages Movar asks sites for.
//  See docs/design/host-app/mac/anatomy.md.
//

#if os(macOS)
import SwiftUI

/// The Mac's language-priority pane: the order Movar asks sites for, changed by
/// dragging, removing and adding.
struct MacLanguagePriorityPane: View {

    @ObservedObject var store: SettingsStore

    var body: some View {
        MovarPane(title: HostStrings.priorityTitle, status: HostStrings.settingsPriorityFooter) {
            MovarGroup(HostStrings.settingsPriorityHeader, footer: HostStrings.macPriorityFooter) {
                MovarOrderedRows(
                    items: items(store.settings.priority),
                    addable: items(store.settings.addableLanguages),
                    addTitle: HostStrings.priorityAddLabel,
                    onMove: { store.moveLanguage(from: $0, to: $1) },
                    onRemove: { store.removeLanguage($0) },
                    onAdd: { store.addLanguage($0) }
                )
            }
        }
    }

    private func items(_ codes: [String]) -> [MovarOrderedItem<String>] {
        codes.map { MovarOrderedItem(id: $0, title: HostSettings.languageName($0)) }
    }
}
#endif
