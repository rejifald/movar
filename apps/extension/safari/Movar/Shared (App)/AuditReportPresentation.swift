//
//  AuditReportPresentation.swift
//  Shared (App)
//
//  What the audit report says, apart from how either platform lays it out.
//

import Foundation

/// The report's grouping and wording, for every layout that draws it.
///
/// The iPhone report and the Mac report are two arrangements of one document, so
/// which findings share a card, what order they come in and how each fact is
/// worded live here rather than in a view. Like the views, it DECIDES NOTHING
/// about the site: every verdict and count arrived from `evaluate()`.
///
/// A value over one run and the catalogue: cheap to make on every `body`, and
/// holding no state. The active filter belongs to the screen and is passed in.
///
/// Main-actor because `AuditModel.hostOf`, which it reads, is.
@MainActor
struct AuditReportPresentation {

    let run: AuditRun
    /// The engine's families, which give the findings their sections.
    let catalogue: [CatalogueFamily]

    var report: AuditReport { run.outcome.report }

    /// The audited site's host: the report's title.
    var host: String { AuditModel.hostOf(run.target) }

    // MARK: - The verdict

    /// The one number the document exists to produce, as a sentence.
    var headline: String {
        report.brokenPromises > 0
            ? HostStrings.auditBrokenPromises(report.brokenPromises)
            : HostStrings.auditNoBrokenPromises
    }

    /// How many rules ran, WITHOUT the not-checked count: for a layout that
    /// draws `notCheckedLabel` as its own badge beside it.
    var ranSentence: String {
        HostStrings.auditCoverage(report.coverage.ran, report.coverage.rules, 0)
    }

    /// How many rules ran and, when any could not, how many — in one sentence.
    var coverageSentence: String {
        HostStrings.auditCoverage(
            report.coverage.ran, report.coverage.rules, report.coverage.notCollected)
    }

    /// «4 не перевірено», or `nil` when everything ran. A non-`nil` value is
    /// also when `HostStrings.auditNotCollectedNote` applies.
    var notCheckedLabel: String? {
        report.coverage.notCollected > 0
            ? HostStrings.reportNotChecked(report.coverage.notCollected)
            : nil
    }

    /// «Сьогодні о 09:41 · 5 запитів» — when the run happened and how many
    /// requests the matrix made.
    var metaLine: String {
        HostStrings.reportMeta(
            when: Self.metaFormatter.string(from: run.ranAt),
            requests: legs.count)
    }

    private static let metaFormatter: DateFormatter = {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: HostStrings.resolvedLocale)
        formatter.dateStyle = .medium
        formatter.timeStyle = .short
        formatter.doesRelativeDateFormatting = true
        return formatter
    }()

    /// Which build judged this report, or that it did not say.
    var engineLabel: String {
        report.engine.map { "\($0.id) \($0.version)" }
            ?? HostStrings.auditEngineUnknown
    }

    // MARK: - How the site answered

    /// The response matrix's rows. Empty when there is no matrix to show.
    var legs: [MatrixLeg] { run.outcome.evidence.legs }

    // MARK: - Findings

    /// The scored findings — broken promises and warnings — by family.
    var findingSections: [AuditFamilySection] {
        groupedSections { $0.verdict.isHeadline }
    }

    /// Everything else the rules said, by family. The default-language rule is
    /// left out: the matrix renders it.
    var observationSections: [AuditFamilySection] {
        groupedSections {
            $0.verdict.isObserved && $0.rule != Self.defaultLanguageRule
        }
    }

    /// Rules of `family` whose verdict is a pass.
    func passedCount(in family: String) -> Int {
        let familyOfRule = familyOfRule
        return report.results.filter {
            $0.verdict == .pass && (familyOfRule[$0.rule] ?? "") == family
        }.count
    }

    /// The block's name, then the family's — "Findings · What it actually serves".
    ///
    /// One header per section, because `List` gives a section exactly one and the
    /// document needs both facts: which half of the report this is, and which of
    /// the composer's three questions it answers. The block name is dropped after
    /// the first section so the eye is not re-told on every heading.
    func sectionHeading(_ block: String, _ section: AuditFamilySection) -> String {
        guard let family = HostStrings.auditFamilyTitle(section.family) else { return block }
        return section.isFirst ? "\(block) · \(family)" : family
    }

    /// The family's title alone, for a layout whose findings groups do not
    /// repeat the block's name; a family without a title takes the block's.
    func findingHeading(_ section: AuditFamilySection) -> String {
        HostStrings.auditFamilyTitle(section.family) ?? HostStrings.auditFindings
    }

    private var familyOfRule: [String: String] {
        Dictionary(
            catalogue.flatMap { family in family.rules.map { ($0, family.id) } },
            uniquingKeysWith: { first, _ in first })
    }

    /// Collapse the matching findings into one group per rule, then split them
    /// into catalogue-ordered family sections.
    ///
    /// Rule order is the kernel's, not a re-sort: `report.findings` is already
    /// flattened in rule order. Family order is the engine's catalogue, so a
    /// family this build has never heard of sorts last and renders its cards
    /// without a heading rather than with an empty one.
    private func groupedSections(_ include: (Finding) -> Bool) -> [AuditFamilySection] {
        var order: [String] = []
        var byRule: [String: [Finding]] = [:]
        for finding in report.findings where include(finding) {
            if byRule[finding.rule] == nil {
                byRule[finding.rule] = []
                order.append(finding.rule)
            }
            byRule[finding.rule]?.append(finding)
        }

        let familyOfRule = familyOfRule
        let familyRank = Dictionary(
            catalogue.enumerated().map { ($0.element.id, $0.offset) },
            uniquingKeysWith: { first, _ in first })

        var byFamily: [String: [AuditRuleGroup]] = [:]
        var familyOrder: [String] = []
        for rule in order {
            guard let findings = byRule[rule] else { continue }
            let family = familyOfRule[rule] ?? ""
            if byFamily[family] == nil {
                byFamily[family] = []
                familyOrder.append(family)
            }
            byFamily[family]?.append(
                AuditRuleGroup(
                    rule: rule, verdict: Self.worstVerdict(findings), findings: findings,
                    title: title(for: rule, findings: findings)))
        }

        // Tie-broken on first-seen position, because `sorted(by:)` is not stable
        // and two families this build has never heard of would both rank `.max`.
        // "Two runs of the same site produce the same document" is the invariant
        // that lets a site owner re-run the evidence and argue with the result —
        // it does not survive a section order that depends on the sort's mood.
        return familyOrder
            .enumerated()
            .sorted { left, right in
                let leftRank = familyRank[left.element] ?? .max
                let rightRank = familyRank[right.element] ?? .max
                if leftRank != rightRank { return leftRank < rightRank }
                return left.offset < right.offset
            }
            .enumerated()
            .map { index, entry in
                AuditFamilySection(
                    family: entry.element, groups: byFamily[entry.element] ?? [],
                    isFirst: index == 0)
            }
    }

    /// The rule's title in the reader's language, falling back to the kernel's —
    /// or its neutral headline, when everything in the card is unscored.
    ///
    /// A `Finding` carries only its rule ID; the English title lives on the
    /// matching `RuleResult`.
    private func title(for rule: String, findings: [Finding]) -> String {
        if findings.allSatisfy(\.verdict.isObserved),
            let neutral = HostStrings.auditUnscoredRuleTitle(rule)
        {
            return neutral
        }
        let english = report.results.first { $0.rule == rule }?.title ?? rule
        return HostStrings.auditRuleTitle(rule) ?? english
    }

    /// The verdict a grouped card carries: the most serious one inside it.
    private static func worstVerdict(_ findings: [Finding]) -> FindingVerdict {
        findings.min {
            (FindingVerdict.ranked.firstIndex(of: $0.verdict) ?? .max)
                < (FindingVerdict.ranked.firstIndex(of: $1.verdict) ?? .max)
        }?.verdict ?? .info
    }

    // MARK: - Anchors

    /// The scroll id of the all-rules list.
    static let allRulesAnchor = "all-rules"

    /// The scroll id of one rule's card.
    static func anchor(for rule: String) -> String { "finding-\(rule)" }

    /// Where a coverage row jumps: its own card, or nowhere.
    ///
    /// The default-language rule is deliberately absent from the carded set — the
    /// matrix renders it, and the matrix is above the findings, so a row pointing
    /// there would scroll the reader backwards past everything.
    func anchor(for result: RuleResult) -> String? {
        cardedRules.contains(result.rule) ? Self.anchor(for: result.rule) : nil
    }

    /// The one rule the response matrix renders in full, so it gets no card.
    ///
    /// It is the kernel's own baseline — "the default every other serving finding
    /// reads against" — and its entire content is "the leg that stated no
    /// preference came back in language X". The matrix's first row says exactly
    /// that, in context with the other legs, which is strictly more informative
    /// than a card repeating it alone. Nothing is dropped: its sentence stays
    /// reachable in its own coverage row, and the exported artifact — rendered by
    /// `@movar/audit`, not by this screen — is untouched either way.
    ///
    /// A DISPLAY decision, not an adjudication: no verdict, count or kernel
    /// sentence changes.
    private static let defaultLanguageRule = "core/serving-default-language"

    /// Which rules got a card. Those coverage rows become index entries.
    private var cardedRules: Set<String> {
        Set(report.findings.map(\.rule).filter { $0 != Self.defaultLanguageRule })
    }

    // MARK: - Every rule and its filter

    /// The filters worth offering besides "all" (`nil`).
    ///
    /// Only verdicts this report actually produced are offered. A fixed set would
    /// show "failed 0" on a clean site, and an empty filter is a dead control.
    var filterVerdicts: [RuleVerdict] {
        let counts = counts
        return RuleVerdict.ranked.filter { counts[$0] != nil }
    }

    /// One filter's name and how many rules it keeps. `nil` is "all".
    func filterLabel(for filter: RuleVerdict?) -> String {
        guard let filter = filter else {
            return "\(HostStrings.auditFilterAll) (\(report.results.count))"
        }
        return "\(HostStrings.auditVerdict(filter)) (\(counts[filter] ?? 0))"
    }

    private var counts: [RuleVerdict: Int] {
        Dictionary(report.results.map { ($0.verdict, 1) }, uniquingKeysWith: +)
    }

    /// The rule list under `filter`. Worst first, then fine, then "did not even
    /// apply"; ties keep the catalogue's order, because two runs of the same site
    /// must produce the same document.
    func visibleResults(matching filter: RuleVerdict?) -> [RuleResult] {
        let ranked = report.results.enumerated().sorted { left, right in
            let leftRank = RuleVerdict.ranked.firstIndex(of: left.element.verdict) ?? .max
            let rightRank = RuleVerdict.ranked.firstIndex(of: right.element.verdict) ?? .max
            if leftRank != rightRank { return leftRank < rightRank }
            return left.offset < right.offset
        }.map(\.element)
        guard let filter = filter else { return ranked }
        return ranked.filter { $0.verdict == filter }
    }

    // MARK: - Export naming

    /// The exported file's name: `movar-audit-<host>-<stamp>.html`.
    ///
    /// Built from the host and the run's own timestamp so a folder of exports
    /// sorts and reads sensibly. Everything outside a conservative character set
    /// is replaced rather than dropped, so two different targets can never
    /// collapse to one name and silently overwrite each other. `HostActions`
    /// re-validates before touching the filesystem — this side is convenience,
    /// not the safety boundary.
    var artifactFilename: String {
        let stamp = DateFormatter()
        stamp.locale = Locale(identifier: "en_US_POSIX")
        stamp.timeZone = TimeZone(identifier: "UTC")
        // Seconds are enough to separate two runs a person made; milliseconds
        // only add noise to a name they will read in a folder listing.
        stamp.dateFormat = "yyyy-MM-dd'T'HH-mm-ss"
        return "movar-audit-\(Self.slug(host))-\(stamp.string(from: run.ranAt)).html"
    }

    /// Lower-case, `[a-z0-9-]` only, collapsed — never empty.
    private static func slug(_ value: String) -> String {
        let parts = value.lowercased()
            .components(separatedBy: CharacterSet(charactersIn: "abcdefghijklmnopqrstuvwxyz0123456789").inverted)
            .filter { !$0.isEmpty }
        return parts.isEmpty ? "report" : parts.joined(separator: "-")
    }
}

// MARK: - Grouped findings

/// One catalogue family's worth of grouped findings.
struct AuditFamilySection: Identifiable {
    /// The catalogue's family id; empty for rules no family claims.
    let family: String
    let groups: [AuditRuleGroup]
    /// First section of its block, so only it repeats the block's name.
    let isFirst: Bool
    var id: String { family }
}

/// Every finding one rule reported, plus the worst verdict among them.
struct AuditRuleGroup {
    let rule: String
    let verdict: FindingVerdict
    let findings: [Finding]
    /// Already resolved to the reader's language by the presentation that built this.
    let title: String
}

extension AuditRuleGroup {

    /// The pages this rule reported on, deduplicated.
    ///
    /// A rule can report the same page twice (once per inventory source, say),
    /// and printing the URL twice under "on 4 pages" states a number about this
    /// site that is simply false.
    var subjects: [String] {
        var seen = Set<String>()
        return findings.compactMap(\.subject.display).filter { seen.insert($0).inserted }
    }

    /// Whether each sentence has to name its page. One rule reporting once needs
    /// no per-finding heading; several do, or the reader cannot tell which page
    /// each sentence is about.
    var hasSeveralPages: Bool { subjects.count > 1 }

    /// The kernel's sentences, deduplicated for the same reason as `subjects`:
    /// two pages that measured identically produce the identical sentence, and
    /// printing it twice looks like two findings where there is one fact.
    var measurements: [String] {
        var seen = Set<String>()
        return findings.map(\.summary).filter { seen.insert($0).inserted }
    }

    /// A scored card always shows its pages; an unscored one shows them only when
    /// its measurement cannot name them itself, which is what a second page means.
    var showSubjects: Bool {
        if subjects.isEmpty { return false }
        return !(verdict.isObserved && subjects.count < 2)
    }

    /// Every finding of a rule carries the same citation (the kernel stamps it
    /// from the rule), so the card states it once.
    var citation: Citation? {
        findings.compactMap(\.citation).first
    }
}

/// How many of one rule's findings, pages or sentences are drawn.
let auditDrawnPerRule = 20

/// The line that stands for what was not drawn, or `nil` when all `total` were.
func auditMoreText(total: Int) -> String? {
    total > auditDrawnPerRule ? HostStrings.reportAndMore(total - auditDrawnPerRule) : nil
}

// MARK: - One finding

extension Finding {

    /// Where the language determination came from. A downgraded finding says so
    /// rather than quietly softening: the kernel stripped its failing power
    /// because a classifier, not a declaration, answered.
    var basisLabel: String {
        HostStrings.auditGrounding(grounding)
            + (downgradedFrom == nil ? "" : " · " + HostStrings.auditDowngraded)
    }

    /// «3 of 340 text nodes» is a finding; «3 nodes» is a smear.
    var denominatorLabel: String? {
        denominator.map { HostStrings.auditDenominator($0.matched, $0.examined) }
    }
}

extension Citation {

    /// The statute and article, as one line.
    var label: String { "\(source) — \(article)" }
}

// MARK: - One rule in the coverage list

extension RuleResult {

    /// The row's title. A rule title states the failure, so a row whose findings
    /// are all unscored takes the neutral headline, as its card does.
    var displayTitle: String {
        if !findings.isEmpty, findings.allSatisfy(\.verdict.isObserved),
            let neutral = HostStrings.auditUnscoredRuleTitle(rule)
        {
            return neutral
        }
        return HostStrings.auditRuleTitle(rule) ?? title
    }

    /// How many findings the rule reached, counting any it did not list.
    var findingCount: Int { findingsTotal ?? findings.count }

    /// Why a rule landed where it did, in the reader's language.
    ///
    /// `evaluate()` records this per rule and the web report used to drop it, so
    /// a row could say "not checked" with no way to learn what was missing — the
    /// single thing a reader deciding whether to rely on this document most
    /// needs. `nil` for a rule that reported findings: its card says it better,
    /// and the row links there instead.
    var whyLine: String? {
        guard findings.isEmpty else { return nil }
        switch verdict {
        case .notCollected:
            let missing = (missingCapabilities ?? []).map(HostStrings.auditCapability)
            // A `not-collected` rule always names at least one missing
            // capability, but an older stored bundle might not — better a bare
            // verdict than an ungrammatical sentence with a hole in it.
            guard !missing.isEmpty else { return nil }
            return HostStrings.auditWhyNotCollected(Self.listOf(missing))
        case .notApplicable:
            return notApplicableReason.map(HostStrings.auditWhyNotApplicable)
        case .unknown:
            return nil
        default:
            return HostStrings.auditWhyPassed
        }
    }

    /// "a, b and c" — the join the why-sentence reads with.
    private static func listOf(_ parts: [String]) -> String {
        guard parts.count > 1, let last = parts.last else { return parts.first ?? "" }
        return parts.dropLast().joined(separator: ", ") + HostStrings.auditListAnd + last
    }
}

// MARK: - One row of the response matrix

extension MatrixLeg {

    /// What this leg asked for, in a reader's words.
    var askedLabel: String {
        acceptLanguage.map(HostSettings.languageName) ?? HostStrings.auditMatrixNoPreference
    }

    /// What one leg came back with, in a reader's words.
    ///
    /// Four outcomes and no numbers: the site did not answer, it answered with an
    /// error, it answered without declaring a language, or it served one. The
    /// error case is why a leg still carries a status no screen prints — a 404
    /// page declaring `lang="uk"` would otherwise be reported as the site serving
    /// Ukrainian to that preference, which is a false statement about a named
    /// company.
    var servedLabel: String {
        if !answered { return HostStrings.auditMatrixNoAnswer }
        if status >= 400 { return HostStrings.auditMatrixErrored }
        guard let served = served else { return HostStrings.auditMatrixUndeclared }
        return HostSettings.languageName(served)
    }

    /// True only when the leg was served a locked-blocked language (Russian).
    /// The report does not judge beyond the product's own policy: «asked German,
    /// got English» is a fact, not a failure. Only a DECLARED language on an
    /// answered, non-error page counts; the other outcomes say nothing about
    /// language.
    var servedIsWrong: Bool {
        guard answered, status < 400, let served = served else { return false }
        return HostSettings.isLockedBlocked(Self.primarySubtag(served))
    }

    private static func primarySubtag(_ tag: String) -> String {
        let lowered = tag.lowercased()
        return lowered.split(whereSeparator: { $0 == "-" || $0 == "_" }).first.map(String.init)
            ?? lowered
    }
}
