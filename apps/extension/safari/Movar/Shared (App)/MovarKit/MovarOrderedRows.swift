//
//  MovarOrderedRows.swift
//  Shared (App) / MovarKit
//
//  A list the reader puts in order. See docs/design/host-app/mac/anatomy.md §5.11.
//

#if os(macOS)
import SwiftUI
import UniformTypeIdentifiers

/// An entry of an ordered list, in it already or offered for adding.
struct MovarOrderedItem<ID: Hashable>: Identifiable {
    let id: ID
    let title: String
}

/// The rows of a list ordered by dragging, and the row that adds to it. Each
/// row is a separate top-level view so the enclosing group can rule between them.
struct MovarOrderedRows<ID: Hashable>: View {
    private let items: [MovarOrderedItem<ID>]
    private let addable: [MovarOrderedItem<ID>]
    private let addTitle: String
    private let onMove: (_ from: Int, _ to: Int) -> Void
    private let onRemove: (ID) -> Void
    private let onAdd: (ID) -> Void
    @State private var draggedID: ID?

    /// `onMove` moves `items[from]` so that it ends at index `to` of the new array.
    init(
        items: [MovarOrderedItem<ID>], addable: [MovarOrderedItem<ID>], addTitle: String,
        onMove: @escaping (_ from: Int, _ to: Int) -> Void,
        onRemove: @escaping (ID) -> Void, onAdd: @escaping (ID) -> Void
    ) {
        self.items = items
        self.addable = addable
        self.addTitle = addTitle
        self.onMove = onMove
        self.onRemove = onRemove
        self.onAdd = onAdd
    }

    var body: some View {
        Group {
            ForEach(items) { item in
                row(item)
            }
            if !addable.isEmpty {
                addRow
            }
        }
    }

    private func row(_ item: MovarOrderedItem<ID>) -> some View {
        let index = items.firstIndex { $0.id == item.id } ?? 0
        let position = index + 1
        let canMoveUp = index > 0
        let canMoveDown = position < items.count
        let canRemove = items.count > 1

        return HStack(spacing: MovarMetrics.Space.sm) {
            HStack(spacing: MovarMetrics.Space.sm) {
                glyph("line.3.horizontal")
                Text(String(position))
                    .font(MovarType.body.monospacedDigit())
                    .foregroundColor(MovarPalette.secondaryLabel)
                    // Never truncated: two digits may overhang by a fraction of a point.
                    .fixedSize()
                    .frame(width: MovarMetrics.Space.md)
                Text(item.title)
                    .font(MovarType.body)
                    .foregroundColor(MovarPalette.label)
                Spacer(minLength: 0)
            }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(Text("\(position), \(item.title)"))
            // An accessibility action cannot be disabled, so each one checks.
            .accessibilityAction(named: Text(HostStrings.settingsMoveUp)) {
                if canMoveUp { onMove(index, index - 1) }
            }
            .accessibilityAction(named: Text(HostStrings.settingsMoveDown)) {
                if canMoveDown { onMove(index, index + 1) }
            }
            .accessibilityAction(named: Text(HostStrings.settingsRemove)) {
                if canRemove { onRemove(item.id) }
            }

            Button {
                onRemove(item.id)
            } label: {
                glyph("minus.circle")
            }
            .buttonStyle(.plain)
            // The plain style itself draws a disabled button at `opacity-disabled`;
            // an opacity of our own would halve it a second time.
            .disabled(!canRemove)
            .accessibilityLabel(Text(HostStrings.movarKitRemove(item.title)))
        }
        .modifier(MovarOrderedRowBox())
        .contentShape(Rectangle())
        .onDrag {
            draggedID = item.id
            return NSItemProvider(object: item.title as NSString)
        }
        .onDrop(
            of: [UTType.text],
            delegate: MovarReorderDropDelegate(
                targetID: item.id, items: items, draggedID: $draggedID, onMove: onMove)
        )
        .contextMenu {
            Button(HostStrings.settingsMoveUp) { onMove(index, index - 1) }
                .disabled(!canMoveUp)
            Button(HostStrings.settingsMoveDown) { onMove(index, index + 1) }
                .disabled(!canMoveDown)
            Button(HostStrings.settingsRemove) { onRemove(item.id) }
                .disabled(!canRemove)
        }
    }

    private var addRow: some View {
        HStack(spacing: 0) {
            Spacer(minLength: 0)
            Menu {
                ForEach(addable) { item in
                    Button(item.title) { onAdd(item.id) }
                }
            } label: {
                // One `Text`, because a Mac menu button drops all but one view of its label.
                Text(addTitle) + Text(" ") + Text(Image(systemName: "chevron.up.chevron.down"))
            }
            .movarButton(.compact)
            .menuIndicator(.hidden)
            .fixedSize()
        }
        .modifier(MovarOrderedRowBox())
    }

    private func glyph(_ name: String) -> some View {
        Image(systemName: name)
            .resizable()
            .scaledToFit()
            .frame(width: MovarMetrics.icon, height: MovarMetrics.icon)
            .foregroundColor(MovarPalette.secondaryLabel)
    }
}

/// The insets and least height every row of the list shares.
private struct MovarOrderedRowBox: ViewModifier {
    func body(content: Content) -> some View {
        content
            .padding(.horizontal, MovarMetrics.Space.md)
            .padding(.vertical, MovarMetrics.Space.xs)
            .frame(maxWidth: .infinity, minHeight: MovarMetrics.rowMin)
    }
}

/// Reorders the list while a row is still being dragged, as it passes others.
private struct MovarReorderDropDelegate<ID: Hashable>: DropDelegate {
    let targetID: ID
    let items: [MovarOrderedItem<ID>]
    @Binding var draggedID: ID?
    let onMove: (_ from: Int, _ to: Int) -> Void

    /// Turns away a drag while no row of this list has been picked up.
    func validateDrop(info: DropInfo) -> Bool {
        draggedID != nil
    }

    /// A drag that ends outside the list tells nobody, so `draggedID` may be
    /// left over from it. It cannot be cleared on exit either, which also
    /// happens between two rows. So the move waits until the text being dragged
    /// proves to be that row's title; anything else drops the leftover.
    func dropEntered(info: DropInfo) {
        guard let id = draggedID,
            let from = items.firstIndex(where: { $0.id == id }),
            let provider = info.itemProviders(for: [UTType.text]).first
        else { return }
        let title = items[from].title
        let to = items.firstIndex { $0.id == targetID }
        let dragged = $draggedID
        let move = onMove
        _ = provider.loadObject(ofClass: NSString.self) { object, _ in
            guard let text = object as? String else { return }
            DispatchQueue.main.async {
                guard text == title else {
                    dragged.wrappedValue = nil
                    return
                }
                if let to = to, to != from { move(from, to) }
            }
        }
    }

    func dropUpdated(info: DropInfo) -> DropProposal? {
        DropProposal(operation: .move)
    }

    func performDrop(info: DropInfo) -> Bool {
        draggedID = nil
        return true
    }
}
#endif
