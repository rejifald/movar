//
//  MacAuditProgressPane.swift
//  Shared (App)
//
//  A run in flight: the progress bar and the requests it is waiting for.
//  See docs/design/host-app/mac/anatomy.md.
//

#if os(macOS)
import SwiftUI

/// The destination of a pending run until its report exists. It offers no
/// cancel: the engine cannot be stopped. The engine sends the requests one at a
/// time in the listed order, so the count alone says which rows have finished.
struct MacAuditProgressPane: View {

    @ObservedObject var model: AuditModel
    let target: String

    /// The requests in the engine's order (`MATRIX_HEADERS` in
    /// `packages/audit-engine/src/collect.ts`), `nil` being no preference.
    private static let legs: [String?] = [nil, "uk", "ru", "en", "de"]

    var body: some View {
        let host = AuditModel.hostOf(target)
        let progress = currentProgress
        // Before the first report, so the count line does not appear later and push the rows.
        let total = progress.total > 0 ? progress.total : Self.legs.count
        MovarPane(title: host, status: HostStrings.auditConfirmBody(host)) {
            MovarGroup(footer: HostStrings.auditRunningNote) {
                // One child, because no hairline is drawn between the bar and
                // the first request.
                VStack(spacing: 0) {
                    MovarProgressRow(
                        title: HostStrings.auditRunning,
                        done: progress.done,
                        total: total,
                        caption: HostStrings.auditHomeRequests(progress.done, total))
                    requestRow(at: 0, progress: progress)
                }
                ForEach(Self.legs.indices.dropFirst(), id: \.self) { index in
                    requestRow(at: index, progress: progress)
                }
            }
        }
    }

    private var currentProgress: (done: Int, total: Int) {
        if case .running(let done, let total) = model.activity { return (done, total) }
        return (0, 0)
    }

    private func requestRow(at index: Int, progress: (done: Int, total: Int)) -> some View {
        let leg = Self.legs[index]
        // A total that is not the number of rows counts something else.
        let isDone = progress.total == Self.legs.count && index < progress.done
        return MovarLineRow(
            leg.map(HostSettings.languageName) ?? HostStrings.auditMatrixNoPreference
        ) {
            Text(isDone ? HostStrings.macRequestDone : HostStrings.auditHomeWaiting)
                .font(MovarType.body)
                .foregroundColor(MovarPalette.secondaryLabel)
        }
        .accessibilityElement(children: .combine)
    }
}
#endif
