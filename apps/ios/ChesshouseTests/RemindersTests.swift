import XCTest

@testable import ChesshouseCore

final class RemindersTests: XCTestCase {
    // A fixed zone with DST (Europe/London: clocks go forward 2026-03-29 01:00 UTC, back
    // 2026-10-25 01:00 UTC), so the tests don't depend on the machine's zone.
    private var cal: Calendar = {
        var c = Calendar(identifier: .gregorian)
        c.timeZone = TimeZone(identifier: "Europe/London")!
        return c
    }()

    private func local(_ y: Int, _ mo: Int, _ d: Int, _ h: Int, _ mi: Int = 0) -> Date {
        cal.date(from: DateComponents(year: y, month: mo, day: d, hour: h, minute: mi))!
    }

    private func at(_ dueTimes: [Date], now: Date) -> Date? {
        Reminders.reminderAt(dueTimes: dueTimes, now: now, calendar: cal)
    }

    func testAlreadyDueIsFourHoursLater() {
        let now = local(2026, 6, 10, 10)
        XCTAssertEqual(at([local(2026, 6, 10, 8)], now: now), local(2026, 6, 10, 14))
    }

    func testDueExactlyNowCountsAsDue() {
        let now = local(2026, 6, 10, 11)
        XCTAssertEqual(at([now], now: now), local(2026, 6, 10, 15))
    }

    func testAlreadyDueWinsOverFutureOnes() {
        let now = local(2026, 6, 10, 10)
        let times = [local(2026, 6, 10, 11), local(2026, 6, 9, 22)]
        XCTAssertEqual(at(times, now: now), local(2026, 6, 10, 14))
    }

    func testFutureDueIsTheNextDueTime() {
        let now = local(2026, 6, 10, 10)
        let times = [local(2026, 6, 12, 16, 30), local(2026, 6, 11, 13, 15)]
        XCTAssertEqual(at(times, now: now), local(2026, 6, 11, 13, 15))
    }

    func testSoonDueIsAtLeastAnHourAway() {
        // An Again or a learning step comes back in minutes: remind an hour from now at the
        // earliest.
        let now = local(2026, 6, 10, 10)
        XCTAssertEqual(at([local(2026, 6, 10, 10, 5)], now: now), local(2026, 6, 10, 11))
        XCTAssertEqual(at([local(2026, 6, 10, 10, 59)], now: now), local(2026, 6, 10, 11))
        XCTAssertEqual(at([local(2026, 6, 10, 11, 1)], now: now), local(2026, 6, 10, 11, 1))
    }

    func testSoonDueLateEveningMovesToNextMorning() {
        // 19:30 plus the hour's floor is 20:30, past the window.
        let now = local(2026, 6, 10, 19, 30)
        XCTAssertEqual(at([local(2026, 6, 10, 19, 40)], now: now), local(2026, 6, 11, 9))
    }

    func testAlreadyDueStillWaitsFourHoursWithSoonOnes() {
        let now = local(2026, 6, 10, 10)
        let times = [local(2026, 6, 10, 10, 5), local(2026, 6, 10, 9)]
        XCTAssertEqual(at(times, now: now), local(2026, 6, 10, 14))
    }

    func testBeforeNineMovesToNineSameDay() {
        let now = local(2026, 6, 10, 10)
        XCTAssertEqual(at([local(2026, 6, 11, 6, 45)], now: now), local(2026, 6, 11, 9))
        XCTAssertEqual(at([local(2026, 6, 11, 0, 5)], now: now), local(2026, 6, 11, 9))
    }

    func testAfterEightMovesToNineNextDay() {
        let now = local(2026, 6, 10, 10)
        XCTAssertEqual(at([local(2026, 6, 10, 20, 1)], now: now), local(2026, 6, 11, 9))
        XCTAssertEqual(at([local(2026, 6, 10, 23, 59)], now: now), local(2026, 6, 11, 9))
    }

    func testWindowEdgesAreInside() {
        let now = local(2026, 6, 10, 7)
        XCTAssertEqual(at([local(2026, 6, 10, 9)], now: now), local(2026, 6, 10, 9))
        XCTAssertEqual(at([local(2026, 6, 10, 20)], now: now), local(2026, 6, 10, 20))
    }

    func testDueLateEveningRemindsNextMorning() {
        // Due already at 18:30: four hours later is 22:30, so the reminder comes at 09:00.
        let now = local(2026, 6, 10, 18, 30)
        XCTAssertEqual(at([local(2026, 6, 10, 12)], now: now), local(2026, 6, 11, 9))
    }

    func testEndOfMonthAndYearRollOver() {
        let now = local(2026, 12, 31, 19)
        XCTAssertEqual(at([now], now: now), local(2027, 1, 1, 9))
    }

    func testNothingDue() {
        XCTAssertNil(at([], now: local(2026, 6, 10, 10)))
    }

    func testThirtyDayCutoff() {
        let now = local(2026, 6, 10, 12)
        let inside = now.addingTimeInterval(30 * 86_400)
        let outside = inside.addingTimeInterval(1)
        XCTAssertEqual(at([inside], now: now), inside)
        XCTAssertNil(at([outside], now: now))
    }

    func testSpringForwardKeepsNineLocal() {
        // 2026-03-29 in London has 23 hours; 09:00 still means 09:00 on the wall clock.
        let now = local(2026, 3, 28, 19)
        let r = at([now], now: now)!
        XCTAssertEqual(r, local(2026, 3, 29, 9))
        XCTAssertEqual(cal.component(.hour, from: r), 9)
        XCTAssertEqual(r.timeIntervalSince(local(2026, 3, 28, 9)), 23 * 3600)
    }

    func testFallBackKeepsNineLocal() {
        let now = local(2026, 10, 24, 21)
        let r = at([local(2026, 10, 25, 3)], now: now)!
        XCTAssertEqual(r, local(2026, 10, 25, 9))
        XCTAssertEqual(cal.component(.hour, from: r), 9)
    }

    func testDueCountAndBody() {
        let now = local(2026, 6, 10, 10)
        let times = [local(2026, 6, 10, 8), local(2026, 6, 10, 13), local(2026, 6, 10, 15)]
        let r = at(times, now: now)!
        XCTAssertEqual(r, local(2026, 6, 10, 14))
        XCTAssertEqual(Reminders.dueCount(dueTimes: times, at: r), 2)
        XCTAssertEqual(Reminders.body(count: 1), "1 line is ready to review")
        XCTAssertEqual(Reminders.body(count: 3), "3 lines are ready to review")
    }
}
