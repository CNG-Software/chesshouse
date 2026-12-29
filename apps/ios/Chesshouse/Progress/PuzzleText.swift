// Wording for how a puzzle went and when it comes back (the site's
// components/puzzles/puzzle-text.ts and puzzle-run.tsx). Pure, so the tests pin it down with a
// fixed calendar.
import Foundation

enum PuzzleText {
    // "tomorrow", "in 3 days": by the learner's calendar, since a puzzle returns a whole number
    // of days after the try.
    static func dayWord(_ when: Date, now: Date, calendar: Calendar) -> String {
        let days =
            calendar.dateComponents(
                [.day], from: calendar.startOfDay(for: now), to: calendar.startOfDay(for: when)
            ).day ?? 0
        return days <= 0 ? "later today" : days == 1 ? "tomorrow" : "in \(days) days"
    }

    // The day one puzzle comes back, or nil when nothing is scheduled ahead.
    static func comesBack(_ mark: PuzzleMark?, now: Date, calendar: Calendar = .current)
        -> String?
    {
        guard let due = mark?.due.flatMap(ISODate.parse), due > now else { return nil }
        return dayWord(due, now: now, calendar: calendar)
    }

    // "2 come back tomorrow and 1 in 3 days." nil when none of these is on its way back.
    static func returning(
        _ s: ProgressState, _ ids: [String], now: Date, calendar: Calendar = .current
    ) -> String? {
        var days: [(when: String, n: Int)] = []
        let marks = ids.compactMap { s.puzzles?[$0] }.sorted { ($0.due ?? "") < ($1.due ?? "") }
        for mark in marks {
            guard let when = comesBack(mark, now: now, calendar: calendar) else { continue }
            if let i = days.firstIndex(where: { $0.when == when }) {
                days[i].n += 1
            } else {
                days.append((when, 1))
            }
        }
        var parts = days.enumerated().map { i, day in
            i == 0
                ? "\(day.n) \(day.n == 1 ? "comes" : "come") back \(day.when)"
                : "\(day.n) \(day.when)"
        }
        guard let last = parts.popLast() else { return nil }
        return (parts.isEmpty ? "" : parts.joined(separator: ", ") + " and ") + last + "."
    }

    // What one finished try means, from the mark before and after it was recorded.
    static func note(
        clean: Bool, before: PuzzleMark?, after: PuzzleMark?, now: Date,
        calendar: Calendar = .current
    ) -> String? {
        if let when = comesBack(after, now: now, calendar: calendar) {
            let verb = clean && after?.step == 1 ? "still comes" : "comes"
            return "It \(verb) back \(clean && after?.step == 2 ? "once more " : "")\(when)."
        }
        return clean && before?.step == 2 && after?.step == 0
            ? "That clears it. It won't come back." : nil
    }

    // "7 of 10 solved cleanly", the title at the end of a run.
    static func runTitle(clean: Int, total: Int) -> String {
        if total == 0 { return "Nothing to play right now" }
        if clean < total { return "\(clean) of \(total) solved cleanly" }
        return total == 1 ? "Solved cleanly" : "All \(total) solved cleanly"
    }
}
