// When a puzzle comes back, in words (Progress/PuzzleText.swift), on a fixed calendar.
import XCTest

@testable import ChesshouseCore

final class PuzzleTextTests: XCTestCase {
    private let now = ISODate.parse("2026-12-26T21:00:00.000Z")!
    private let calendar: Calendar = {
        var c = Calendar(identifier: .gregorian)
        c.timeZone = TimeZone(secondsFromGMT: 0)!
        return c
    }()

    private func mark(_ step: Int, _ due: String?, solved: Bool = false) -> PuzzleMark {
        PuzzleMark(
            slug: "s", at: "2026-12-26T21:00:00.000Z", solved: solved, step: step, due: due)
    }

    func testTheDayGoesByTheCalendar() {
        func word(_ due: String) -> String? {
            PuzzleText.comesBack(mark(1, due), now: now, calendar: calendar)
        }
        XCTAssertEqual(word("2026-12-26T23:59:00.000Z"), "later today")
        XCTAssertEqual(word("2026-12-27T00:10:00.000Z"), "tomorrow")
        XCTAssertEqual(word("2026-12-27T21:00:00.000Z"), "tomorrow")
        XCTAssertEqual(word("2026-12-29T21:00:00.000Z"), "in 3 days")
        XCTAssertNil(word("2026-12-26T21:00:00.000Z"), "due now")
        XCTAssertNil(PuzzleText.comesBack(mark(0, nil), now: now))
        XCTAssertNil(PuzzleText.comesBack(nil, now: now))
    }

    func testReturning() {
        let s = ProgressState(puzzles: [
            "a": mark(2, "2026-12-29T20:00:00.000Z"), "b": mark(1, "2026-12-27T20:00:00.000Z"),
            "c": mark(1, "2026-12-27T19:00:00.000Z"), "d": mark(0, nil, solved: true),
            "e": mark(1, "2026-12-26T23:00:00.000Z"),
        ])
        func text(_ ids: [String]) -> String? {
            PuzzleText.returning(s, ids, now: now, calendar: calendar)
        }
        XCTAssertEqual(text(["a", "b", "c", "d", "x"]), "2 come back tomorrow and 1 in 3 days.")
        XCTAssertEqual(text(["b"]), "1 comes back tomorrow.")
        XCTAssertEqual(
            text(["a", "b", "c", "e"]), "1 comes back later today, 2 tomorrow and 1 in 3 days.")
        XCTAssertNil(text(["d", "x"]))
    }

    func testTheNote() {
        let missed = mark(1, "2026-12-27T21:00:00.000Z")
        let again = mark(2, "2026-12-29T21:00:00.000Z", solved: true)
        let clear = mark(0, nil, solved: true)
        func note(_ clean: Bool, _ before: PuzzleMark?, _ after: PuzzleMark?) -> String? {
            PuzzleText.note(
                clean: clean, before: before, after: after, now: now, calendar: calendar)
        }
        XCTAssertNil(note(true, nil, clear), "a clean first solve needs no note")
        XCTAssertEqual(note(false, nil, missed), "It comes back tomorrow.")
        XCTAssertEqual(note(true, missed, missed), "It still comes back tomorrow.")
        XCTAssertEqual(note(true, missed, again), "It comes back once more in 3 days.")
        XCTAssertEqual(note(true, again, clear), "That clears it. It won't come back.")
    }

    func testRunTitle() {
        XCTAssertEqual(PuzzleText.runTitle(clean: 7, total: 10), "7 of 10 solved cleanly")
        XCTAssertEqual(PuzzleText.runTitle(clean: 10, total: 10), "All 10 solved cleanly")
        XCTAssertEqual(PuzzleText.runTitle(clean: 1, total: 1), "Solved cleanly")
        XCTAssertEqual(PuzzleText.runTitle(clean: 0, total: 0), "Nothing to play right now")
    }
}
