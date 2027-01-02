//
//  LanguagePriorityView.swift
//  Shared (App)
//
//  The language-priority screen: «Ваш порядок» + the languages still addable.
//  Pushed from the Settings tab. The Mac has its own `MacLanguagePriorityPane`.
//

#if os(iOS)
import SwiftUI

/// Ordered language preference, modelled on Settings ▸ General ▸ Language &
/// Region: numbered rows with a remove control and a drag handle, then an «Додати»
/// list.
///
/// iOS holds the list in edit mode permanently: that is what draws the drag
/// handles and enables `onMove`, and the red minus is the row's own
/// (`MovarRow.reorder`), so there is no system `onDelete` control to double it.
struct LanguagePriorityView: View {

    @ObservedObject var store: SettingsStore

    private var priority: [String] { store.settings.priority }

    var body: some View {
        List {
            orderSection
            addSection
        }
        .movarListStyle()
        .environment(\.editMode, .constant(.active))
        .movarColumnMeasure()
        .movarPushedTitle(HostStrings.priorityTitle)
    }

    // MARK: - Ваш порядок

    private var orderSection: some View {
        MovarSection(HostStrings.settingsPriorityHeader, footer: HostStrings.settingsPriorityFooter) {
            ForEach(Array(priority.enumerated()), id: \.element) { index, code in
                MovarRow.reorder(
                    index: index + 1,
                    HostSettings.displayName(code),
                    onRemove: priority.count > 1 ? { store.removeLanguage(code) } : nil,
                    onMoveUp: index > 0 ? { store.moveLanguage(from: index, to: index - 1) } : nil,
                    onMoveDown: index < priority.count - 1
                        ? { store.moveLanguage(from: index, to: index + 1) } : nil
                )
                .contextMenu { contextActions(for: code, at: index) }
            }
            .onMove { offsets, destination in
                store.update { $0.priority.move(fromOffsets: offsets, toOffset: destination) }
            }
        }
    }

    /// The keyboard/VoiceOver reorder path. The verb stands alone: the menu is already scoped to its row.
    @ViewBuilder
    private func contextActions(for code: String, at index: Int) -> some View {
        Button(HostStrings.settingsMoveUp) { store.moveLanguage(from: index, to: index - 1) }
            .disabled(index == 0)
        Button(HostStrings.settingsMoveDown) { store.moveLanguage(from: index, to: index + 1) }
            .disabled(index >= priority.count - 1)
        Button(HostStrings.settingsRemove) { store.removeLanguage(code) }
            .disabled(priority.count <= 1)
    }

    // MARK: - Додати

    @ViewBuilder
    private var addSection: some View {
        let addable = store.settings.addableLanguages
        if !addable.isEmpty {
            MovarSection(
                HostStrings.settingsPriorityAddHeader, footer: HostStrings.settingsPriorityAddFooter
            ) {
                ForEach(addable, id: \.self) { code in
                    MovarRow.add(HostSettings.displayName(code)) { store.addLanguage(code) }
                }
            }
        }
    }
}
#endif
