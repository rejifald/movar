//
//  AuditReportView.swift
//  Shared (App)
//
//  The language conformance report — its own screen, not a result panel.
//

import SwiftUI

#if os(iOS)
/// The report a Movar Audit produces, as a document.
///
/// A headline count, what could not be checked, how the site answered, the
/// findings, and the full rule list. Rendering it inline under the composer made
/// it read as the output of a form; it is the artifact the whole tool exists to
/// produce, and an advocate reads it top to bottom.
///
/// THIS VIEW DECIDES NOTHING. Every verdict, count and downgrade already
/// happened inside `evaluate()`, the same pure kernel the CLI runs — which is
/// what lets the site being named re-run the evidence and get this same page
/// back, and what makes it safe for a native renderer to exist at all.
///
/// Three structural decisions carry most of the readability, all three inherited
/// from the React report rather than re-litigated:
///
/// - **One card per rule, not per finding.** A rule reports once per page, so a
///   five-page site turns twelve problems into forty near-identical cards
///   distinguishable only by a URL. Grouping states the problem once and lists
///   the pages under it, which is how a reader would say it out loud: "this is
///   wrong, on these two pages".
/// - **Findings are sectioned by catalogue family.** The composer promises three
///   questions — what the site declares, what it actually serves, whether its
///   switcher works — and a flat list answers none of them. The families come
///   from the engine (`catalogue.describe`), so the document's spine is the
///   catalogue's rather than a second taxonomy invented here.
/// - **Coverage is always open.** This is the half of the report that says what
///   was NOT established, and burying it behind a disclosure made the headline
///   count look like the whole story — the exact failure mode "`not-collected` is
///   never a pass" exists to prevent.
///
/// WHAT THE PLATFORM GAVE FOR FREE. `DisclosureGroup` replaces `<details>` and
/// brings the rotation, the hit target and the VoiceOver expand/collapse action;
/// a `Menu` replaces the wrapping row of filter pills, which on a 390pt phone had
/// started hiding its own last two options; `List` sections replace hand-built
/// cards; and the label-and-value row `List` draws for a two-element `HStack` is
/// the response matrix, which the web had to build as a real `<table>` to stop
/// each row sizing its own columns.
struct AuditReportView: View {

    let run: AuditRun
    @ObservedObject var model: AuditModel

    @State private var filter: RuleVerdict?
    @State private var exportState: ExportState = .idle

    private enum ExportState: Equatable {
        case idle
        case busy
        case failed
    }

    /// What the report says; this view only arranges it.
    private var presentation: AuditReportPresentation {
        AuditReportPresentation(run: run, catalogue: model.catalogue)
    }

    var body: some View {
        // The report is the longest read in the app — findings, observations and
        // forty rule rows — so it is the screen an unmeasured column would cost
        // the most on an iPad.
        list
            .movarColumnMeasure()
            .movarPushedTitle(presentation.host, large: true)
    }

    private var list: some View {
        // A reader who jumps from a coverage row to a finding is following an
        // INDEX: the row says "this rule found 2 things" and the card above says
        // what they were. Without the scroll the button would be a promise the
        // screen declines to keep. The proxy is handed straight down rather than
        // parked in `@State`, so there is never a frame where a row holds a
        // proxy belonging to a `List` that has been rebuilt.
        ScrollViewReader { scroller in
            List {
                verdictSection
                actionsSection
                matrixSection
                findingSections(scroller)
                observationSections
                rulesSection(scroller)
                colophonSection
            }
            .movarListStyle()
        }
    }

    // MARK: - The verdict

    /// The headline, and the coverage line that qualifies it.
    ///
    /// ONE PANEL, because "0 broken promises" must never be readable apart from
    /// "…and N rules could not run". The count is the largest thing on the screen
    /// because it is the one number the document exists to produce — and it is a
    /// COUNT, never a score: weights would be arguments that cannot be won, and a
    /// single number would laminate facts onto judgements.
    ///
    /// Sits on the grouped background rather than in a card, the way `AboutView`'s
    /// masthead does, so it reads as the document's headline instead of as the
    /// first row of a list.
    private var verdictSection: some View {
        MovarSection(verdictFooter) {
            VStack(alignment: .leading, spacing: MovarMetrics.Space.xxs) {
                Text(presentation.metaLine)
                    .font(.footnote)
                    .foregroundColor(MovarPalette.secondaryLabel)
                Text(presentation.headline)
                    .font(.title)
                    .fontWeight(.semibold)
                    .foregroundColor(MovarPalette.label)
                // Coverage on the headline's own line-pair, never apart from it;
                // what could not run is a dashed badge, not a hidden clause.
                HStack(alignment: .firstTextBaseline, spacing: MovarMetrics.Space.xs) {
                    Text(presentation.ranSentence)
                        .font(.subheadline)
                        .foregroundColor(MovarPalette.label)
                    if let notChecked = presentation.notCheckedLabel {
                        MovarVerdictBadge(.notCollected, text: notChecked)
                    }
                }
                if presentation.notCheckedLabel != nil {
                    movarUnhyphenated(HostStrings.auditNotCollectedNote)
                        .font(.footnote)
                        .foregroundColor(MovarPalette.secondaryLabel)
                        .movarWrapping()
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.vertical, MovarMetrics.Space.xs)
            // The plain row has zero insets, so the first glyph of a footnote
            // line sat on the list's clip edge and lost a sliver; one step in.
            .padding(.horizontal, MovarMetrics.Space.xxs)
            .accessibilityElement(children: .combine)
            .movarPlainRow()
        }
    }

    /// An export that failed. Lives under the panel, not the actions. The «not checked is not passed»
    /// note is inside the panel, under the coverage line.
    private var verdictFooter: String? {
        exportState == .failed ? HostStrings.auditExportUnavailable : nil
    }

    // MARK: - Actions

    private var rerunTitle: String {
        model.isRunning ? HostStrings.auditRunning : HostStrings.auditAgain
    }

    private func rerun() {
        model.run(target: run.target)
    }

    /// Share and re-run, as two rows.
    ///
    /// STACKED, not side by side: two buttons on one line read as a single split
    /// control, and the app is one narrow column everywhere it runs. As list rows
    /// they are also full-width hit targets.
    ///
    /// Re-running keeps the old report in the list rather than overwriting it, so
    /// the two can be compared — either to confirm a fix landed, or to see
    /// whether anything moved.
    private var actionsSection: some View {
        MovarSection {
            MovarRow.action(HostStrings.auditExport, action: exportReport)
                .disabled(exportState == .busy)
            MovarRow.action(rerunTitle, action: rerun)
                .disabled(model.isRunning)
        }
    }

    /// Render the artifact in the engine, then hand it to the system to keep.
    ///
    /// The document is built by `@movar/audit`, not here: it is one self-contained
    /// HTML file carrying the readable report, the embedded evidence and the
    /// replay command, and the CLI and every shell have to emit the same bytes.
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
                // Cancelling is not an error worth shouting about — only a
                // refusal to even offer the sheet is.
                if case .unavailable = outcome {
                    exportState = .failed
                } else {
                    exportState = .idle
                }
            }
        }
    }

    // MARK: - How the site answered

    /// The response matrix: what each leg asked for and what came back.
    ///
    /// Before the findings, because it is the behaviour they interpret. A reader
    /// who sees "you asked for Ukrainian and got Russian" reads every finding
    /// below as a conclusion rather than an assertion.
    ///
    /// The MECHANISM deliberately does not reach the screen — no status codes, no
    /// redirect chain, no path segments — see `MatrixLeg`.
    @ViewBuilder
    private var matrixSection: some View {
        let legs = presentation.legs
        if !legs.isEmpty {
            MovarSection(HostStrings.auditMatrixTitle, footer: HostStrings.auditMatrixIntro) {
                // The columns name themselves. "How the site answered" is the
                // TABLE's title and sat directly above the left column, which
                // made it read as that column's heading — so the left column
                // looked like the answers and the right like a second opinion.
                // It is the other way round: left is what Movar asked for, right
                // is what came back. Two headings in the row layout the data
                // uses is what turns five pairs into a table.
                HStack(alignment: .firstTextBaseline) {
                    Text(HostStrings.auditMatrixColumnAsked)
                    Spacer(minLength: MovarMetrics.Space.sm)
                    Text(HostStrings.auditMatrixColumnGot)
                        .multilineTextAlignment(.trailing)
                }
                .font(.caption)
                .foregroundColor(MovarPalette.secondaryLabel)
                .accessibilityHidden(true)

                ForEach(legs) { leg in
                    HStack(alignment: .firstTextBaseline, spacing: MovarMetrics.Space.sm) {
                        Text(leg.askedLabel)
                        Image(systemName: "arrow.right")
                            .font(.footnote)
                            .foregroundColor(MovarPalette.secondaryLabel)
                            .accessibilityHidden(true)
                        Spacer(minLength: MovarMetrics.Space.sm)
                        // A language the reader did not ask for — or one Movar
                        // blocks outright — is the finding in miniature.
                        Text(leg.servedLabel)
                            .font(leg.servedIsWrong ? Font.body.weight(.semibold) : .body)
                            .foregroundColor(
                                leg.servedIsWrong ? MovarPalette.danger : MovarPalette.label)
                            .multilineTextAlignment(.trailing)
                            .lineLimit(2)
                    }
                    // Combined, and the column names are hidden from VoiceOver
                    // above: a sighted reader gets the headings once and reads
                    // down, while a screen reader would have to re-hear them on
                    // every row for the pairing to survive. The per-row label
                    // carries the relationship instead.
                    .accessibilityElement(children: .combine)
                }
                // No screenshot exists and none can: this collector parses HTML
                // inertly and never renders a pixel. Offering the live site is
                // the honest substitute, and the label says where it goes.
                Button {
                    HostActions.openAuditedSite(run.target)
                } label: {
                    Label(HostStrings.auditMatrixOpenSite, systemImage: "arrow.up.forward.app")
                }
            }
        }
    }

    // MARK: - Findings

    /// The scored findings — broken promises and warnings.
    ///
    /// NO EMPTY STATE. "Nothing was found" was already said, larger, by the panel
    /// at the top — and it read as a contradiction whenever a report had no
    /// failures but did have observations, which render right below it. An absent
    /// section is the correct way to show an absence.
    @ViewBuilder
    private func findingSections(_ scroller: ScrollViewProxy) -> some View {
        let sections = presentation.findingSections
        if !sections.isEmpty {
            ForEach(sections, id: \.family) { section in
                MovarSection(presentation.sectionHeading(HostStrings.auditFindings, section)) {
                    ForEach(section.groups, id: \.rule) { group in
                        AuditFindingCard(group: group)
                            .id(AuditReportPresentation.anchor(for: group.rule))
                    }
                    passedMoreRow(for: section.family, scroller)
                }
            }
        }
    }

    /// «Ще N правил пройдено» — the family's passing rules, folded into one row
    /// so the failures above are not buried under them. Passing rules live only
    /// in the all-rules list, so the row takes the reader there with its filter
    /// set to «пройдено» rather than opening a screen of its own.
    @ViewBuilder
    private func passedMoreRow(for family: String, _ scroller: ScrollViewProxy) -> some View {
        let passed = presentation.passedCount(in: family)
        if passed > 0 {
            Button {
                filter = .pass
                withAnimation {
                    scroller.scrollTo(AuditReportPresentation.allRulesAnchor, anchor: .top)
                }
            } label: {
                HStack(spacing: MovarMetrics.Space.sm) {
                    MovarRow.nav(HostStrings.reportPassedMore(passed))
                    Image(systemName: "chevron.right")
                        .font(Font.footnote.weight(.semibold))
                        .foregroundColor(MovarPalette.secondaryLabel)
                        .accessibilityHidden(true)
                }
            }
        }
    }

    /// Everything else the rules said. Shown, but in its own group.
    ///
    /// Never scored — the headline is a count of `fail` findings alone — but
    /// dropping them would be worse than not running the rule. The clearest case
    /// is `core/content-language-mixed`: Russian body text on a page declaring
    /// Ukrainian is exactly what Movar's readers came to see, and it is an
    /// observation precisely BECAUSE a classifier answered rather than a
    /// declaration. The rule is "observations are cited, never scored", not
    /// "observations are hidden".
    @ViewBuilder
    private var observationSections: some View {
        let sections = presentation.observationSections
        if !sections.isEmpty {
            ForEach(sections, id: \.family) { section in
                MovarSection(
                    presentation.sectionHeading(HostStrings.auditObservations, section),
                    footer: section.id == sections.last?.id ? HostStrings.auditObservationsNote : nil
                ) {
                    ForEach(section.groups, id: \.rule) { group in
                        AuditFindingCard(group: group)
                            .id(AuditReportPresentation.anchor(for: group.rule))
                    }
                }
            }
        }
    }

    // MARK: - Every rule

    /// The full catalogue, with what happened to each entry.
    ///
    /// An INDEX, not a second copy of the findings: a rule that already has a card
    /// above shows its count and a way back to it, and states its own sentence
    /// only when this list is the only place it appears.
    /// The colophon rides this section's footer, which is the bottom of the
    /// document — what someone needs on RETURNING to a report, not while reading
    /// one. A report with no stamp says so: filling in this app's version would
    /// name a build that judged nothing, in the one line a reader uses to find
    /// the code that judged.
    private func rulesSection(_ scroller: ScrollViewProxy) -> some View {
        MovarSection(HostStrings.auditAllRules) {
            filterMenu
                .id(AuditReportPresentation.allRulesAnchor)
            ForEach(presentation.visibleResults(matching: filter), id: \.rule) { result in
                AuditRuleRow(
                    result: result,
                    anchor: presentation.anchor(for: result),
                    onJump: { anchor in
                        withAnimation { scroller.scrollTo(anchor, anchor: .top) }
                    })
            }
        }
    }

    /// Which build judged this report — the stock "Version | 1.6.2" row.
    ///
    /// It was a line of footer text under the rule list, set in the same grey as
    /// every other footnote on the screen and butted against the bottom of the
    /// document with nothing around it. A report is re-read months later by
    /// someone arguing with its verdicts, and the build that produced them is
    /// the fact they need most on that return — `docs/native-shells.md` requires
    /// a report to name its engine for exactly that reason. `AboutView` already
    /// solved the same problem for the app's own version: a row, label on the
    /// left, value on the trailing side, with a grouped section's own spacing
    /// around it.
    ///
    /// Its own `Section` rather than a row inside the rule list, because it
    /// describes the whole document rather than the rules, and because the rule
    /// list is filtered — a colophon that disappeared under "show only failures"
    /// would be a fact about the report going missing with a display setting.
    private var colophonSection: some View {
        Section {
            HStack {
                Text(HostStrings.auditEngineLabel)
                Spacer(minLength: MovarMetrics.Space.sm)
                Text(presentation.engineLabel)
                .foregroundColor(MovarPalette.secondaryLabel)
                .multilineTextAlignment(.trailing)
            }
            .accessibilityElement(children: .combine)
        }
    }

    /// The filter, as a menu rather than a row of pills.
    ///
    /// The web bar wrapped, and on a 390pt phone a strip of six pills hid its own
    /// last two options behind an invisible scrollbar. A menu is what iOS uses to
    /// filter a long list, it states the ACTIVE filter on its own row so the list
    /// below can never look mysteriously short, and it carries each option's count
    /// — which was always the useful part of a pill.
    private var filterMenu: some View {
        Menu {
            Button {
                filter = nil
            } label: {
                Label(
                    presentation.filterLabel(for: nil),
                    systemImage: filter == nil ? "checkmark" : "")
            }
            ForEach(presentation.filterVerdicts, id: \.self) { verdict in
                Button {
                    filter = verdict
                } label: {
                    Label(
                        presentation.filterLabel(for: verdict),
                        systemImage: filter == verdict ? "checkmark" : "")
                }
            }
        } label: {
            HStack {
                Text(HostStrings.auditFilterLabel)
                Spacer(minLength: MovarMetrics.Space.sm)
                Text(presentation.filterLabel(for: filter))
                    .foregroundColor(MovarPalette.secondaryLabel)
                Image(systemName: "chevron.up.chevron.down")
                    .font(.footnote)
                    .foregroundColor(MovarPalette.secondaryLabel)
            }
            .contentShape(Rectangle())
        }
    }
}

// MARK: - Grouped findings

/// The line that stands for what was not drawn.
private struct AuditMoreLine: View {

    let total: Int

    var body: some View {
        if let more = auditMoreText(total: total) {
            Text(more)
                .font(.footnote)
                .foregroundColor(MovarPalette.secondaryLabel)
        }
    }
}

/// One rule's findings, as a single disclosure.
///
/// Leads with a verdict WORD, not just a colour: "we could not check this" and
/// "this failed" must never be separable only by hue. The rule ID is the citable
/// handle a site owner needs to argue back — indispensable, but reference
/// material, so it lives inside the disclosure rather than competing with the
/// sentence for the top line.
struct AuditFindingCard: View {

    let group: AuditRuleGroup

    var body: some View {
        DisclosureGroup {
            detail
        } label: {
            VStack(alignment: .leading, spacing: MovarMetrics.Space.xs) {
                // The verdict WORD in a pill, so "we could not check this" and
                // "this failed" are never separable only by hue.
                HStack(spacing: MovarMetrics.Space.xs) {
                    MovarVerdictBadge(
                        AuditVerdictStyle.badgeKind(for: group.verdict),
                        text: HostStrings.auditFindingVerdict(group.verdict))
                    // Only worth saying when there is more than one: "on 1 page"
                    // next to a single URL is noise.
                    if group.hasSeveralPages {
                        Text("· " + HostStrings.auditPageCount(group.subjects.count))
                            .font(.subheadline)
                            .foregroundColor(MovarPalette.secondaryLabel)
                    }
                }
                movarUnhyphenated(group.title)
                // An unscored card's title is a QUESTION — "what language loads
                // with no stated preference" — and the answer is the kernel's own
                // measurement. Leaving that behind the disclosure made these
                // cards read as a shrug. A scored card needs no such promotion:
                // its title already states what is wrong.
                if group.verdict.isObserved {
                    let all = group.measurements
                    ForEach(all.prefix(auditDrawnPerRule), id: \.self) { measurement in
                        Text(movarClipped(measurement))
                            .font(.footnote)
                            .foregroundColor(MovarPalette.secondaryLabel)
                    }
                    AuditMoreLine(total: all.count)
                }
                if group.showSubjects {
                    let all = group.subjects
                    ForEach(all.prefix(auditDrawnPerRule), id: \.self) { subject in
                        Text(movarClipped(subject))
                            .font(.footnote)
                            .foregroundColor(MovarPalette.secondaryLabel)
                            .lineLimit(2)
                    }
                    AuditMoreLine(total: all.count)
                }
                if let citation = group.citation {
                    Label(
                        citation.label,
                        systemImage: "building.columns")
                    .font(.footnote)
                    .foregroundColor(MovarPalette.secondaryLabel)
                }
            }
        }
    }

    /// The reference block: the rule's ID, and every finding's own sentence.
    private var detail: some View {
        VStack(alignment: .leading, spacing: MovarMetrics.Space.sm) {
            AuditDetailRow(label: HostStrings.auditDetailRule, value: group.rule, isCode: true)
            let severalPages = group.hasSeveralPages
            ForEach(Array(group.findings.prefix(auditDrawnPerRule).enumerated()), id: \.offset) {
                _, finding in
                if severalPages, let subject = finding.subject.display {
                    AuditDetailRow(
                        label: HostStrings.auditDetailPage, value: movarClipped(subject),
                        isCode: true)
                }
                AuditDetailRow(
                    label: HostStrings.auditDetailFinding, value: movarClipped(finding.summary))
                AuditDetailRow(label: HostStrings.auditDetailBasis, value: finding.basisLabel)
                if let denominator = finding.denominatorLabel {
                    AuditDetailRow(
                        label: HostStrings.auditDetailDenominator, value: denominator)
                }
            }
            AuditMoreLine(total: group.findings.count)
        }
        .padding(.vertical, MovarMetrics.Space.xxs)
    }
}

// MARK: - One rule in the coverage list

/// One catalogue entry and what happened to it.
///
/// EVERY ROW OPENS, including the passes. One interaction for all thirty-five
/// rather than "tappable if it found something, inert otherwise" — a list where
/// only some rows respond teaches the reader that the quiet ones hold nothing,
/// which is exactly backwards for the eight that say "not checked".
struct AuditRuleRow: View {

    let result: RuleResult
    /// The card this rule's findings are in, when it has one.
    let anchor: String?
    let onJump: (String) -> Void

    var body: some View {
        DisclosureGroup {
            VStack(alignment: .leading, spacing: MovarMetrics.Space.sm) {
                if let why = result.whyLine {
                    movarUnhyphenated(why).font(.footnote)
                }
                // Every finding's own sentence stays reachable on screen. A rule
                // whose card was folded into the matrix has nowhere else to keep
                // its, so its row carries it.
                if anchor == nil {
                    ForEach(
                        Array(result.findings.prefix(auditDrawnPerRule).enumerated()), id: \.offset
                    ) { _, finding in
                        AuditDetailRow(
                            label: HostStrings.auditDetailFinding,
                            value: movarClipped(finding.summary))
                    }
                    AuditMoreLine(total: result.findings.count)
                }
                AuditDetailRow(
                    label: HostStrings.auditDetailBasis,
                    value: HostStrings.auditGrounding(result.grounding))
                AuditDetailRow(
                    label: HostStrings.auditDetailRule, value: result.rule, isCode: true)
                if let anchor = anchor {
                    Button {
                        onJump(anchor)
                    } label: {
                        Label(HostStrings.auditGoToFindings, systemImage: "arrow.up")
                            .font(.footnote)
                    }
                }
            }
            .padding(.vertical, MovarMetrics.Space.xxs)
        } label: {
            // STATUS UNDER THE TITLE, not beside it. The token was a trailing
            // column, and in Ukrainian its words are long — «не перевірено», «не
            // застосовне» — so it claimed a third of every row and wrapped the
            // rule titles against it. A verdict is a property OF the rule named
            // above, not a second column of equal weight, and putting it on its
            // own line gives every title the full width whatever its verdict
            // says. Two sampled iOS lists do exactly this (Crouton's sync
            // status, Manus's knowledge list); the trailing-badge alternative
            // stays compact only while the status is one short word.
            //
            // ONE STATUS TOKEN, unchanged: glyph and word together, in that
            // order, read once. The word is the part that must survive — "we did
            // not check this" may never be readable as "this is fine", and a
            // glyph alone leaves that to a guess.
            VStack(alignment: .leading, spacing: MovarMetrics.Space.xxs) {
                movarUnhyphenated(result.displayTitle)
                if result.findings.isEmpty {
                    MovarVerdictBadge(result.verdict)
                } else {
                    MovarVerdictBadge(
                        AuditVerdictStyle.badgeKind(for: result.verdict),
                        text: HostStrings.auditFindingCount(result.findingCount))
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}

// MARK: - Detail pairs

/// One `label: value` pair inside a disclosure.
///
/// Stacked rather than side by side, because the values are sentences and URLs —
/// a two-column layout would set a full paragraph in half the width of a phone.
struct AuditDetailRow: View {

    let label: String
    let value: String
    /// Domains, rule IDs and URLs are literal strings rather than prose, and the
    /// web report set them in mono to say so.
    var isCode = false

    var body: some View {
        VStack(alignment: .leading, spacing: MovarMetrics.Space.xxs) {
            Text(label)
                .font(.caption)
                .foregroundColor(MovarPalette.secondaryLabel)
            if isCode {
                // `.system(.footnote, design:)` rather than
                // `.footnote.monospaced()`, which is macOS 12; the floor was
                // macOS 11 when this was written.
                Text(value).font(.system(.footnote, design: .monospaced))
            } else {
                movarUnhyphenated(value).font(.footnote)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
    }
}
#endif

// MARK: - Shared with the Mac's report

/// How a verdict looks, in one place.
///
/// Glyph and tint together, because they always have to agree: a `not-collected`
/// rule gets its OWN mark rather than sharing the pass tick — "we did not check
/// this" must never look like "this is fine", which is the default failure mode
/// of every audit tool.
///
/// The colours are the SYSTEM's, not the brand's. Red and orange are what iOS
/// and macOS already mean by "wrong" and "careful", including in the high-contrast
/// and colour-blind accommodations the system ships; the brand accent is the tint
/// of things you can press, and spending it on a verdict would make a failure
/// look like a button. Green is the exception in one direction only — a clean
/// report — and every one of these is paired with a word, so hue is never the
/// only carrier.
enum AuditVerdictStyle {

    static func symbol(for verdict: RuleVerdict) -> String {
        switch verdict {
        case .fail: return "exclamationmark.triangle.fill"
        case .warn: return "exclamationmark.circle"
        case .notCollected: return "shield.lefthalf.fill"
        case .notApplicable: return "minus.circle"
        case .pass: return "checkmark.circle"
        case .unknown: return "questionmark.circle"
        }
    }

    static func tint(for verdict: RuleVerdict) -> Color {
        switch verdict {
        case .fail: return MovarPalette.danger
        case .warn: return MovarPalette.warning
        case .pass: return MovarPalette.brandText
        case .notCollected, .notApplicable, .unknown: return MovarPalette.secondaryLabel
        }
    }

    /// The pill a rule verdict takes (mirrors `MovarVerdictBadge.init(_: RuleVerdict)`,
    /// for the caller that words the pill itself).
    static func badgeKind(for verdict: RuleVerdict) -> MovarVerdictBadge.Kind {
        switch verdict {
        case .fail: return .fail
        case .pass: return .pass
        case .warn, .notApplicable: return .warn
        case .notCollected, .unknown: return .notCollected
        }
    }

    /// A finding's pill: scored verdicts take their own look, observations a
    /// neutral one, and a verdict this build does not know the dashed one.
    static func badgeKind(for verdict: FindingVerdict) -> MovarVerdictBadge.Kind {
        switch verdict {
        case .fail: return .fail
        case .warn, .observation, .info: return .warn
        case .unknown: return .notCollected
        }
    }

    /// Mirrors the rule glyphs, so a finding and its coverage row are
    /// recognisably the same thing.
    static func symbol(for verdict: FindingVerdict) -> String {
        switch verdict {
        case .fail: return "exclamationmark.triangle.fill"
        case .warn: return "exclamationmark.circle"
        case .observation, .info: return "info.circle"
        case .unknown: return "questionmark.circle"
        }
    }

    static func tint(for verdict: FindingVerdict) -> Color {
        switch verdict {
        case .fail: return MovarPalette.danger
        case .warn: return MovarPalette.warning
        case .observation, .info, .unknown: return MovarPalette.secondaryLabel
        }
    }

    // MARK: - The headline

    static func headlineSymbol(for report: AuditReport) -> String {
        report.brokenPromises > 0 ? "exclamationmark.triangle.fill" : "checkmark.circle.fill"
    }

    static func headlineTint(for report: AuditReport) -> Color {
        report.brokenPromises > 0 ? MovarPalette.danger : MovarPalette.brandText
    }
}
