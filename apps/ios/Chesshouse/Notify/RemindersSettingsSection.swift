// The Settings form's reminders section: one toggle. Turning it on asks for notification
// permission the first time; if the learner said no, a note points to the Settings app.
import SwiftUI
import UIKit

struct RemindersSettingsSection: View {
    @AppStorage(ReminderScheduler.settingKey) private var reminders = false
    @Environment(\.openURL) private var openURL
    private var scheduler: ReminderScheduler { ReminderScheduler.shared }

    var body: some View {
        Section {
            Toggle("Review reminders", isOn: $reminders)
                .tint(Color.ch(.primary))
                .frame(minHeight: 44)
                .accessibilityIdentifier("reminders-toggle")
            if reminders && scheduler.authorization == .denied {
                Text("Notifications are turned off for Chesshouse.")
                    .foregroundStyle(Color.ch(.mutedForeground))
                Button {
                    if let url = URL(string: UIApplication.openNotificationSettingsURLString) {
                        openURL(url)
                    }
                } label: {
                    Text("Open Settings")
                        .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                }
            }
        } header: {
            Text("Reminders")
        } footer: {
            Text("A reminder when lines are ready to review, between 9am and 8pm.")
        }
        .onChange(of: reminders) { _, on in scheduler.settingChanged(on) }
        .task { scheduler.reschedule() }
    }
}
