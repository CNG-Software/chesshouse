// Numbers for the Progress tab, read from the learner's progress (never written: only
// ProgressStore writes, non-negotiable 5). Everything comes from data that already syncs, so
// there is no new state: "reviewed today" is lastDrill.at, the forecast is each card's due date.
// Pure, so the unit tests run it on Linux.
import Foundation

struct DayCount: Equatable, Sendable, Identifiable {
    let day: Date  // the start of a local day
    let count: Int
    var id: Date { day }
}

struct ProgressStats: Equatable, Sendable {
    var reviewedToday = 0  // lines drilled (fully) since local midnight
    var dueNow = 0  // lines due now
    var learned = 0  // lines learned: learnedAt set (by Learn, or by the first drill)
    var inReview = 0  // lines with a spaced-repetition card (drilled at least once)
    var troubleOpen = 0  // trouble spots not yet resolved
    var openingsStarted = 0  // openings with any line learned or drilled
    var forecast: [DayCount] = []  // lines coming back on each of the next `days` days

    // `days` local days from today. A line already due counts today. With `known`, lines outside
    // it (a lesson since removed) are left out, as the Review badge leaves them out.
    static func make(
        _ s: ProgressState, now: Date, calendar: Calendar = .current, days: Int = 14,
        known: Set<String>? = nil
    ) -> ProgressStats {
        var out = ProgressStats()
        let today = calendar.startOfDay(for: now)
        var perDay = Array(repeating: 0, count: max(0, days))
        var started = Set<String>()
        for (key, p) in s.lines where known?.contains(key) ?? true {
            if p.learnedAt != nil { out.learned += 1 }
            if p.learnedAt != nil || p.card != nil {
                started.insert(String(key.split(separator: "/", maxSplits: 1).first ?? ""))
            }
            if let at = p.lastDrill.flatMap({ ISODate.parse($0.at) }),
                calendar.isDate(at, inSameDayAs: now)
            {
                out.reviewedToday += 1
            }
            guard let card = p.card, let due = ISODate.parse(card.due) else { continue }
            out.inReview += 1
            if due <= now { out.dueNow += 1 }
            let offset =
                due <= now
                ? 0
                : calendar.dateComponents([.day], from: today, to: calendar.startOfDay(for: due))
                    .day ?? 0
            if offset >= 0 && offset < perDay.count { perDay[offset] += 1 }
        }
        out.troubleOpen =
            ProgressRules.troubleSpots(s).filter { known?.contains($0.key) ?? true }
            .count
        out.openingsStarted = started.count
        out.forecast = perDay.indices.map { i in
            DayCount(
                day: calendar.date(byAdding: .day, value: i, to: today) ?? today,
                count: perDay[i])
        }
        return out
    }
}
