// ProgressStats (the Progress tab's numbers) on a fixed clock and fixed calendars: "today" is the
// learner's local day, the forecast counts each card on its local due day, and a line already due
// counts today.
import XCTest

@testable import ChesshouseCore

final class ProgressStatsTests: XCTestCase {
    private func calendar(_ zone: String) -> Calendar {
        var c = Calendar(identifier: .gregorian)
        c.timeZone = TimeZone(identifier: zone)!
        return c
    }
    private lazy var london = calendar("Europe/London")
    private lazy var utc = calendar("UTC")

    private func d(_ s: String) -> Date { ISODate.parse(s)! }

    // A line with a card due at `due` (drilled once, then its due date set).
    private func carded(due: String, drilledAt: String = "2026-01-01T09:00:00.000Z")
        -> LineProgress
    {
        let s = ProgressRules.withDrill(
            .empty, "k", DrillResult(mistakes: 0, revealed: 0), now: d(drilledAt))
        var line = s.lines["k"]!
        line.card!.due = due
        return line
    }

    private func drilled(at: String) -> LineProgress {
        var line = carded(due: "2027-01-01T00:00:00.000Z")
        line.lastDrill = LastDrill(at: at, mistakes: 0, revealed: 0)
        return line
    }

    func testEmptyProgress() {
        let stats = ProgressStats.make(.empty, now: d("2026-07-01T12:00:00.000Z"), calendar: utc)
        XCTAssertEqual(stats.reviewedToday, 0)
        XCTAssertEqual(stats.dueNow, 0)
        XCTAssertEqual(stats.learned, 0)
        XCTAssertEqual(stats.inReview, 0)
        XCTAssertEqual(stats.troubleOpen, 0)
        XCTAssertEqual(stats.openingsStarted, 0)
        XCTAssertEqual(stats.forecast.count, 14)
        XCTAssertEqual(stats.forecast.map(\.count), Array(repeating: 0, count: 14))
    }

    // 00:30 in London (BST) is still 23:30 the day before in UTC.
    func testReviewedTodayFollowsTheLocalMidnight() {
        let now = d("2026-07-01T23:30:00.000Z")  // London: 2 July, 00:30
        var s = ProgressState()
        s.lines["a/1"] = drilled(at: "2026-07-01T23:10:00.000Z")  // London 2 July 00:10, UTC 1 July
        s.lines["a/2"] = drilled(at: "2026-07-01T22:50:00.000Z")  // London 1 July 23:50, UTC 1 July
        s.lines["a/3"] = drilled(at: "2026-07-01T00:10:00.000Z")  // London 1 July 01:10, UTC 1 July
        s.lines["a/4"] = drilled(at: "2026-06-30T23:59:59.000Z")  // London 1 July, UTC 30 June
        s.lines["a/5"] = carded(due: "2026-08-01T00:00:00.000Z")  // never drilled: no lastDrill
        XCTAssertEqual(ProgressStats.make(s, now: now, calendar: london).reviewedToday, 1)
        XCTAssertEqual(ProgressStats.make(s, now: now, calendar: utc).reviewedToday, 3)
    }

    func testReviewedTodayIgnoresAnUnreadableDate() {
        var s = ProgressState()
        s.lines["a/1"] = drilled(at: "today")
        let stats = ProgressStats.make(s, now: d("2026-07-01T12:00:00.000Z"), calendar: utc)
        XCTAssertEqual(stats.reviewedToday, 0)
    }

    func testForecastBucketsByLocalDayWithOverdueToday() {
        let now = d("2026-07-01T23:30:00.000Z")  // London: 2 July, 00:30; today starts 23:00Z
        var s = ProgressState()
        s.lines["a/overdue"] = carded(due: "2026-06-01T09:00:00.000Z")
        s.lines["a/now"] = carded(due: "2026-07-01T23:30:00.000Z")  // due at this instant
        s.lines["a/later-today"] = carded(due: "2026-07-01T23:45:00.000Z")
        s.lines["a/last-minute"] = carded(due: "2026-07-02T22:59:59.000Z")  // London 23:59:59
        s.lines["a/tomorrow"] = carded(due: "2026-07-02T23:00:00.000Z")  // London 3 July 00:00
        s.lines["a/day13"] = carded(due: "2026-07-15T12:00:00.000Z")
        s.lines["a/day14"] = carded(due: "2026-07-16T12:00:00.000Z")  // past the window
        s.lines["a/bad"] = carded(due: "soon")  // unreadable: not in review, not forecast

        let stats = ProgressStats.make(s, now: now, calendar: london)
        XCTAssertEqual(stats.dueNow, 2)  // overdue and the one due this instant
        XCTAssertEqual(stats.inReview, 7)
        XCTAssertEqual(stats.forecast.count, 14)
        var want = Array(repeating: 0, count: 14)
        want[0] = 4
        want[1] = 1
        want[13] = 1
        XCTAssertEqual(stats.forecast.map(\.count), want)
        XCTAssertEqual(stats.forecast[0].day, d("2026-07-01T23:00:00.000Z"))
        XCTAssertEqual(stats.forecast[1].day, d("2026-07-02T23:00:00.000Z"))
        XCTAssertEqual(stats.forecast[13].day, d("2026-07-14T23:00:00.000Z"))

        // In UTC "today" is 1 July: 23:45Z is still today, 22:59Z on 2 July is tomorrow.
        let inUTC = ProgressStats.make(s, now: now, calendar: utc)
        XCTAssertEqual(inUTC.forecast[0].day, d("2026-07-01T00:00:00.000Z"))
        XCTAssertEqual(inUTC.forecast[0].count, 3)
        XCTAssertEqual(inUTC.forecast[1].count, 2)
        XCTAssertEqual(inUTC.forecast[13].count, 0)  // 15 July is day 14 in UTC
    }

    // Each forecast day starts at a local midnight, through a clock change (London, 25 October
    // 2026: a 25-hour day).
    func testForecastDayStartsAcrossAClockChange() {
        let stats = ProgressStats.make(
            .empty, now: d("2026-10-24T12:00:00.000Z"), calendar: london, days: 4)
        XCTAssertEqual(
            stats.forecast.map(\.day),
            [
                d("2026-10-23T23:00:00.000Z"), d("2026-10-24T23:00:00.000Z"),
                d("2026-10-26T00:00:00.000Z"), d("2026-10-27T00:00:00.000Z"),
            ])
        XCTAssertEqual(Set(stats.forecast.map(\.id)).count, 4)
    }

    func testForecastLength() {
        let now = d("2026-07-01T12:00:00.000Z")
        var s = ProgressState()
        s.lines["a/1"] = carded(due: "2026-06-01T00:00:00.000Z")
        XCTAssertEqual(ProgressStats.make(s, now: now, calendar: utc, days: 7).forecast.count, 7)
        XCTAssertEqual(ProgressStats.make(s, now: now, calendar: utc, days: 1).forecast.count, 1)
        XCTAssertEqual(ProgressStats.make(s, now: now, calendar: utc, days: 1).forecast[0].count, 1)
        let none = ProgressStats.make(s, now: now, calendar: utc, days: 0)
        XCTAssertEqual(none.forecast, [])
        XCTAssertEqual(none.dueNow, 1)  // the totals don't depend on the window
        XCTAssertEqual(ProgressStats.make(s, now: now, calendar: utc, days: -3).forecast, [])
    }

    func testTotals() {
        let now = d("2026-07-01T12:00:00.000Z")
        var s = ProgressState()
        // italian-game: one line learned only, one learned and drilled.
        s = ProgressRules.withLearned(s, "italian-game/main", now: now)
        s = ProgressRules.withLearned(s, "italian-game/evans", now: now)
        s = ProgressRules.withDrill(
            s, "italian-game/evans", DrillResult(mistakes: 0, revealed: 0), now: now)
        // caro-kann: drilled without Learn (a drill sets learnedAt too, as on the web).
        s = ProgressRules.withDrill(
            s, "caro-kann-defense/advance", DrillResult(mistakes: 0, revealed: 0), now: now)
        // vienna: only practised (two trouble spots), never learned or drilled: not started.
        let m1 = MoveRef(ply: 2, uci: "g1f3", san: "Nf3")
        let m2 = MoveRef(ply: 4, uci: "f1c4", san: "Bc4")
        s = ProgressRules.withPractice(
            s, "vienna-game/main", PracticeResult(missed: [m1, m2], played: [m1, m2]), now: now)
        // A resolved spot (a tombstone) is not open.
        var tomb = LineProgress()
        tomb.trouble = Trouble(at: ISODate.string(now), spots: [:])
        s.lines["ruy-lopez/main"] = tomb

        let stats = ProgressStats.make(s, now: now, calendar: utc)
        XCTAssertEqual(stats.learned, 3)
        XCTAssertEqual(stats.inReview, 2)
        XCTAssertEqual(stats.troubleOpen, 2)
        XCTAssertEqual(stats.openingsStarted, 2)
        XCTAssertEqual(stats.reviewedToday, 2)
        XCTAssertEqual(stats.dueNow, 0)
        XCTAssertEqual(stats.forecast.reduce(0) { $0 + $1.count }, 2)
    }

    // Lines whose lesson is gone (not in `known`) count nowhere, as the Review badge skips them.
    func testKnownKeysLeaveOutRemovedLessons() {
        let now = d("2026-07-01T12:00:00.000Z")
        var s = ProgressState()
        s.lines["a/1"] = carded(due: "2026-06-30T00:00:00.000Z")  // due, still a lesson
        s.lines["gone/1"] = carded(due: "2026-06-30T00:00:00.000Z")  // due, lesson removed
        let all = ProgressStats.make(s, now: now, calendar: utc)
        let known = ProgressStats.make(s, now: now, calendar: utc, known: ["a/1"])
        XCTAssertEqual(all.dueNow, 2)
        XCTAssertEqual(known.dueNow, 1)
        XCTAssertEqual(known.inReview, 1)
        XCTAssertEqual(known.openingsStarted, 1)
        XCTAssertEqual(known.forecast.first?.count, 1)
    }
}
