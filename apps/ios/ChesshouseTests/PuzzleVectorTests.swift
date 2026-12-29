// Replays the puzzle cases of fixtures/progress-vectors.json (written from apps/web/lib/progress.ts)
// against ProgressRules: recording a try, what's due, counts, picking and the database rows.
// Merge and parse cases with puzzles run in ProgressVectorTests. Every field is decoded as
// required, so a vector that loses one fails instead of being skipped.
import XCTest

@testable import ChesshouseCore

final class PuzzleVectorTests: XCTestCase {
    private struct Missing: Error, CustomStringConvertible { let description: String }

    // The cases of one kind, each decoded as T; a missing or mistyped field throws.
    private func cases<T: Decodable>(_ kind: String, _ type: T.Type) throws -> [(String, T)] {
        let doc =
            try JSONSerialization.jsonObject(with: Data(contentsOf: RepoFiles.vectorsJSON))
            as? [String: Any]
        let all = try XCTUnwrap(doc?["cases"] as? [[String: Any]])
            .filter { $0["kind"] as? String == kind }
        XCTAssertFalse(all.isEmpty, "no \(kind) vectors")
        return try all.map { c in
            let name = try XCTUnwrap(c["name"] as? String)
            do {
                let data = try JSONSerialization.data(withJSONObject: c)
                return (name, try JSONDecoder().decode(T.self, from: data))
            } catch { throw Missing(description: "\(name): \(error)") }
        }
    }

    private func date(_ s: String) throws -> Date { try XCTUnwrap(ISODate.parse(s), s) }

    // A value that may be null but must be there.
    private struct Nullable<T: Decodable>: Decodable {
        let value: T?
        init(from decoder: Decoder) throws {
            let c = try decoder.singleValueContainer()
            value = c.decodeNil() ? nil : try c.decode(T.self)
        }
    }

    // A mark with every key present (PuzzleMark itself reads a missing `due` as null).
    private struct Mark: Decodable {
        let mark: PuzzleMark
        enum Keys: String, CodingKey { case slug, at, solved, step, due }
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: Keys.self)
            mark = PuzzleMark(
                slug: try c.decode(String.self, forKey: .slug),
                at: try c.decode(String.self, forKey: .at),
                solved: try c.decode(Bool.self, forKey: .solved),
                step: try c.decode(Int.self, forKey: .step),
                due: try c.decode(Nullable<String>.self, forKey: .due).value)
        }
    }

    func testPuzzleVectors() throws {
        struct Try: Decodable {
            let id: String
            let slug: String
            let clean: Bool
            let now: String
        }
        struct Case: Decodable {
            let start: ProgressState
            let tries: [Try]
            let expect: [[String: Mark]]
            let end: ProgressState
        }
        for (name, c) in try cases("puzzle", Case.self) {
            XCTAssertEqual(c.tries.count, c.expect.count, name)
            var s = c.start
            for (i, (t, want)) in zip(c.tries, c.expect).enumerated() {
                let prev = s
                s = ProgressRules.withPuzzle(
                    s, PuzzleRef(id: t.id, slug: t.slug), clean: t.clean, now: try date(t.now))
                XCTAssertEqual(s.puzzles ?? [:], want.mapValues(\.mark), "\(name), try \(i + 1)")
                // What a push would send: the puzzle, unless nothing changed.
                XCTAssertEqual(
                    ProgressRules.changedPuzzles(prev, s), prev == s ? [] : [t.id],
                    "\(name), try \(i + 1): changed")
                XCTAssertFalse(ProgressRules.learnerChanged(prev, s), name)
                XCTAssertEqual(ProgressRules.changedKeys(prev, s), [], name)
            }
            XCTAssertEqual(s, c.end, name)
            // And it survives this app's own file.
            let json = String(decoding: try JSONEncoder().encode(s), as: UTF8.self)
            XCTAssertEqual(ProgressRules.parse(json), s, "\(name): save and load")
        }
    }

    func testPuzzlePickVectors() throws {
        struct Case: Decodable {
            let state: ProgressState
            let sets: [PuzzleSet]
            let now: String
            let size: Nullable<Int>
            let expect: [PuzzleRef]
        }
        for (name, c) in try cases("puzzlePick", Case.self) {
            XCTAssertEqual(
                ProgressRules.pickPuzzles(
                    c.state, c.sets, now: try date(c.now), size: c.size.value),
                c.expect, name)
        }
    }

    func testPuzzleCountsVectors() throws {
        struct Case: Decodable {
            let state: ProgressState
            let ids: [String]
            let now: String
            let expect: PuzzleCounts
        }
        for (name, c) in try cases("puzzleCounts", Case.self) {
            XCTAssertEqual(
                ProgressRules.puzzleCounts(c.state, c.ids, now: try date(c.now)), c.expect, name)
        }
    }

    func testPuzzleDueVectors() throws {
        struct Case: Decodable {
            let state: ProgressState
            let now: String
            let expect: [PuzzleRef]
        }
        for (name, c) in try cases("puzzleDue", Case.self) {
            XCTAssertEqual(
                ProgressRules.duePuzzles(c.state, now: try date(c.now)), c.expect, name)
        }
    }

    func testPuzzleRowsVectors() throws {
        struct Case: Decodable {
            let rows: [JSONValue]
            let expect: [String: Mark]
            let written: [JSONValue]
        }
        for (name, c) in try cases("puzzleRows", Case.self) {
            let marks = ProgressRules.fromPuzzleRows(c.rows)
            XCTAssertEqual(marks, c.expect.mapValues(\.mark), name)
            // Written back key for key, nulls included.
            let written = try marks.sorted { $0.key < $1.key }.map {
                try JSONDecoder().decode(
                    JSONValue.self,
                    from: JSONEncoder().encode(ProgressRules.toPuzzleRow($0.key, $0.value)))
            }
            XCTAssertEqual(written, c.written, "\(name): written")
        }
    }

    // `Nullable` really does insist on the key.
    func testAMissingFieldFails() {
        struct Case: Decodable { let size: Nullable<Int> }
        XCTAssertNil(
            try JSONDecoder().decode(Case.self, from: Data(#"{"size":null}"#.utf8)).size.value)
        XCTAssertThrowsError(try JSONDecoder().decode(Case.self, from: Data("{}".utf8)))
    }

    // The shortcut for dates already in this form takes real ones only.
    func testCanonicalDates() {
        for good in [
            "2026-12-26T10:00:00.000Z", "2028-02-29T23:59:59.999Z", "2000-02-29T00:00:00.000Z",
        ] {
            XCTAssertEqual(ProgressRules.isoOf(good), good)
        }
        for bad in [
            "2026-13-01T10:00:00.000Z", "2026-00-01T10:00:00.000Z", "2026-01-00T10:00:00.000Z",
            "2026-01-32T10:00:00.000Z", "2026-01-01T10:60:00.000Z", "2026-01-01 10:00:00.000Z",
            "2026-01-01T10:00:00.00xZ", "",
        ] {
            XCTAssertNil(ProgressRules.isoOf(bad), bad)
        }
        XCTAssertEqual(
            ProgressRules.isoOf("2026-12-26T10:00:00.12+00:00"), "2026-12-26T10:00:00.120Z")
    }

    // Every millisecond is kept through a Double and back, whatever the digits.
    func testDatesKeepTheirMilliseconds() {
        for ms in 0..<1000 {
            let text = String(format: "2026-12-26T10:11:12.%03dZ", ms)
            XCTAssertEqual(ProgressRules.isoOf(text), text)
        }
    }
}
