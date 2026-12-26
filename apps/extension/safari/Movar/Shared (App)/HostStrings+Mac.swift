//
//  HostStrings+Mac.swift
//  Shared (App)
//
//  Copy only the Mac window uses: the sidebar's state caption and the one
//  sentence each pane opens with. Everything else on the Mac is a string the
//  iPhone already ships. See docs/design/host-app/mac/anatomy.md §5.9.
//

#if os(macOS)
import Foundation

extension HostStrings {

    fileprivate static func macLocal(_ key: String) -> String {
        NSLocalizedString(key, tableName: nil, bundle: .main, value: "", comment: "")
    }

    /// The app's name in the sidebar's first row: «Мовар» or "Movar" by locale.
    static var macAppName: String { macLocal("chips.movar") }

    /// Caption under «Мовар» in the sidebar's first row.
    static func macSidebarState(isEnabled: Bool) -> String {
        macLocal(isEnabled ? "mac.sidebar.enabled" : "mac.sidebar.disabled")
    }

    /// The status pane's sentence: what to do while the extension is off, where Movar works once it is on.
    static func macStatusSentence(isEnabled: Bool) -> String {
        macLocal(isEnabled ? "mac.status.sentenceOn" : "mac.status.sentenceOff")
    }

    /// The hide-content pane's sentence when the switch is off.
    static var macHideStatusOff: String { macLocal("mac.hide.statusOff") }

    /// The hide-content pane's sentence when the switch is on, by what happens to hidden content.
    static func macHideStatus(_ mode: ConcealMode) -> String {
        switch mode {
        case .curtain: return macLocal("mac.hide.statusCurtain")
        case .hide: return macLocal("mac.hide.statusHide")
        }
    }

    /// What VoiceOver says of a row that opens in place, after its label.
    static func macRowState(isExpanded: Bool) -> String {
        macLocal(isExpanded ? "mac.row.expanded" : "mac.row.collapsed")
    }

    /// What a request row says once its request has finished. Not "answered":
    /// a request that got no reply is counted as finished too.
    static var macRequestDone: String { macLocal("mac.progress.requestDone") }

    /// The word in a finding's badge: one lowercase word, the rule list's own
    /// where it has one, so both lists on the report read as one vocabulary.
    static func macFindingBadge(_ verdict: FindingVerdict) -> String {
        switch verdict {
        case .fail: return macLocal("audit.verdicts.fail")
        case .warn: return macLocal("audit.verdicts.warn")
        case .unknown: return macLocal("audit.verdicts.unknown")
        case .observation: return macLocal("mac.findingBadge.observation")
        case .info: return macLocal("mac.findingBadge.info")
        }
    }

    /// Footer of the priority group: how to reorder, then why Russian is not offered.
    static var macPriorityFooter: String {
        macLocal("settings.priority.dragHint") + " " + macLocal("settings.priority.addFooterMac")
    }
}
#endif
