// When to remind the learner that lines are ready to review, as pure functions so the tests pin
// them down with a fixed calendar. The scheduler (ReminderScheduler) does the I/O.
import Foundation

enum Reminders {
    // How long to wait before nudging about lines that are already due.
    static let dueNowDelay: TimeInterval = 4 * 60 * 60
    // Don't schedule anything further out than this; a later reschedule will catch it.
    static let horizon: TimeInterval = 30 * 24 * 60 * 60
    // Reminders only arrive between these local hours (inclusive at both ends).
    static let earliestHour = 9
    static let latestHour = 20

    // Never sooner than this: an Again or a learning step comes back in 1-10 minutes, and the
    // learner is usually still in the app then.
    static let minimumLead: TimeInterval = 60 * 60

    // Already due: four hours from now. Otherwise the next due time, but at least an hour away.
    // Then kept inside 09:00-20:00 local time: earlier moves to 09:00 that day, later to 09:00
    // the next day. nil when nothing falls due within 30 days.
    static func reminderAt(dueTimes: [Date], now: Date, calendar: Calendar) -> Date? {
        guard let first = dueTimes.min() else { return nil }
        let raw =
            first <= now
            ? now.addingTimeInterval(dueNowDelay)
            : max(first, now.addingTimeInterval(minimumLead))
        guard raw.timeIntervalSince(now) <= horizon else { return nil }
        return clamp(raw, calendar: calendar)
    }

    static func clamp(_ date: Date, calendar: Calendar) -> Date {
        let day = calendar.startOfDay(for: date)
        guard
            let opens = calendar.date(
                bySettingHour: earliestHour, minute: 0, second: 0, of: day),
            let closes = calendar.date(
                bySettingHour: latestHour, minute: 0, second: 0, of: day)
        else { return date }
        if date < opens { return opens }
        if date <= closes { return date }
        guard let tomorrow = calendar.date(byAdding: .day, value: 1, to: day),
            let next = calendar.date(
                bySettingHour: earliestHour, minute: 0, second: 0, of: tomorrow)
        else { return date }
        return next
    }

    // How many lines will be due when the reminder arrives.
    static func dueCount(dueTimes: [Date], at: Date) -> Int {
        dueTimes.filter { $0 <= at }.count
    }

    static func body(count: Int) -> String {
        count == 1 ? "1 line is ready to review" : "\(count) lines are ready to review"
    }
}
