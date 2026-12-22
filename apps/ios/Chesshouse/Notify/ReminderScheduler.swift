// Keeps exactly one pending review reminder while the "Review reminders" setting is on and the
// learner allowed notifications: rescheduled on every progress change, when the app goes to the
// background and when it comes back; removed when the setting is off. Permission is asked for
// only when the learner turns reminders on. A tap on the reminder opens Review.
import Foundation
import Observation
import UIKit
import UserNotifications

@MainActor @Observable final class ReminderScheduler {
    static let shared = ReminderScheduler(store: .shared, defaults: .standard)

    nonisolated static let requestID = "review-reminder"
    nonisolated static let settingKey = "reminders"  // @AppStorage("reminders"), default false

    // nil until first read. The settings section shows a note when it's `.denied`.
    private(set) var authorization: UNAuthorizationStatus?

    @ObservationIgnored private let store: ProgressStore
    @ObservationIgnored private let center = UNUserNotificationCenter.current()
    @ObservationIgnored private let defaults: UserDefaults
    @ObservationIgnored private var started = false
    @ObservationIgnored private var pending: Task<Void, Never>?
    @ObservationIgnored private var observers: [NSObjectProtocol] = []

    init(store: ProgressStore, defaults: UserDefaults) {
        self.store = store
        self.defaults = defaults
    }

    var isOn: Bool { defaults.bool(forKey: Self.settingKey) }

    // Idempotent; AppServices.start() calls it at launch.
    func start() {
        guard !started else { return }
        started = true
        center.delegate = NotificationTaps.shared
        observeProgress()
        let nc = NotificationCenter.default
        observers.append(
            nc.addObserver(
                forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main
            ) { [weak self] _ in MainActor.assumeIsolated { self?.reschedule() } })
        // Back from the Settings app, maybe with notifications newly allowed.
        observers.append(
            nc.addObserver(
                forName: UIApplication.didBecomeActiveNotification, object: nil, queue: .main
            ) { [weak self] _ in MainActor.assumeIsolated { self?.reschedule() } })
        reschedule()
    }

    // Re-arms after every change to the state (local writes and merges from the account).
    private func observeProgress() {
        withObservationTracking {
            _ = store.state
        } onChange: { [weak self] in
            Task { @MainActor in
                self?.observeProgress()
                self?.reschedule()
            }
        }
    }

    // The settings toggle changed. Turning it on asks for permission the first time.
    func settingChanged(_ on: Bool) {
        pending?.cancel()
        pending = Task {
            if on {
                let settings = await center.notificationSettings()
                if settings.authorizationStatus == .notDetermined {
                    _ = try? await center.requestAuthorization(options: [.alert, .sound, .badge])
                }
            }
            await apply()
        }
    }

    func reschedule() {
        pending?.cancel()
        pending = Task { await apply() }
    }

    private func apply() async {
        let status = await center.notificationSettings().authorizationStatus
        guard !Task.isCancelled else { return }
        if authorization != status { authorization = status }
        let allowed = status == .authorized || status == .provisional || status == .ephemeral
        guard isOn, allowed, let request = makeRequest() else {
            center.removePendingNotificationRequests(withIdentifiers: [Self.requestID])
            return
        }
        // Same identifier: adding replaces the previous pending reminder.
        try? await center.add(request)
    }

    private func makeRequest() -> UNNotificationRequest? {
        let now = store.now()
        // Due dates of drilled lines that still exist: a line removed from the content can't be
        // reviewed, so it neither sets the time nor counts.
        let lessons = ContentStore.shared
        let times = store.state.lines.keys.compactMap { key -> Date? in
            guard lessons.line(forKey: key) != nil else { return nil }
            switch store.status(key) {
            case .new: return nil
            case .due(let since): return since
            case .scheduled(let due, _): return due
            }
        }
        guard let at = Reminders.reminderAt(dueTimes: times, now: now, calendar: .current)
        else { return nil }
        let count = Reminders.dueCount(dueTimes: times, at: at)
        guard count > 0 else { return nil }

        let content = UNMutableNotificationContent()
        content.title = "Chesshouse"
        content.body = Reminders.body(count: count)
        content.sound = .default
        let trigger = UNTimeIntervalNotificationTrigger(
            timeInterval: max(1, at.timeIntervalSince(now)), repeats: false)
        return UNNotificationRequest(identifier: Self.requestID, content: content, trigger: trigger)
    }
}

// Notification taps open Review. A separate NSObject because the delegate protocol needs one.
final class NotificationTaps: NSObject, UNUserNotificationCenterDelegate, Sendable {
    static let shared = NotificationTaps()

    func userNotificationCenter(
        _ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse,
        withCompletionHandler completionHandler: @escaping () -> Void
    ) {
        if response.notification.request.identifier == ReminderScheduler.requestID {
            Task { @MainActor in AppRouter.shared.tab = .review }
        }
        completionHandler()
    }

    // In the app already: no banner (the Review tab's badge says the same), but keep it listed.
    func userNotificationCenter(
        _ center: UNUserNotificationCenter, willPresent notification: UNNotification,
        withCompletionHandler completionHandler:
            @escaping (UNNotificationPresentationOptions) ->
            Void
    ) {
        completionHandler([.list])
    }
}
