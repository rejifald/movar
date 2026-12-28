//
//  MacAuditComposerPane.swift
//  Shared (App)
//
//  «Новий аудит»: the address field, the law rule-set switch, and what Movar Audit is.
//  See docs/design/host-app/mac/anatomy.md.
//

#if os(macOS)
import SwiftUI

/// The new-audit destination: where a run is started from, and where a run that
/// failed says why.
struct MacAuditComposerPane: View {

    @ObservedObject var model: AuditModel

    @State private var isAboutPresented = false

    var body: some View {
        MovarPane(title: HostStrings.auditHomeNewAudit, status: HostStrings.auditHomeEmptyLine) {
            MovarGroup(
                footer: failure ?? HostStrings.auditUaPackHint, footerIsError: failure != nil
            ) {
                MovarFieldRow(
                    text: $model.url,
                    placeholder: HostStrings.auditHomePlaceholder,
                    buttonTitle: model.isRunning ? HostStrings.auditRunning : HostStrings.auditRun,
                    isAccent: true,
                    hasError: failure == HostStrings.auditInvalidURL,
                    isBusy: model.isRunning,
                    focusOnAppear: true,
                    onSubmit: model.runTyped)
                MovarSwitchRow(
                    HostStrings.auditUaPack, description: HostStrings.auditUaPackLaw,
                    isOn: $model.applyUaPack
                )
                .disabled(model.isRunning)
            }
            MovarGroup {
                MovarOpenRow(HostStrings.auditAboutTitle) { isAboutPresented = true }
            }
        }
        .sheet(isPresented: $isAboutPresented) {
            MacAuditAboutSheet(onDone: { isAboutPresented = false })
        }
    }

    /// The last run's failure, in the model's words.
    private var failure: String? {
        if case .failed(let message) = model.activity { return message }
        return nil
    }
}
#endif
