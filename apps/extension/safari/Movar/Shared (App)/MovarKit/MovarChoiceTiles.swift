//
//  MovarChoiceTiles.swift
//  Shared (App) / MovarKit
//
//  A choice made by picture. See docs/design/host-app/mac/anatomy.md §5.10.
//

#if os(macOS)
import AppKit
import SwiftUI

/// The schematic a tile draws: what a page looks like after the choice.
enum MovarChoicePicture {
    /// The hidden card keeps its place behind a curtain.
    case curtain
    /// The hidden card is gone and its neighbours close up.
    case closedUp
}

/// One tile: the value it chooses, its words and its picture.
struct MovarChoiceOption<ID: Hashable>: Identifiable {
    let id: ID
    let label: String
    let description: String
    let picture: MovarChoicePicture
}

/// Options as pictures in a row, a native radio under each. It is one group
/// row: the caller supplies the box.
struct MovarChoiceTiles<ID: Hashable>: View {
    private let legend: String
    private let options: [MovarChoiceOption<ID>]
    @Binding private var selection: ID

    init(legend: String, options: [MovarChoiceOption<ID>], selection: Binding<ID>) {
        self.legend = legend
        self.options = options
        _selection = selection
    }

    var body: some View {
        HStack(alignment: .top, spacing: MovarMetrics.Space.md) {
            ForEach(options) { option in
                tile(option)
            }
        }
        .padding(MovarMetrics.Space.md)
        .focusable()
        .onMoveCommand(perform: move)
        .modifier(MovarNoGroupFocusRing())
        .accessibilityElement(children: .contain)
        .accessibilityLabel(Text(legend))
    }

    private func tile(_ option: MovarChoiceOption<ID>) -> some View {
        let isChosen = option.id == selection
        return VStack(spacing: 0) {
            MovarChoiceSchematic(picture: option.picture, isChosen: isChosen)
                .contentShape(Rectangle())
                .onTapGesture { selection = option.id }
                .accessibilityHidden(true)
            MovarRadio(title: option.label, hint: option.description, isOn: isChosen) {
                selection = option.id
            }
            .fixedSize()
            // `space-sm` from the picture, part of which the ring's inset already is.
            .padding(.top, MovarMetrics.Space.sm - MovarChoiceSchematic.ringInset)
            // The radio already speaks the description as its hint.
            movarUnhyphenated(option.description)
                .font(MovarType.caption)
                .foregroundColor(MovarPalette.secondaryLabel)
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
                .padding(.top, MovarMetrics.Space.xxs)
                .accessibilityHidden(true)
        }
        .frame(maxWidth: .infinity)
    }

    /// Left and Right step through the options and stop at the ends.
    private func move(_ direction: MoveCommandDirection) {
        let step: Int
        switch direction {
        case .left: step = -1
        case .right: step = 1
        default: return
        }
        guard let index = options.firstIndex(where: { $0.id == selection }),
            options.indices.contains(index + step)
        else { return }
        selection = options[index + step].id
    }
}

/// The chosen tile is the indicator, so the group that takes the arrow keys
/// draws no ring of its own. Before macOS 14 it takes focus only under Full
/// Keyboard Access, where the ring is wanted.
private struct MovarNoGroupFocusRing: ViewModifier {

    @ViewBuilder
    func body(content: Content) -> some View {
        if #available(macOS 14.0, *) {
            content.focusEffectDisabled()
        } else {
            content
        }
    }
}

/// The system's radio button, which SwiftUI offers only inside a `Picker` that
/// cannot place a picture above each choice.
struct MovarRadio: NSViewRepresentable {
    let title: String
    let hint: String
    let isOn: Bool
    let action: () -> Void

    /// Receives AppKit's target-action and forwards it to the latest closure.
    final class Coordinator: NSObject {
        var action: () -> Void

        init(action: @escaping () -> Void) {
            self.action = action
        }

        @objc func click() {
            action()
        }
    }

    func makeCoordinator() -> Coordinator {
        Coordinator(action: action)
    }

    func makeNSView(context: Context) -> NSButton {
        let button = NSButton(frame: .zero)
        button.setButtonType(.radio)
        button.font = .preferredFont(forTextStyle: .body)
        button.target = context.coordinator
        button.action = #selector(Coordinator.click)
        return button
    }

    func updateNSView(_ button: NSButton, context: Context) {
        context.coordinator.action = action
        button.title = title
        button.state = isOn ? .on : .off
        button.setAccessibilityHelp(hint)
    }
}

/// A tile's picture: bars standing for a page's cards, ringed when chosen.
private struct MovarChoiceSchematic: View {
    let picture: MovarChoicePicture
    let isChosen: Bool

    private static let widthToHeight: CGFloat = 3
    private static let barHeight = MovarMetrics.Space.sm + barSpacing
    private static let barSpacing = MovarMetrics.Space.xxs / 2
    private static let barRadius = MovarMetrics.Space.xxs
    /// The ring and the gap inside it, kept on every tile so nothing moves.
    static let ringInset = MovarMetrics.ring * 2
    /// The curtain picture's count. Every tile is measured by it, so two tiles
    /// stay the same height.
    private static let tallestBarCount: CGFloat = 4
    private static let minHeight =
        tallestBarCount * barHeight + (tallestBarCount - 1) * barSpacing
        + 2 * MovarMetrics.Space.xs

    var body: some View {
        // The taller of the two sizes the picture: in a narrow column its ratio
        // alone would make it shorter than its bars.
        ZStack {
            Color.clear.aspectRatio(Self.widthToHeight, contentMode: .fit)
            Color.clear.frame(height: Self.minHeight)
        }
        .background(
            RoundedRectangle(cornerRadius: MovarMetrics.Radius.row)
                .fill(MovarPalette.background))
        .overlay(outline(radius: MovarMetrics.Radius.row))
        .overlay(bars.padding(.horizontal, MovarMetrics.Space.xxl))
        .padding(Self.ringInset)
        .overlay(
            RoundedRectangle(cornerRadius: MovarMetrics.Radius.row + Self.ringInset)
                .strokeBorder(
                    isChosen ? MovarPalette.brandFill : Color.clear,
                    lineWidth: MovarMetrics.ring)
        )
    }

    private var bars: some View {
        VStack(spacing: Self.barSpacing) {
            switch picture {
            case .curtain:
                bar()
                bar(fill: MovarPalette.selection)
                    .overlay(
                        Capsule()
                            .fill(MovarPalette.secondaryLabel)
                            .frame(
                                width: MovarMetrics.Space.xl,
                                height: MovarMetrics.Space.xxs))
                bar()
                bar()
            case .closedUp:
                bar()
                bar()
                bar()
            }
        }
    }

    private func bar(fill: Color = MovarPalette.row) -> some View {
        RoundedRectangle(cornerRadius: Self.barRadius)
            .fill(fill)
            .overlay(outline(radius: Self.barRadius))
            .frame(height: Self.barHeight)
    }

    private func outline(radius: CGFloat) -> some View {
        RoundedRectangle(cornerRadius: radius)
            .strokeBorder(MovarPalette.separator, lineWidth: MovarMetrics.stroke)
    }
}
#endif
