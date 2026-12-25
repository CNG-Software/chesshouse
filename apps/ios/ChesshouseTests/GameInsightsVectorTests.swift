// Replays the "Your games" kinds of fixtures/progress-vectors.json (written by
// scripts/gen-progress-vectors.ts from apps/web/lib/game-insights.ts) against GameInsights, so
// the app and the site read Chess.com games the same way: movetext, resultOf, verdict,
// summarise, newHoleSpots and record. Everything is compared exactly (decoded structs, Equatable).
import XCTest

@testable import ChesshouseCore

final class GameInsightsVectorTests: XCTestCase {
    private static func loadCases() throws -> [[String: Any]] {
        let url = RepoFiles.root.appendingPathComponent("fixtures/progress-vectors.json")
        let doc = try XCTUnwrap(
            JSONSerialization.jsonObject(with: Data(contentsOf: url)) as? [String: Any])
        return try XCTUnwrap(doc["cases"] as? [[String: Any]])
    }

    private func cases(_ kind: String) throws -> [[String: Any]] {
        let all = try Self.loadCases().filter { $0["kind"] as? String == kind }
        XCTAssertFalse(all.isEmpty, "no \(kind) vectors")
        return all
    }

    private func decode<T: Decodable>(_ type: T.Type, _ any: Any?) throws -> T {
        let data = try JSONSerialization.data(
            withJSONObject: any ?? NSNull(), options: [.fragmentsAllowed])
        return try JSONDecoder().decode(T.self, from: data)
    }

    private func name(_ c: [String: Any]) -> String { c["name"] as? String ?? "?" }

    func testMovetext() throws {
        for c in try cases("movetext") {
            let pgn = try decode(String.self, c["pgn"])
            let want = try decode([String].self, c["expect"])
            XCTAssertEqual(GameInsights.movetext(pgn), want, name(c))
        }
    }

    func testResultOf() throws {
        for c in try cases("resultOf") {
            let code = try decode(String.self, c["code"])
            let want = try decode(GameResult.self, c["expect"])
            XCTAssertEqual(GameInsights.resultOf(code), want, name(c))
        }
    }

    func testVerdict() throws {
        for c in try cases("verdict") {
            let book = try decode([BookLine].self, c["book"])
            let game = try decode(GameInput.self, c["game"])
            let want = try decode(GameVerdict.self, c["expect"])
            XCTAssertEqual(GameInsights.verdict(game, book), want, name(c))
        }
    }

    func testSummarise() throws {
        for c in try cases("summarise") {
            let book = try decode([BookLine].self, c["book"])
            let verdicts = try decode([GameVerdict].self, c["verdicts"])
            let want = try decode(GameSummary.self, c["expect"])
            XCTAssertEqual(GameInsights.summarise(verdicts, book), want, name(c))
        }
    }

    func testNewHoleSpots() throws {
        for c in try cases("newHoleSpots") {
            let book = try decode([BookLine].self, c["book"])
            let verdicts = try decode([GameVerdict].self, c["verdicts"])
            let since = c["since"] as? String  // null or absent: every game
            let want = try decode([HoleSpot].self, c["expect"])
            XCTAssertEqual(GameInsights.newHoleSpots(verdicts, book, since: since), want, name(c))
        }
    }

    // The keys a JSON object must carry, so a vector that lost one (an optional would decode as
    // nil) fails instead of passing.
    private func require(_ keys: [String], in any: Any?, _ name: String) throws {
        let object = try XCTUnwrap(any as? [String: Any], "\(name): not an object")
        for k in keys { XCTAssertNotNil(object[k], "\(name): no \(k)") }
    }

    func testRecord() throws {
        for c in try cases("record") {
            let n = name(c)
            try require(["games", "expect"], in: c, n)
            for g in c["games"] as? [Any] ?? [] {
                try require(["color", "result", "family"], in: g, n)
            }
            try require(["all", "white", "black", "best", "worst"], in: c["expect"], n)
            let games = try decode([RecordGame].self, c["games"])
            let want = try decode(GamesRecord.self, c["expect"])
            XCTAssertEqual(GameInsights.record(games), want, n)
        }
    }

    // A verdict without a line encodes without the optional keys, as the TS omits them.
    func testVerdictOmitsAbsentFields() throws {
        let v = GameVerdict(
            id: "g", endTime: "2026-12-01T00:00:00.000Z", color: .white, result: .win)
        let json = try XCTUnwrap(
            JSONSerialization.jsonObject(with: JSONEncoder().encode(v)) as? [String: Any])
        XCTAssertEqual(Set(json.keys), ["id", "endTime", "color", "result"])
    }

    // The book is built from the real lessons the way the web's /data/book route builds it.
    @MainActor func testBookFromTheLessons() throws {
        let store = ContentStore(url: RepoFiles.openingsJSON)
        let book = GameInsights.book(store.openings)
        XCTAssertEqual(book.count, store.openings.reduce(0) { $0 + $1.lines.count })
        for l in book {
            XCTAssertEqual(l.sans.count, l.ucis.count, l.key)
            XCTAssertFalse(l.name?.isEmpty ?? true, l.key)
            XCTAssertFalse(l.sans.contains { $0.contains("+") || $0.contains("#") }, l.key)
        }
    }
}
