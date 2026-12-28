//
//  MacAuditReportPane.swift
//  Shared (App)
//
//  A finished run's report, the one wide pane.
//  See docs/design/host-app/mac/anatomy.md.
//

#if os(macOS)
import SwiftUI

/// The pane for one finished run.
struct MacAuditReportPane: View {

    let run: AuditRun
    @ObservedObject var model: AuditModel

    var body: some View {
        // The filter, the open rows and a failed export belong to one run;
        // another run selected in the sidebar starts clean.
        MacAuditReport(run: run, model: model).id(run.id)
    }
}

/// The report as the Mac arranges it: how the site answered beside what was
/// found, then every rule. Every word and grouping comes from
/// `AuditReportPresentation`.
private struct MacAuditReport: View {

    let run: AuditRun
    @ObservedObject var model: AuditModel

    @State private var filter: RuleVerdict?
    @State private var exportState: ExportState = .idle

    private enum ExportState: Equatable {
        case idle
        case busy
        case failed
    }

    private var presentation: AuditReportPresentation {
        AuditReportPresentation(run: run, catalogue: model.catalogue)
    }

    var body: some View {
        ScrollViewReader { scroller in
            MovarPane(
                title: presentation.host, status: status,
                problem: exportState == .failed ? HostStrings.auditExportUnavailable : nil,
                isWide: true
            ) {
                Button(HostStrings.auditAgain) { model.run(target: run.target) }
                    .movarButton(.compact)
                    .disabled(model.isRunning)
                Button(HostStrings.auditExport, action: exportReport)
                    .movarButton(.compact)
                    .disabled(exportState == .busy)
            } content: {
                MacReportColumns {
                    matrixGroup
                } trailing: {
                    findingGroups(scroller)
                    observationGroups
                }
                rulesGroup(scroller)
                movarUnhyphenated(HostStrings.auditEngine(presentation.engineLabel))
                    .font(MovarType.caption)
                    .foregroundColor(MovarPalette.secondaryLabel)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityLabel(Text(HostStrings.auditEngine(presentation.engineLabel)))
                    .padding(.horizontal, MovarMetrics.Space.md)
            }
        }
    }

    /// The headline leads, in one sentence with the coverage that qualifies it:
    /// "0 broken promises" must not be readable apart from what could not run.
    private var status: Text {
        let sentence =
            movarUnhyphenated(presentation.headline)
            .font(MovarType.bodyStrong)
            .foregroundColor(MovarPalette.label)
            + movarUnhyphenated(" · " + presentation.coverageSentence)
        guard presentation.notCheckedLabel != nil else { return sentence }
        return sentence + Text(verbatim: "\n")
            + movarUnhyphenated(HostStrings.auditNotCollectedNote)
    }

    /// Renders the artifact in the engine and hands it to the system to keep.
    private func exportReport() {
        exportState = .busy
        model.renderArtifact(for: run) { html in
            guard let html = html else {
                exportState = .failed
                return
            }
            HostActions.exportReport(
                filename: presentation.artifactFilename, html: html
            ) { outcome in
                // Cancelling is not an error; only a refusal to offer the sheet is.
                if case .unavailable = outcome {
                    exportState = .failed
                } else {
                    exportState = .idle
                }
            }
        }
    }

    // MARK: - How the site answered

    @ViewBuilder
    private var matrixGroup: some View {
        let legs = presentation.legs
        if let first = legs.first {
            MovarGroup(HostStrings.auditMatrixTitle, footer: HostStrings.auditMatrixIntro) {
                // The column names share the first leg's row, so no hairline
                // parts them from the table they name.
                VStack(alignment: .leading, spacing: 0) {
                    MacMatrixHeader()
                    MacMatrixRow(leg: first)
                }
                ForEach(legs.dropFirst()) { leg in
                    MacMatrixRow(leg: leg)
                }
                MovarLinkRow(HostStrings.auditMatrixOpenSite) {
                    HostActions.openAuditedSite(run.target)
                }
            }
        }
    }

    // MARK: - Findings

    @ViewBuilder
    private func findingGroups(_ scroller: ScrollViewProxy) -> some View {
        ForEach(presentation.findingSections, id: \.family) { section in
            MovarGroup(presentation.findingHeading(section)) {
                ForEach(section.groups, id: \.rule) { group in
                    MacFindingRow(group: group)
                        .id(AuditReportPresentation.anchor(for: group.rule))
                }
                passedMoreRow(for: section.family, scroller)
            }
        }
    }

    /// Passing rules live only in the all-rules list, so the row takes the
    /// reader there with its filter set to the passes.
    @ViewBuilder
    private func passedMoreRow(for family: String, _ scroller: ScrollViewProxy) -> some View {
        let passed = presentation.passedCount(in: family)
        if passed > 0 {
            MovarOpenRow(HostStrings.reportPassedMore(passed)) {
                filter = .pass
                withAnimation {
                    scroller.scrollTo(AuditReportPresentation.allRulesAnchor, anchor: .top)
                }
            }
        }
    }

    @ViewBuilder
    private var observationGroups: some View {
        let sections = presentation.observationSections
        ForEach(sections, id: \.family) { section in
            MovarGroup(
                presentation.sectionHeading(HostStrings.auditObservations, section),
                footer: section.id == sections.last?.id ? HostStrings.auditObservationsNote : nil
            ) {
                ForEach(section.groups, id: \.rule) { group in
                    MacFindingRow(group: group)
                        .id(AuditReportPresentation.anchor(for: group.rule))
                }
            }
        }
    }

    // MARK: - Every rule

    private func rulesGroup(_ scroller: ScrollViewProxy) -> some View {
        MovarGroup(HostStrings.auditAllRules) {
            MacFilterRow(presentation: presentation, filter: $filter)
            ForEach(presentation.visibleResults(matching: filter), id: \.rule) { result in
                MacRuleRow(
                    result: result,
                    anchor: presentation.anchor(for: result),
                    onJump: { anchor in
                        withAnimation { scroller.scrollTo(anchor, anchor: .top) }
                    })
            }
        }
        .id(AuditReportPresentation.allRulesAnchor)
    }
}

/// Two equal columns when the pane is wide enough, else one, leading first. Its
/// own view because the pane hands its width only to its content.
private struct MacReportColumns<Leading: View, Trailing: View>: View {
    @ViewBuilder let leading: () -> Leading
    @ViewBuilder let trailing: () -> Trailing

    @Environment(\.movarPaneColumnWidth) private var width

    var body: some View {
        if width >= MovarMetrics.reportTwoColumnMin {
            HStack(alignment: .top, spacing: MovarMetrics.Space.md) {
                column(leading)
                column(trailing)
            }
        } else {
            VStack(alignment: .leading, spacing: MovarMetrics.Space.md) {
                leading()
                trailing()
            }
        }
    }

    private func column<Content: View>(_ content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: MovarMetrics.Space.md) {
            content()
        }
        .frame(maxWidth: .infinity, alignment: .topLeading)
    }
}

// MARK: - The response matrix

/// Names the matrix's two columns. Hidden from VoiceOver, which would otherwise
/// read the names once, detached from the rows.
private struct MacMatrixHeader: View {
    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: MovarMetrics.Space.sm) {
            Text(HostStrings.auditMatrixColumnAsked)
                .frame(maxWidth: .infinity, alignment: .leading)
            Text(HostStrings.auditMatrixColumnGot)
                .frame(maxWidth: .infinity, alignment: .leading)
        }
        .font(MovarType.caption)
        .foregroundColor(MovarPalette.secondaryLabel)
        .padding(.horizontal, MovarMetrics.Space.md)
        .padding(.top, MovarMetrics.Space.xs)
        .accessibilityHidden(true)
    }
}

/// One request: what was asked for beside what came back.
private struct MacMatrixRow: View {
    let leg: MatrixLeg

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: MovarMetrics.Space.sm) {
            MacReportText(leg.askedLabel)
                .font(MovarType.body)
                .foregroundColor(MovarPalette.label)
                .frame(maxWidth: .infinity, alignment: .leading)
            MacReportText(leg.servedLabel)
                .font(leg.servedIsWrong ? MovarType.bodyStrong : MovarType.body)
                .foregroundColor(leg.servedIsWrong ? MovarPalette.danger : MovarPalette.label)
                .frame(maxWidth: .infinity, alignment: .leading)
        }
        .movarRow()
        .accessibilityElement(children: .combine)
    }
}

// MARK: - Findings and rules

/// One rule's findings: badge and title on a line, with its pages and citation
/// under them across the whole row, which the report's narrow column needs; the
/// rule's ID and each finding's own facts open in place.
private struct MacFindingRow: View {
    let group: AuditRuleGroup

    var body: some View {
        MovarExpandableRow {
            summary
        } detail: {
            detail
        }
    }

    private var summary: some View {
        VStack(alignment: .leading, spacing: MovarMetrics.Space.xxs) {
            HStack(spacing: MovarMetrics.Space.sm) {
                MovarVerdictBadge(
                    AuditVerdictStyle.badgeKind(for: group.verdict),
                    text: HostStrings.macFindingBadge(group.verdict))
                MacReportText(group.title)
                    .font(MovarType.body)
                    .foregroundColor(MovarPalette.label)
            }
            Group {
                if group.hasSeveralPages {
                    MacReportText(HostStrings.auditPageCount(group.subjects.count))
                }
                // An unscored title is a question, so its answer stays visible.
                if group.verdict.isObserved {
                    let all = group.measurements
                    ForEach(all.prefix(auditDrawnPerRule), id: \.self) { measurement in
                        MacReportText(movarClipped(measurement))
                    }
                    MacMoreLine(total: all.count)
                }
                if group.showSubjects {
                    let all = group.subjects
                    ForEach(all.prefix(auditDrawnPerRule), id: \.self) { subject in
                        Text(movarClipped(subject)).lineLimit(2)
                    }
                    MacMoreLine(total: all.count)
                }
                if let citation = group.citation {
                    MacReportText(citation.label)
                }
            }
            .font(MovarType.caption)
            .foregroundColor(MovarPalette.secondaryLabel)
        }
    }

    private var detail: some View {
        VStack(alignment: .leading, spacing: MovarMetrics.Space.sm) {
            MacDetailRow(label: HostStrings.auditDetailRule, value: group.rule, isCode: true)
            let severalPages = group.hasSeveralPages
            ForEach(Array(group.findings.prefix(auditDrawnPerRule).enumerated()), id: \.offset) {
                _, finding in
                if severalPages, let subject = finding.subject.display {
                    MacDetailRow(
                        label: HostStrings.auditDetailPage, value: movarClipped(subject),
                        isCode: true)
                }
                MacDetailRow(
                    label: HostStrings.auditDetailFinding, value: movarClipped(finding.summary))
                MacDetailRow(label: HostStrings.auditDetailBasis, value: finding.basisLabel)
                if let denominator = finding.denominatorLabel {
                    MacDetailRow(label: HostStrings.auditDetailDenominator, value: denominator)
                }
            }
            MacMoreLine(total: group.findings.count)
                .font(MovarType.caption)
                .foregroundColor(MovarPalette.secondaryLabel)
        }
    }
}

/// One catalogue entry and what happened to it. Every row opens, the passes
/// included, so a quiet row never reads as holding nothing.
private struct MacRuleRow: View {
    let result: RuleResult
    /// The row this rule's findings are in, when it has one.
    let anchor: String?
    let onJump: (String) -> Void

    var body: some View {
        MovarExpandableRow {
            HStack(spacing: MovarMetrics.Space.sm) {
                badge
                MacReportText(result.displayTitle)
                    .font(MovarType.body)
                    .foregroundColor(MovarPalette.label)
            }
        } detail: {
            detail
        }
    }

    private var badge: MovarVerdictBadge {
        result.findings.isEmpty
            ? MovarVerdictBadge(result.verdict)
            : MovarVerdictBadge(
                AuditVerdictStyle.badgeKind(for: result.verdict),
                text: HostStrings.auditFindingCount(result.findingCount))
    }

    private var detail: some View {
        VStack(alignment: .leading, spacing: MovarMetrics.Space.sm) {
            if let why = result.whyLine {
                MacReportText(why)
                    .font(MovarType.body)
                    .foregroundColor(MovarPalette.label)
            }
            // A rule with no row of its own above keeps its sentences here.
            if anchor == nil {
                ForEach(
                    Array(result.findings.prefix(auditDrawnPerRule).enumerated()), id: \.offset
                ) { _, finding in
                    MacDetailRow(
                        label: HostStrings.auditDetailFinding,
                        value: movarClipped(finding.summary))
                }
                MacMoreLine(total: result.findings.count)
                    .font(MovarType.caption)
                    .foregroundColor(MovarPalette.secondaryLabel)
            }
            MacDetailRow(
                label: HostStrings.auditDetailBasis,
                value: HostStrings.auditGrounding(result.grounding))
            MacDetailRow(label: HostStrings.auditDetailRule, value: result.rule, isCode: true)
            if let anchor = anchor {
                Button(HostStrings.auditGoToFindings) { onJump(anchor) }
                    .movarButton(.compact)
            }
        }
    }
}

/// Says which verdicts the rule list shows, and changes it.
private struct MacFilterRow: View {
    let presentation: AuditReportPresentation
    @Binding var filter: RuleVerdict?

    var body: some View {
        MovarLineRow(HostStrings.auditFilterLabel) {
            Menu(presentation.filterLabel(for: filter)) {
                // An inline picker is what gives menu items the system's checkmark.
                Picker(HostStrings.auditFilterLabel, selection: $filter) {
                    Text(presentation.filterLabel(for: nil)).tag(RuleVerdict?.none)
                    ForEach(presentation.filterVerdicts, id: \.self) { verdict in
                        Text(presentation.filterLabel(for: verdict)).tag(RuleVerdict?.some(verdict))
                    }
                }
                .pickerStyle(.inline)
                .labelsHidden()
            }
            .movarButton(.compact)
            .fixedSize()
        }
    }
}

// MARK: - Shared pieces

/// A wrapping string that is never hyphenated, read back without the joiners.
private struct MacReportText: View {
    private let string: String

    init(_ string: String) {
        self.string = string
    }

    var body: some View {
        movarUnhyphenated(string)
            .fixedSize(horizontal: false, vertical: true)
            .accessibilityLabel(Text(string))
    }
}

/// One labelled fact inside an open row. Stacked, because the values are
/// sentences and URLs.
private struct MacDetailRow: View {
    let label: String
    let value: String
    /// Rule IDs and URLs are literal strings rather than prose.
    var isCode = false

    var body: some View {
        VStack(alignment: .leading, spacing: MovarMetrics.Space.xxs) {
            Text(label)
                .font(MovarType.caption)
                .foregroundColor(MovarPalette.secondaryLabel)
            Group {
                if isCode {
                    Text(value).font(MovarType.mono)
                } else {
                    MacReportText(value).font(MovarType.body)
                }
            }
            .foregroundColor(MovarPalette.label)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
    }
}

/// The line that stands for what was not drawn, if anything was not.
private struct MacMoreLine: View {
    let total: Int

    var body: some View {
        if let more = auditMoreText(total: total) {
            Text(more)
        }
    }
}
#endif
