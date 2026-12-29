// Starts the services that run for the app's whole life: the account, progress sync, review
// reminders and notification taps. Called once at launch from the app root; idempotent.
import Foundation

enum AppServices {
    @MainActor private static var started = false
    @MainActor private static var sync: ProgressSync?

    @MainActor static func start() {
        guard !started else { return }
        started = true
        let account = Account.shared
        account.start()
        // A guest-only build (no Supabase config) has no client and no sync.
        if let client = account.client {
            let transport = SupabaseSyncTransport(client: client)
            let sync = ProgressSync(store: .shared, transport: transport, puzzles: transport)
            self.sync = sync
            sync.connect()
            sync.startNetworkMonitor()
            account.onUserChange { [weak sync] id in sync?.userChanged(id) }
        }
        ReminderScheduler.shared.start()
    }
}
