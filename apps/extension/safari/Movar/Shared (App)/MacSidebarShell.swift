//
//  MacSidebarShell.swift
//  Shared (App)
//
//  The macOS root: a floating sidebar beside the pane for the selected
//  destination. See docs/design/host-app/mac/anatomy.md §5.2.
//

#if os(macOS)
import Combine
import SwiftUI

/// Accessibility identifiers of the sidebar rows (UI tests drive these).
enum MovarSidebarID {
    static let status = "sidebar.status"
    static let newAudit = "sidebar.newAudit"
    static let priority = "sidebar.priority"
    static let skippedSites = "sidebar.skippedSites"
    static let hideContent = "sidebar.hideContent"
    static let about = "sidebar.about"
}

/// One selection for the whole sidebar: `AuditModel.openedRunID`.
///
/// Audit rows are tagged with run ids and `AuditModel.newAuditTag`; every other
/// row is tagged with one of these strings and writes the SAME `String?`, so the
/// sidebar has a single highlight and a finished run can take the selection.
private enum SidebarTag {
    static let status = "status"
    static let priority = "languages.priority"
    static let skippedSites = "languages.skippedSites"
    static let hideContent = "languages.hideContent"
    static let about = "more.about"
}

/// The window's content: the sidebar panel, then the pane for the selection, on
/// one ground that runs under the transparent title bar.
///
/// Drawn by the app rather than a system split view, so that every macOS from
/// the floor up shows the same neutral sidebar.
struct MacSidebarShell: View {

    @ObservedObject var host: HostStateModel
    @ObservedObject var audit: AuditModel
    @ObservedObject var store: SettingsStore

    private var isEnabled: Bool? { host.state?.isExtensionEnabled }

    var body: some View {
        HStack(spacing: 0) {
            MovarSidebar(host: host, audit: audit)
                .padding([.top, .leading, .bottom], MovarMetrics.Space.xs)
            ZStack(alignment: .topLeading) {
                if let selection = audit.openedRunID {
                    pane(for: selection)
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            // A new destination starts scrolled to its top.
            .id(audit.openedRunID)
        }
        .background(MovarPalette.background)
        .ignoresSafeArea()
        .auditConfirmSheet(audit)
        .onAppear { selectDefault() }
        // The state arrives after launch (`SFSafariExtensionManager` answers
        // asynchronously): a disabled extension takes the selection unless the
        // reader has already started something.
        .onReceive(host.$state) { state in
            guard state?.isExtensionEnabled == false else { return }
            let untouched = audit.runs.isEmpty && audit.pendingRun == nil && audit.url.isEmpty
            if audit.openedRunID == nil || (audit.openedRunID == AuditModel.newAuditTag && untouched) {
                audit.openedRunID = SidebarTag.status
            }
        }
    }

    private func selectDefault() {
        guard audit.openedRunID == nil else { return }
        audit.openedRunID = isEnabled == false ? SidebarTag.status : AuditModel.newAuditTag
    }

    /// The pane for one sidebar tag; any tag that is not a fixed row is a run id.
    @ViewBuilder
    private func pane(for selection: String) -> some View {
        switch selection {
        case SidebarTag.status:
            MacStatusPane(host: host)
        case AuditModel.newAuditTag:
            MacAuditComposerPane(model: audit)
        case SidebarTag.priority:
            MacLanguagePriorityPane(store: store)
        case SidebarTag.skippedSites:
            MacSkippedSitesPane(store: store)
        case SidebarTag.hideContent:
            MacHideContentPane(store: store)
        case SidebarTag.about:
            MacAboutPane()
        default:
            AuditOpenedDestination(model: audit, runID: selection)
        }
    }
}

/// The floating panel: the app and its state, then every destination.
private struct MovarSidebar: View {

    @ObservedObject var host: HostStateModel
    @ObservedObject var audit: AuditModel

    /// `nil` (not answered yet) reads as off: only a confirmed «on» says so.
    private var isOn: Bool { host.state?.isExtensionEnabled == true }

    var body: some View {
        VStack(spacing: 0) {
            // The traffic lights sit here.
            Color.clear.frame(height: MovarMetrics.sidebarTopInset)
            ScrollView(.vertical) {
                rows
                    .padding([.horizontal, .bottom], MovarMetrics.Space.xs)
            }
            .focusable()
            .onMoveCommand(perform: move)
            .modifier(SidebarNoFocusRing())
        }
        .frame(width: MovarMetrics.sidebarWidth)
        .frame(maxHeight: .infinity)
        .modifier(SidebarSurface())
    }

    private var rows: some View {
        VStack(alignment: .leading, spacing: 0) {
            appRow

            header(HostStrings.auditHomeSidebarHeader)
            row(
                AuditModel.newAuditTag, id: MovarSidebarID.newAudit,
                glyph: "plus.circle", title: HostStrings.auditHomeNewAudit)
            ForEach(audit.historyItems) { item in
                reportRow(item)
            }

            header(HostStrings.homeLanguagesHeader)
            row(
                SidebarTag.priority, id: MovarSidebarID.priority,
                glyph: "list.number", title: HostStrings.priorityTitle)
            row(
                SidebarTag.skippedSites, id: MovarSidebarID.skippedSites,
                glyph: "forward.end", title: HostStrings.settingsSkippedSitesTitle)
            row(
                SidebarTag.hideContent, id: MovarSidebarID.hideContent,
                glyph: "eye.slash", title: HostStrings.settingsHideContentTitle)

            header(HostStrings.homeMoreHeader)
            row(
                SidebarTag.about, id: MovarSidebarID.about,
                glyph: "info.circle", title: HostStrings.settingsAbout)
        }
    }

    // MARK: Rows

    private var appRow: some View {
        let state = HostStrings.macSidebarState(isEnabled: isOn)
        return selectable(SidebarTag.status) { _ in
            HStack(spacing: MovarMetrics.Space.sm) {
                // The app's own icon, tile and all, as the Dock shows it:
                // `LargeIcon` is the bare kestrel head for the iPhone masthead.
                Image(nsImage: NSApplication.shared.applicationIconImage)
                    .resizable()
                    .scaledToFit()
                    .frame(width: MovarMetrics.appIcon, height: MovarMetrics.appIcon)
                VStack(alignment: .leading, spacing: 0) {
                    Text(HostStrings.macAppName)
                        .font(MovarType.bodyStrong)
                        .foregroundColor(MovarPalette.label)
                    Text(state)
                        .font(MovarType.caption)
                        .foregroundColor(isOn ? MovarPalette.secondaryLabel : MovarPalette.warning)
                }
                .lineLimit(1)
                Spacer(minLength: 0)
                if !isOn {
                    glyphImage("exclamationmark.triangle", color: MovarPalette.warning)
                }
            }
            .padding(MovarMetrics.Space.xs)
        }
        .accessibilityLabel(Text("\(HostStrings.macAppName), \(state)"))
        .accessibilityIdentifier(MovarSidebarID.status)
    }

    private func header(_ title: String) -> some View {
        Text(title)
            .font(MovarType.captionStrong)
            .foregroundColor(MovarPalette.secondaryLabel)
            .padding(.horizontal, MovarMetrics.Space.xs)
            .padding(.top, MovarMetrics.Space.md)
            .padding(.bottom, MovarMetrics.Space.xxs)
            .accessibilityAddTraits(.isHeader)
    }

    private func row(_ tag: String, id: String, glyph: String, title: String) -> some View {
        selectable(tag) { isSelected in
            line(glyph: glyph, title: title, isSelected: isSelected) { EmptyView() }
        }
        .accessibilityLabel(Text(title))
        .accessibilityIdentifier(id)
    }

    /// A run's row: its host, then the broken-promise count, or a spinner while
    /// it is in flight. Only a finished run can be removed.
    private func reportRow(_ item: AuditHistoryItem) -> some View {
        let site = AuditModel.hostOf(item.target)
        let count = item.run?.outcome.report.brokenPromises
        return selectable(item.id) { isSelected in
            line(glyph: "globe", title: site, isSelected: isSelected) {
                if let count = count {
                    Text("\(count)")
                        .font(MovarType.caption.monospacedDigit())
                        .foregroundColor(MovarPalette.secondaryLabel)
                } else {
                    ProgressView().controlSize(.small)
                }
            }
        }
        .contextMenu {
            if item.run != nil {
                Button(HostStrings.settingsRemove) { audit.remove(id: item.id) }
            }
        }
        .accessibilityLabel(Text("\(site), \(spokenResult(count))"))
    }

    private func spokenResult(_ count: Int?) -> String {
        guard let count = count else { return HostStrings.auditRunning }
        return count > 0
            ? HostStrings.auditHomeViolations(count)
            : HostStrings.auditHomeNoViolations
    }

    /// The one-line form every row but the app's has.
    private func line<Trailing: View>(
        glyph: String, title: String, isSelected: Bool, @ViewBuilder trailing: () -> Trailing
    ) -> some View {
        HStack(spacing: MovarMetrics.Space.xs) {
            glyphImage(glyph, color: isSelected ? MovarPalette.label : MovarPalette.secondaryLabel)
            Text(title)
                .font(isSelected ? MovarType.bodyStrong : MovarType.body)
                .foregroundColor(MovarPalette.label)
                .lineLimit(1)
                .truncationMode(.middle)
            Spacer(minLength: 0)
            trailing()
        }
        .padding(.horizontal, MovarMetrics.Space.xs)
        .frame(height: MovarMetrics.Control.regular)
    }

    private func glyphImage(_ name: String, color: Color) -> some View {
        Image(systemName: name)
            .font(MovarType.body)
            .foregroundColor(color)
            .frame(width: MovarMetrics.icon, height: MovarMetrics.icon)
            .accessibilityHidden(true)
    }

    /// The button behind every row: the whole row selects `tag`, and the
    /// selected one carries the neutral fill. No accent colour in the sidebar.
    private func selectable<Label: View>(
        _ tag: String, @ViewBuilder label: (Bool) -> Label
    ) -> some View {
        let isSelected = audit.openedRunID == tag
        return Button {
            audit.openedRunID = tag
        } label: {
            label(isSelected)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(
                    RoundedRectangle(cornerRadius: MovarMetrics.Radius.row, style: .continuous)
                        .fill(isSelected ? MovarPalette.sidebarSelection : Color.clear)
                )
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(isSelected ? .isSelected : [])
    }

    // MARK: Keyboard

    /// Every row's tag, top to bottom.
    private var tags: [String] {
        [SidebarTag.status, AuditModel.newAuditTag]
            + audit.historyItems.map(\.id)
            + [SidebarTag.priority, SidebarTag.skippedSites, SidebarTag.hideContent, SidebarTag.about]
    }

    private func move(_ direction: MoveCommandDirection) {
        let step: Int
        switch direction {
        case .up: step = -1
        case .down: step = 1
        default: return
        }
        let order = tags
        guard let selection = audit.openedRunID, let index = order.firstIndex(of: selection),
            order.indices.contains(index + step)
        else { return }
        audit.openedRunID = order[index + step]
    }
}

// MARK: - Focus

/// A source list draws no ring around itself: the selected row is the
/// indicator. Before macOS 14 the panel takes focus only under Full Keyboard
/// Access, where the ring is wanted.
private struct SidebarNoFocusRing: ViewModifier {

    @ViewBuilder
    func body(content: Content) -> some View {
        if #available(macOS 14.0, *) {
            // The setting reaches every row inside too, and under keyboard
            // navigation their rings are the only sign of where Tab is.
            content.focusEffectDisabled(!NSApp.isFullKeyboardAccessEnabled)
        } else {
            content
        }
    }
}

// MARK: - The panel's surface

/// The panel's material: the system's glass from macOS 26, a flat floating fill
/// before it.
private struct SidebarSurface: ViewModifier {

    @ViewBuilder
    func body(content: Content) -> some View {
        let shape = RoundedRectangle(cornerRadius: MovarMetrics.Radius.sidebar, style: .continuous)
        if #available(macOS 26.0, *) {
            content.clipShape(shape).modifier(SidebarGlass(shape: shape))
        } else {
            content.clipShape(shape).modifier(SidebarFill(shape: shape))
        }
    }
}

/// The glass panel. The app adds no fill, outline or shadow: the material
/// brings its own.
@available(macOS 26.0, *)
private struct SidebarGlass: ViewModifier {

    let shape: RoundedRectangle

    func body(content: Content) -> some View {
        content.glassEffect(.regular, in: shape)
    }
}

/// The panel on macOS 12 to 15: `sidebar` fill, hairline ring, soft shadow.
private struct SidebarFill: ViewModifier {

    let shape: RoundedRectangle

    func body(content: Content) -> some View {
        content
            .background(
                shape
                    .fill(MovarPalette.sidebar)
                    .shadow(
                        color: MovarPalette.sidebarShadow,
                        radius: MovarMetrics.sidebarShadowRadius,
                        y: MovarMetrics.sidebarShadowDrop)
            )
            .overlay(shape.strokeBorder(MovarPalette.sidebarOutline, lineWidth: MovarMetrics.stroke))
    }
}
#endif
